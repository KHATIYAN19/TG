/*
  Buying, purchases and downloads. Signed-in buyers are limited to their own orders;
  a buyer without an account is limited to the one order whose private key they hold.
*/
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

import { parseWebhook } from "../../../services/payments/index.js";
import { KIDS_GATEWAYS, kidsFrontendUrl } from "../../../config/kids.js";
import KidsBook from "../../../models/kids/KidsBook.js";
import KidsOrder from "../../../models/kids/KidsOrder.js";
import KidsUser from "../../../models/kids/KidsUser.js";
import { getStoreSettings } from "../../../models/kids/KidsSettings.js";
import { publicAsset } from "../../../services/kids/catalog/media.js";
import { buyerMobileProblem } from "../../../config/kidsDialCodes.js";
import { KidsError, handle } from "../../../services/kids/errors.js";
import { errorFields, klog } from "../../../services/kids/logger.js";
import { checkBuyerPayments, confirmOrder, createCartOrder, createOrder, ownedOrder, priceCheckout, resumePayment } from "../../../services/kids/orders/checkout.js";
import { priceCart } from "../../../services/kids/orders/cart.js";
import { itemId, itemsTitle } from "../../../services/kids/orders/itemRef.js";
import { buyerOrderList } from "../../../services/kids/orders/orderList.js";
import { buyerView, fileLink } from "../../../services/kids/orders/orderView.js";
import { prepareZip, zipContents } from "../../../services/kids/orders/downloads.js";
import { encodeFileName } from "../../../services/storage/s3.js";
import { getObjectStream } from "../../../services/kids/storage/index.js";
import { zipChunks, zipSize } from "../../../utils/zipStream.js";
import { isOrderKey, orderKey } from "../../../services/kids/orders/orderKey.js";
import { buildAttribution } from "../../../utils/attribution.js";
import { PRINTABLE_POLICY } from "../../../services/kids/orders/products.js";
import { cancelByBuyer, cancelQuote } from "../../../services/kids/orders/cancellation.js";
import { checkReturnFee, payReturnFee, quoteReturn, requestReturn, settleFeeWebhook, withdrawReturn } from "../../../services/kids/orders/returns.js";
import { pickGateway } from "../../../services/payments/index.js";
import { saveAddress } from "../../../services/kids/orders/delivery.js";
import { saveOrderReview } from "../../../services/kids/reviews.js";
import { returnParams, returnRequestSchema, cancelQuoteSchema, cartOrderSchema, cartQuoteSchema, cancelSchema, addressSchema, resumeSchema, checkoutSchema, createOrderSchema, quoteSchema, verifyOrderSchema, downloadParams, ownedSchema, reviewSchema } from "./schemas.js";

const findMine = async (req, orderId) => {
  const order = await KidsOrder.findOne({ orderId: String(orderId), user: req.kidsUser._id });
  if (!order) throw new KidsError(404, "NOT_FOUND", "Order not found.");
  return order;
};

/*
  Orders made without logging in join the account with the same email, once that email is proven
  (a code or Google). That is what puts guest purchases in the library.
*/
const claimGuestOrders = (user) =>
  user.emailVerifiedAt ? KidsOrder.updateMany({ user: null, "customer.email": user.email }, { $set: { user: user._id } }) : null;

/* What the order keeps for Meta: the visitor's ad touch (cleaned), their IP and browser. Never throws. */
const trackOf = (req, attribution) => ({
  attribution: buildAttribution(attribution, {}),
  ipAddress: String(req.ip || "").slice(0, 64),
  userAgent: String(req.get?.("user-agent") || "").slice(0, 400),
});

const started = (order, checkout) => ({
  success: true,
  orderId: order.orderId,
  status: order.status,
  gateway: order.payment.gateway,
  mode: order.payment.mode || null,
  amountPaise: order.amountPaise,
  checkout, // what the browser opens; null for a free order
});

export const startOrder = handle(async (req, res) => {
  const { slug, gateway, phone, attribution } = createOrderSchema.parse(req.body);
  const user = req.kidsUser;
  const contact = { name: user.name, email: user.email, countryCode: phone ? "+91" : user.countryCode || "+91", phone: phone || user.mobile || "" };
  // Every order needs a mobile number, here as at checkout.
  const problem = buyerMobileProblem(contact.countryCode, contact.phone);
  if (problem) throw new KidsError(400, contact.phone ? "VALIDATION_ERROR" : "PHONE_REQUIRED", problem, { issues: [{ path: "phone", message: problem }] });
  const { order, checkout } = await createOrder({ user, slug, gateway, contact, track: trackOf(req, attribution) });
  // Remember a number given at checkout, so it is asked only once.
  if (phone && !user.mobile) await KidsUser.updateOne({ _id: user._id }, { $set: { mobile: phone, countryCode: "+91" } });
  res.status(201).json(started(order, checkout));
});

/* A guest order joins the account the first time it is needed; the usual order is found at once. */
const findOrClaim = async (req) => {
  try {
    return await findMine(req, req.params.orderId);
  } catch (error) {
    if (error.code !== "NOT_FOUND") throw error;
    await claimGuestOrders(req.kidsUser);
    return findMine(req, req.params.orderId);
  }
};

/* "Did my payment go through?" Also receives Razorpay's signed answer. Safe to call again and again. */
export const verifyOrder = handle(async (req, res) => {
  const { payload } = verifyOrderSchema.parse(req.body || {});
  const mine = await findOrClaim(req);
  const { order, state, progress } = await confirmOrder(mine, { proof: payload, confirmedBy: "browser" });
  res.json({ success: true, state, progress: progress || null, order: await buyerView(order, { account: req.kidsUser }) });
});

/* "Check payment" in My orders: every unfinished payment of the last day, asked about now. */
export const checkPayments = handle(async (req, res) => {
  await claimGuestOrders(req.kidsUser);
  res.json({ success: true, ...(await checkBuyerPayments(req.kidsUser._id, { includeFailed: true })) });
});

export const owned = handle(async (req, res) => {
  const { slug } = ownedSchema.parse(req.query);
  await claimGuestOrders(req.kidsUser);
  const book = await KidsBook.findOne({ slug }).select("_id");
  const order = book ? await ownedOrder({ userId: req.kidsUser._id }, book._id).select("orderId") : null;
  res.json({ success: true, owned: Boolean(order), orderId: order?.orderId || null });
});

/* Asked in passing: the page is never kept waiting for a payment company. */
const checkInBackground = (userId) => checkBuyerPayments(userId).catch((error) => console.error("[kids orders] payment check:", error.message));

/*
  The My orders list: short and quick (services/kids/orders/orderList.js). Joining earlier guest orders runs
  alongside; the list is read again only on the rare visit where that added some.
*/
export const orderList = handle(async (req, res) => {
  const [claimed, list] = await Promise.all([claimGuestOrders(req.kidsUser), buyerOrderList(req.kidsUser._id)]);
  res.json({ success: true, ...(claimed?.modifiedCount ? await buyerOrderList(req.kidsUser._id) : list) });
  checkInBackground(req.kidsUser._id);
});

/* One order, opened from the list. */
export const myOrder = handle(async (req, res) => {
  const order = await findOrClaim(req);
  res.json({ success: true, order: await buyerView(order, { account: req.kidsUser }) });
  if (order.status !== "paid") checkInBackground(req.kidsUser._id);
});

const LIBRARY_WAIT_MS = 2_000;

export const library = handle(async (req, res) => {
  await claimGuestOrders(req.kidsUser);
  /*
    Anything paid for but not yet confirmed is asked about now. The page waits only briefly: a slow
    payment company must not hold up the list. The check carries on, and the page has a button for it.
  */
  await Promise.race([
    checkBuyerPayments(req.kidsUser._id).catch((error) => console.error("[kids orders] library check:", error.message)),
    new Promise((resolve) => { setTimeout(resolve, LIBRARY_WAIT_MS).unref?.(); }),
  ]);
  const orders = await KidsOrder.find({ user: req.kidsUser._id, status: "paid" }).sort({ "payment.paidAt": -1 }).limit(100);
  const waiting = await KidsOrder.countDocuments({
    user: req.kidsUser._id, status: "created", kind: { $ne: "physical" }, createdAt: { $gt: new Date(Date.now() - 3600_000) },
  });
  const view = (list) => Promise.all(list.map((o) => buyerView(o, { account: req.kidsUser })));
  res.json({ success: true, purchases: await view(orders), unpaid: await view(await unpaidPrinted(req.kidsUser._id, orders)), unconfirmed: waiting });
});

/* Printed orders still to be paid: the latest try for each book, unless it was bought afterwards. */
const unpaidPrinted = async (userId, paid) => {
  const open = await KidsOrder.find({
    user: userId, kind: "physical", status: { $in: ["created", "failed"] }, replacedBy: null,
    "payment.gatewayOrderId": { $exists: true }, createdAt: { $gt: new Date(Date.now() - 30 * 86400_000) },
  }).sort({ createdAt: -1 }).limit(50);
  const seen = new Set();
  return open.filter((order) => {
    // Each unfinished cart is its own order; single books show only the latest try.
    if (order.cart) return !order.cancellation?.at;
    const book = String(itemId(order.items[0]));
    if (seen.has(book)) return false;
    seen.add(book);
    // A cancelled latest try also hides the older ones for that book.
    if (order.cancellation?.at) return false;
    return !paid.some((p) => p.kind === "physical" && !p.cart && p.createdAt > order.createdAt && String(itemId(p.items[0])) === book);
  });
};

/* Every book this parent has bought, so the shop can offer a review next to it. */
export const purchasedBooks = handle(async (req, res) => {
  await claimGuestOrders(req.kidsUser);
  // A printed book counts once it has arrived: until then (or if cancelled) the shop must not call it bought.
  const orders = await KidsOrder.find({
    user: req.kidsUser._id, status: "paid", "access.revokedAt": null,
    $or: [{ kind: { $ne: "physical" } }, { "delivery.status": "delivered" }],
  }).select("items.slug items.product items.bundle items.quantity items.cancelledQuantity").limit(500);
  const books = orders.flatMap((o) => o.items.filter((i) => !i.product && !i.bundle && (i.quantity || 1) > (i.cancelledQuantity || 0)));
  res.json({ success: true, slugs: [...new Set(books.map((i) => i.slug))] });
});

export const download = handle(async (req, res) => {
  const { orderId, fileId } = downloadParams.parse(req.params);
  await claimGuestOrders(req.kidsUser);
  res.json({ success: true, ...(await fileLink(await findMine(req, orderId), fileId)) });
});

/* ---------------- checkout form: with or without an account ---------------- */

export const quote = handle(async (req, res) => {
  const body = quoteSchema.parse(req.body);
  const priced = await priceCheckout({ ...body, email: req.kidsUser?.email || body.email });
  res.json({
    success: true,
    format: priced.format,
    quantity: priced.quantity,
    maxQuantity: priced.maxQuantity,
    shippingPaise: priced.shippingPaise,
    type: priced.type,
    title: priced.title,
    books: await Promise.all(priced.books.map(async (b) => ({ title: b.title, slug: b.slug, cover: await publicAsset(b.media.cover) }))),
    subtotalPaise: priced.subtotalPaise,
    discountPaise: priced.discountPaise,
    totalPaise: priced.totalPaise,
    cancellationFeePaise: priced.cancellationFeePaise,
    cancellable: priced.format === "physical" && priced.settings.cancellation.buyerCanCancel && priced.books[0].formats.physical.cancellable !== false,
    // Printable books are final, which is said before paying.
    returnPolicy: priced.format === "digital" ? PRINTABLE_POLICY : null,
    couponCode: priced.coupon?.code || null,
  });
});

export const checkoutStart = handle(async (req, res) => {
  const { name, email, countryCode, mobile, type, slug, format, quantity, couponCode, gateway, attribution } = checkoutSchema.parse(req.body);
  const user = req.kidsUser || null;
  const { order, checkout } = await createOrder({
    user, type, slug, format, quantity, couponCode, gateway, track: trackOf(req, attribution),
    // A signed-in buyer's order always belongs to the account email.
    contact: { name, email: user ? user.email : email, countryCode, phone: mobile },
  });
  if (user && !user.mobile) await KidsUser.updateOne({ _id: user._id }, { $set: { mobile, countryCode } });
  // The key opens this one order; it is given only to whoever just made it.
  res.status(201).json({ ...started(order, checkout), orderKey: orderKey(order.orderId) });
});

/* ---------------- the cart ---------------- */

const lineView = async (l, storeAllows) => ({
  kind: l.kind,
  slug: l.slug,
  quantity: l.quantity,
  title: l.title || null,
  path: l.path || null,
  includes: l.kind === "bundle" && l.books ? l.books.map((b) => b.title) : null,
  cover: l.doc ? await publicAsset(l.doc.media.cover) : null,
  unitPricePaise: l.pricePaise ?? null,
  mrpPaise: l.mrpPaise ?? null,
  totalPaise: l.problem ? 0 : l.pricePaise * l.quantity,
  maxPerOrder: l.maxPerOrder ?? null,
  maxQuantity: l.maxQuantity ?? 0, // the most that can be had right now; 0 = sold out
  freeShipping: Boolean(l.freeShipping),
  cancellable: storeAllows && l.cancellable !== false,
  feeRule: l.feeRule || null, // shown before paying: what cancelling one would cost
  dispatchDays: l.dispatchDays ?? null,
  returnPolicy: l.returnPolicy || null,
  problem: l.problem || null,
});

export const cartQuote = handle(async (req, res) => {
  const body = cartQuoteSchema.parse(req.body);
  const priced = await priceCart({ ...body, email: req.kidsUser?.email || body.email });
  const rules = priced.settings.cancellation;
  res.json({
    success: true,
    lines: await Promise.all(priced.lines.map((l) => lineView(l, rules.buyerCanCancel))),
    subtotalPaise: priced.subtotalPaise,
    mrpSavingPaise: priced.mrpSavingPaise,
    discountPaise: priced.discountPaise,
    shippingPaise: priced.shippingPaise,
    printableOnly: priced.printableOnly,
    totalPaise: priced.totalPaise,
    couponCode: priced.coupon?.code || null,
    // Lets the cart show the new discount at once when a quantity changes, before the next quote arrives.
    couponRule: priced.coupon
      ? { type: priced.coupon.type, value: priced.coupon.value, maxDiscountPaise: priced.coupon.maxDiscountPaise || 0, minOrderPaise: priced.coupon.minOrderPaise || 0 }
      : null,
    couponError: priced.couponError,
    freeDelivery: priced.freeDelivery,
    offers: priced.offers,
    ready: priced.ready,
    blocked: priced.blocked,
    cancellation: {
      buyerCanCancel: rules.buyerCanCancel, allowPartial: rules.allowPartial, allowAfterShipping: rules.allowAfterShipping,
      shippedFeePaise: rules.shippedFeePaise, allowAfterPacking: rules.allowAfterPacking, freeCancelHours: rules.freeCancelHours,
      maxCancellations: rules.maxCancellations, feeCapPaise: rules.feeCapPaise, refundDeliveryOnFullCancel: rules.refundDeliveryOnFullCancel,
      recoverDeliveryBelowFree: rules.recoverDeliveryBelowFree, reclaimCouponBelowMinimum: rules.reclaimCouponBelowMinimum,
      policyText: rules.policyText,
    },
    returnsEnabled: priced.settings.returns.enabled,
  });
});

export const cartCheckout = handle(async (req, res) => {
  const { name, email, countryCode, mobile, items, couponCode, gateway, expectedTotalPaise, attribution } = cartOrderSchema.parse(req.body);
  const user = req.kidsUser || null;
  const { order, checkout } = await createCartOrder({
    user, items, couponCode, gateway, expectedTotalPaise, track: trackOf(req, attribution),
    contact: { name, email: user ? user.email : email, countryCode, phone: mobile },
  });
  if (user && !user.mobile) await KidsUser.updateOne({ _id: user._id }, { $set: { mobile, countryCode } });
  res.status(201).json({ ...started(order, checkout), orderKey: orderKey(order.orderId), title: itemsTitle(order) });
});

/* The order named in the address, opened with its private key. A wrong key looks like a missing order. */
const findByKey = async (req) => {
  const orderId = String(req.params.orderId);
  const order = isOrderKey(orderId, req.get("X-Order-Key")) ? await KidsOrder.findOne({ orderId }) : null;
  if (!order) throw new KidsError(404, "NOT_FOUND", "Order not found. Open the link in your purchase email, or log in.");
  return order;
};

export const guestVerify = handle(async (req, res) => {
  const { payload } = verifyOrderSchema.parse(req.body || {});
  const { order, state, progress } = await confirmOrder(await findByKey(req), { proof: payload, confirmedBy: "browser" });
  res.json({ success: true, state, progress: progress || null, order: await buyerView(order) });
});

export const guestDownload = handle(async (req, res) => {
  const { orderId, fileId } = downloadParams.parse(req.params);
  res.json({ success: true, ...(await fileLink(await findByKey({ ...req, params: { orderId }, get: (h) => req.get(h) }), fileId)) });
});

/* "Download all": one ZIP. See services/kids/orders/downloads.js. */
export const downloadAll = handle(async (req, res) => {
  await claimGuestOrders(req.kidsUser);
  res.json({ success: true, ...(await prepareZip(await findMine(req, req.params.orderId))) });
});

export const guestDownloadAll = handle(async (req, res) => res.json({ success: true, ...(await prepareZip(await findByKey(req))) }));

/* A person opened this link, so a problem is shown as a small page rather than as data. */
const zipProblem = (res, status, message) =>
  res.status(status).type("html").send(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Download</title><body style="font-family:system-ui,sans-serif;background:#fffbf3;color:#281830;padding:24px;max-width:420px;margin:0 auto"><h1 style="font-size:20px">We couldn't start your download</h1><p style="line-height:1.5">${message}</p><p><a href="${kidsFrontendUrl()}/library" style="display:block;text-align:center;background:#752670;color:#fff;padding:14px;border-radius:999px;font-weight:700;text-decoration:none">Go to My orders</a></p>`);

export const sendZip = async (req, res) => {
  let found;
  try {
    found = await zipContents(req.params.token);
  } catch (error) {
    if (!(error instanceof KidsError)) console.error("[kids downloads] zip:", error.message);
    return zipProblem(res, error instanceof KidsError ? error.status : 500, error instanceof KidsError ? error.message : "Something went wrong. Please try again in a minute.");
  }
  const entries = found.files.map((f) => ({ name: f.name, size: f.size, open: () => getObjectStream(f.key) }));
  res.set({
    "Content-Type": "application/zip",
    "Content-Disposition": `attachment; filename="${found.fileName.replace(/[^\w.\- ]+/g, "_")}"; filename*=UTF-8''${encodeFileName(found.fileName)}`,
    "Content-Length": String(zipSize(entries)),
    "Cache-Control": "private, no-store, no-transform", // no-transform: never re-compressed on the way
    "X-Accel-Buffering": "no",
    "X-Robots-Tag": "noindex",
  });
  if (req.method === "HEAD") return res.end();
  try {
    await pipeline(Readable.from(zipChunks(entries)), res);
  } catch (error) {
    // The headers have gone: cutting the connection makes the browser show a failed download, not a broken file.
    if (error.code !== "ERR_STREAM_PREMATURE_CLOSE") console.error("[kids downloads] zip stopped:", error.message);
    res.destroy();
  }
  return undefined;
};

export const guestReview = handle(async (req, res) => {
  const body = reviewSchema.parse(req.body);
  const order = await findByKey(req);
  res.status(201).json({ success: true, message: "Thank you for your review!", ...(await saveOrderReview(order, body)) });
});

/* ---------------- printed orders: paying later, and the delivery address ---------------- */

const resume = async (req, res, order, { withKey } = {}) => {
  const { gateway } = resumeSchema.parse(req.body || {});
  const result = await resumePayment(order, { gateway });
  res.json({
    ...started(result.order, result.checkout),
    state: result.state,
    // A restarted order has a new number, so it needs its own key. Only someone who could open the old one gets it.
    ...(withKey ? { orderKey: orderKey(result.order.orderId) } : {}),
    contact: { name: result.order.customer.name, email: result.order.customer.email, contact: `${result.order.customer.countryCode || ""}${result.order.customer.phone || ""}` },
    title: itemsTitle(result.order),
  });
};

export const payOrder = handle(async (req, res) => {
  await claimGuestOrders(req.kidsUser);
  await resume(req, res, await findMine(req, req.params.orderId));
});

export const guestPay = handle(async (req, res) => resume(req, res, await findByKey(req), { withKey: true }));

export const setAddress = handle(async (req, res) => {
  const address = addressSchema.parse(req.body);
  await claimGuestOrders(req.kidsUser);
  const order = await saveAddress(await findMine(req, req.params.orderId), address);
  res.json({ success: true, order: await buyerView(order, { account: req.kidsUser }) });
});

export const guestAddress = handle(async (req, res) => {
  const address = addressSchema.parse(req.body);
  const order = await saveAddress(await findByKey(req), address);
  res.json({ success: true, order: await buyerView(order) });
});

/* ---------------- cancelling a printed order ---------------- */

const sendQuote = async (req, res, order) => {
  const { lines } = cancelQuoteSchema.parse(req.body || {});
  const { order: _, next, ...quote } = await cancelQuote(order, { lines });
  res.json({ success: true, ...quote });
};

export const quoteCancel = handle(async (req, res) => {
  await claimGuestOrders(req.kidsUser);
  await sendQuote(req, res, await findMine(req, req.params.orderId));
});
export const guestQuoteCancel = handle(async (req, res) => sendQuote(req, res, await findByKey(req)));

export const cancelOrder = handle(async (req, res) => {
  const body = cancelSchema.parse(req.body);
  await claimGuestOrders(req.kidsUser);
  const order = await cancelByBuyer(await findMine(req, req.params.orderId), body);
  res.json({ success: true, order: await buyerView(order, { account: req.kidsUser }) });
});
export const guestCancel = handle(async (req, res) => {
  const body = cancelSchema.parse(req.body);
  const order = await cancelByBuyer(await findByKey(req), body);
  res.json({ success: true, order: await buyerView(order) });
});

/* ---------------- refunds and replacements after delivery ---------------- */

/* One handler for both ways in: the signed-in buyer, or the order's private key. */
const forBuyer = (work) => ({
  signedIn: handle(async (req, res) => {
    await claimGuestOrders(req.kidsUser);
    await work(req, res, await findMine(req, req.params.orderId), req.kidsUser);
  }),
  byKey: handle(async (req, res) => work(req, res, await findByKey(req))),
});
const sendOrder = async (res, order, account, extra = {}) => res.json({ success: true, ...extra, order: await buyerView(order, { account }) });
const returnIdOf = (req) => returnParams.parse(req.params).returnId;

/* No new requests while returns are off for the store. Requests already made carry on. */
const needReturnsOn = async () => {
  if (!(await getStoreSettings()).returns.enabled) throw new KidsError(409, "NOT_RETURNABLE", "Items can't be returned or replaced.");
};

export const returnQuote = forBuyer(async (req, res, order) => {
  await needReturnsOn();
  res.json({ success: true, quote: quoteReturn(order, returnRequestSchema.parse(req.body)) });
});
export const returnCreate = forBuyer(async (req, res, order, account) => {
  await needReturnsOn();
  const updated = await requestReturn(order, returnRequestSchema.parse(req.body));
  await sendOrder(res, updated, account, { message: "Request sent. We'll email you our answer." });
});
export const returnWithdraw = forBuyer(async (req, res, order, account) => sendOrder(res, await withdrawReturn(order, returnIdOf(req)), account));
export const returnPay = forBuyer(async (req, res, order, account) => {
  const { gateway } = resumeSchema.parse(req.body || {});
  const paying = order.returns?.find((r) => r.id === returnIdOf(req));
  // The order's own gateway unless the website prefers another that is set up.
  const result = await payReturnFee(order, returnIdOf(req), { gateway: pickGateway("KIDS", gateway || paying?.fee?.gateway || order.payment.gateway) });
  const { name, email, countryCode, phone } = result.order.customer;
  res.json({
    success: true, state: result.state, checkout: result.checkout, amountPaise: result.amountPaise || 0,
    contact: { name, email, contact: `${countryCode || ""}${phone || ""}` },
    order: await buyerView(result.order, { account }),
  });
});
export const returnVerify = forBuyer(async (req, res, order, account) => {
  const { payload } = verifyOrderSchema.parse(req.body || {});
  const updated = await checkReturnFee(order, returnIdOf(req), { proof: payload });
  const fee = updated.returns.find((r) => r.id === returnIdOf(req))?.fee;
  await sendOrder(res, updated, account, { state: fee?.status === "paid" ? "paid" : "pending" });
});

/* Gateway -> server. Raw body; the signature is checked by the shared processor, and the gateway is asked again. */
export const kidsPaymentWebhook = async (req, res) => {
  const gateway = String(req.params.gateway || "").toLowerCase();
  if (!KIDS_GATEWAYS.includes(gateway) || !Buffer.isBuffer(req.body)) return res.status(404).json({ success: false });
  try {
    const parsed = parseWebhook({ product: "KIDS", gateway, rawBody: req.body.toString("utf8"), headers: req.headers });
    if (parsed.reason === "WEBHOOK_SECRET_MISSING") {
      klog.error("webhook_secret_missing", { gateway });
      return res.status(503).json({ success: false });
    }
    if (!parsed.valid) {
      klog.warn("webhook_bad_signature", { gateway, ip: req.ip });
      return res.status(400).json({ success: false, message: "Invalid signature" });
    }
    if (parsed.ignore) return res.json({ success: true });
    klog.info("webhook_received", { gateway, gatewayOrderId: parsed.gatewayOrderId });

    // Payments of other products reach the same gateway account: simply not ours.
    const order = await KidsOrder.findOne({ "payment.gateway": gateway, "payment.gatewayOrderId": parsed.gatewayOrderId });
    if (order && order.status !== "paid") await confirmOrder(order, { confirmedBy: "webhook" });
    if (!order) await settleFeeWebhook(gateway, parsed.gatewayOrderId); // a replacement fee
    return res.json({ success: true });
  } catch (error) {
    console.error("[kids orders] webhook:", error.message);
    klog.error("webhook_failed", { gateway, ...errorFields(error) });
    return res.status(500).json({ success: false }); // the gateway tries again
  }
};
