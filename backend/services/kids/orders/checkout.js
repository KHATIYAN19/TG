/*
  Paying for a book. Three rules:
    1. The price comes from the database, never from the browser.
    2. An order is "paid" only after the gateway itself confirms the money AND the amount (services/payments).
    3. Paying is settled exactly once, however many times we hear about it (browser, webhook, background check).
*/
import { KIDS, KIDS_GATEWAYS, kidsFrontendUrl } from "../../../config/kids.js";
import KidsBook from "../../../models/kids/KidsBook.js";
import KidsBundle from "../../../models/kids/KidsBundle.js";
import KidsOrder from "../../../models/kids/KidsOrder.js";
import { getStoreSettings } from "../../../models/kids/KidsSettings.js";
import { BACKEND_URL } from "../../../config/urls.js";
import { envInt } from "../../../utils/limits.js";
import { gatewayPhone } from "../../../utils/phone.js";
import { createPayment, newOrderRef, paymentStatus, pickGateway, verifyPayment, PaymentError } from "../../payments/index.js";
import { KidsError } from "../errors.js";
import { errorFields, klog } from "../logger.js";
import { mailIsOurs, requestOrderEmail } from "./orderMail.js";
import { takeStock } from "./stock.js";
import { cartItems, couponRule, downloadOf, plainRules, priceCart, returnPolicyOf, returnRulesFor } from "./cart.js";
import { cartKindOf, isDownload, itemDocs, itemId, itemModel, itemsTitle } from "./itemRef.js";
import { sendKidsPurchase } from "../metaPurchase.js";
import { applyCoupon, countUse, reserveUse } from "./coupons.js";
import { bookPrice, buyableLimit, cancellationFeeFor, isBundleBuyable, isBuyable, isPhysicalListed, liveBook, liveBundle, PRINTABLE_POLICY, shares, shippingFor } from "./products.js";

export { isBuyable };

const PRODUCT = "KIDS"; // KIDS_PAYMENT_GATEWAY overrides PAYMENT_GATEWAY

/* Paid, not revoked, not expired. */
export const activeAccess = () => ({
  status: "paid",
  "access.revokedAt": null,
  $or: [{ "access.expiresAt": null }, { "access.expiresAt": { $gt: new Date() } }],
});

/* The buyer is an account, or (without one) an email address. */
const buyerFilter = ({ userId, email }) => (userId ? { user: userId } : { "customer.email": email });

/* A paid order in which this book's digital copy is still available to this buyer. */
export const ownedOrder = (buyer, bookId) =>
  KidsOrder.findOne({
    ...buyerFilter(buyer),
    ...activeAccess(),
    items: {
      $elemMatch: {
        book: bookId, format: "digital", cancelledQuantity: { $not: { $gt: 0 } }, returnedQuantity: { $not: { $gt: 0 } },
        $or: [{ expiresAt: null }, { expiresAt: { $gt: new Date() } }],
      },
    },
  });

const snapshot = (book, pricePaise = bookPrice(book)) => ({
  book: book._id,
  format: "digital",
  title: book.title,
  slug: book.slug,
  pricePaise,
  mrpPaise: book.formats.digital.mrpPaise,
  ...downloadOf(book),
});

/* The "Order printed book" button charges only the book's own fee (never the store's cart rule). */
const ownFeePerCopy = (p) =>
  p.cancellationFeeType === "none" ? 0
    : p.cancellationFeeType === "percent" ? Math.floor((p.pricePaise * (p.cancellationFeePercent || 0)) / 100)
      : p.cancellationFeePaise || 0;

const physicalSnapshot = (book, quantity, settings, discountPaise) => {
  const p = book.formats.physical;
  return {
    book: book._id, format: "physical", title: book.title, slug: book.slug, quantity, sku: p.sku, cancellationFeePaise: ownFeePerCopy(p),
    cancellable: p.cancellable !== false, returnPolicy: returnPolicyOf("book", book, settings), discountPaise,
    pricePaise: p.pricePaise, mrpPaise: p.mrpPaise, files: [],
  };
};

/* Only Razorpay or Cashfree. The website's preference is honoured when that gateway has keys. */
const chooseGateway = (preferred) => {
  const wanted = KIDS_GATEWAYS.includes(preferred) ? preferred : undefined;
  const chosen = pickGateway(PRODUCT, wanted);
  if (KIDS_GATEWAYS.includes(chosen)) return chosen;
  const configured = paymentStatus(PRODUCT).gateways.find((g) => g.configured && KIDS_GATEWAYS.includes(g.id));
  if (configured) return configured.id;
  throw new KidsError(503, "PAYMENTS_UNAVAILABLE", "Payments are not available right now. Please try again later.");
};

/* ---------------- settle: the only door to "paid" ---------------- */

export const settleOrder = async (order, result, confirmedBy) => {
  const now = new Date();
  const physical = order.kind === "physical";
  const books = await KidsBook.find({ _id: { $in: order.items.filter(isDownload).map((i) => i.book) } });
  const byId = new Map(books.map((b) => [String(b._id), b]));

  // Each book gets its files as they are at the moment of payment (the admin may have updated them meanwhile).
  const items = order.items.map((stored) => {
    const item = stored.toObject?.() || stored;
    if (!isDownload(item)) return item;
    const book = byId.get(String(item.book));
    return {
      ...item,
      files: book?.formats.digital.files.length ? snapshot(book).files : item.files,
      expiresAt: item.accessDays ? new Date(now.getTime() + item.accessDays * 86400000) : null,
    };
  });
  // The order as a whole stays open as long as any of its books is.
  // (A parcel order stays open; each printable book in it keeps its own end date.)
  const ends = physical ? [null] : items.map((i) => i.expiresAt);
  const expiresAt = ends.includes(null) ? null : new Date(Math.max(...ends));

  const buyer = { userId: order.user, email: order.customer.email };
  let duplicateOf = null;
  if (physical) {
    // Buying a printed book twice is normal. It is a mistake only when an order and its restart were both paid.
    const { replacedBy } = (await KidsOrder.findById(order._id).select("replacedBy")) || {};
    const twin = await KidsOrder.findOne({ status: "paid", $or: [{ replacedBy: order.orderId }, ...(replacedBy ? [{ orderId: replacedBy }] : [])] }).select("orderId");
    duplicateOf = twin?.orderId || null;
  } else {
    const earlier = (await Promise.all(items.map((i) => ownedOrder(buyer, i.book).select("orderId")))).filter(Boolean);
    // Paying again is only a mistake when every book was already owned.
    duplicateOf = earlier.length === items.length && earlier[0].orderId !== order.orderId ? earlier[0].orderId : null;
  }

  const markPaid = (cancelled, extra) => KidsOrder.findOneAndUpdate(
    { _id: order._id, status: { $ne: "paid" }, "cancellation.at": cancelled ? { $ne: null } : null },
    {
      $set: {
        ...extra,
        status: "paid",
        items,
        "payment.paymentId": result.paymentId || undefined,
        "payment.method": result.method || null,
        "payment.paidAt": now,
        "payment.confirmedBy": confirmedBy,
        "payment.failureReason": null,
        "access.expiresAt": expiresAt,
        ...(physical && !extra.delivery ? { delivery: { status: "awaiting_address" } } : {}),
        ...(duplicateOf ? { duplicateOf } : {}),
      },
    },
    { new: true }
  );
  let paid = await markPaid(false, {});
  /* Money that arrives for an order the buyer had already cancelled unpaid: nothing is sent, all of it is owed back. */
  let late = false;
  if (!paid && physical) {
    // A cart order keeps its lines too, all marked cancelled.
    const lost = order.cart
      ? {
          "cart.subtotalPaise": 0, "cart.discountPaise": 0, "cart.shippingPaise": 0,
          cancellations: [{ id: "C1", at: now, by: "buyer", stage: "unpaid", reason: "Paid after cancelling", lines: items.map((i) => ({ lineId: i.lineId, title: i.title, quantity: i.quantity })), feePaise: 0, refundPaise: order.amountPaise }],
        }
      : {};
    if (order.cart) for (const item of items) item.cancelledQuantity = item.quantity;
    paid = await markPaid(true, {
      ...lost,
      delivery: { status: "cancelled", cancelledAt: now },
      "cancellation.refundPaise": order.amountPaise,
      refund: { status: order.amountPaise ? "requested" : "not_required", amountPaise: order.amountPaise, requestedAt: now },
    });
    late = Boolean(paid);
    if (late) {
      console.warn(`[kids orders] ${paid.orderId} was paid after the buyer cancelled it: refund it.`);
      klog.error("payment_after_cancel", { orderId: paid.orderId, amountPaise: paid.amountPaise, action: "refund it" });
    }
  }
  if (!paid) return KidsOrder.findById(order._id); // someone else settled it first: nothing more to do

  if (physical && !late) await takeStock(paid);
  if (!late) for (const item of paid.items) await itemModel(item).updateOne({ _id: itemId(item) }, { $inc: { "stats.unitsSold": item.quantity || 1 } });
  if (paid.bundle?.id) await KidsBundle.updateOne({ _id: paid.bundle.id }, { $inc: { "stats.unitsSold": 1 } });
  // A free order took its coupon use before it was made.
  if (paid.coupon?.code && paid.amountPaise > 0) await countUse(paid.coupon.code);
  if (!late) void sendKidsPurchase(paid); // Meta Conversions API (Meta-ad sales only); never awaited, never throws
  if (paid.duplicateOf) klog.error("payment_duplicate", { orderId: paid.orderId, duplicateOf: paid.duplicateOf, action: "refund one" });
  if (paid.duplicateOf) console.warn(`[kids orders] ${paid.orderId} paid twice for the same book as ${paid.duplicateOf}: refund one.`);

  try {
    const settings = await getStoreSettings();
    // A buyer without an account only gets back to the files through this email, so it is always sent.
    // A printed order always sends it too: it carries the link for adding the delivery address.
    // Printable books go with that first email, in a cart with printed items too.
    const attachFiles = settings.email.sendAfterPurchase && settings.email.attachFiles;
    if (physical) await requestOrderEmail(paid, { attachFiles: attachFiles && !late });
    else if (settings.email.sendAfterPurchase || paid.guest) await requestOrderEmail(paid, { attachFiles });
  } catch (error) {
    console.error("[kids orders] could not start the purchase email:", paid.orderId, error.message);
    klog.error("order_mail_not_started", { orderId: paid.orderId, ...errorFields(error) });
  }
  return KidsOrder.findById(paid._id);
};

/* ---------------- price ---------------- */

/* A printed copy: one book, a quantity, and one delivery charge. */
const pricePhysical = async ({ slug, quantity, config }) => {
  const book = await liveBook(slug);
  if (!book) throw new KidsError(404, "NOT_FOUND", "We couldn't find that book.");
  if (!isPhysicalListed(book, config)) throw new KidsError(409, "NOT_FOR_SALE", "This printed book can't be ordered right now.");
  const p = book.formats.physical;
  if (quantity > p.maxPerOrder) throw new KidsError(409, "QUANTITY_LIMIT", `You can order up to ${p.maxPerOrder} of this book at a time.`, { maxQuantity: p.maxPerOrder });
  const limit = buyableLimit(p, p.maxPerOrder);
  if (quantity > limit) {
    throw new KidsError(409, "OUT_OF_STOCK", limit ? `Only ${limit} available right now.` : "This printed book is sold out.", { maxQuantity: limit });
  }
  return { type: "book", format: "physical", title: book.title, books: [book], feePerCopyPaise: ownFeePerCopy(p), cancellable: p.cancellable !== false, quantity, maxQuantity: limit, subtotalPaise: p.pricePaise * quantity, shippingPaise: shippingFor(book) };
};

const priceDigital = async ({ type, slug, config }) => {
  const base = { format: "digital", quantity: 1, maxQuantity: 1, shippingPaise: 0 };
  if (type === "bundle") {
    const found = await liveBundle(slug);
    if (!found) throw new KidsError(404, "NOT_FOUND", "We couldn't find that bundle.");
    if (!isBundleBuyable(found.bundle, found.complete, config)) throw new KidsError(409, "NOT_FOR_SALE", "This bundle can't be bought right now.");
    return { ...base, type, title: found.bundle.title, bundle: found.bundle, books: found.books, subtotalPaise: found.bundle.formats.digital.pricePaise };
  }
  const book = await liveBook(slug);
  if (!book) throw new KidsError(404, "NOT_FOUND", "We couldn't find that book.");
  if (!isBuyable(book, config)) throw new KidsError(409, "NOT_FOR_SALE", "This digital copy can't be bought right now.");
  return { ...base, type: "book", title: book.title, books: [book], subtotalPaise: bookPrice(book) };
};

/* What is being bought and what it costs. Used for the checkout summary and for the order itself. */
export const priceCheckout = async ({ type, slug, format = "digital", quantity = 1, couponCode, email, settings }) => {
  const config = settings || (await getStoreSettings());
  const product = format === "physical" ? await pricePhysical({ slug, quantity, config }) : await priceDigital({ type, slug, config });

  // A coupon takes money off the books, never off the delivery charge.
  const applied = couponCode ? await applyCoupon({ code: couponCode, subtotalPaise: product.subtotalPaise, email }) : null;
  const discountPaise = applied?.discountPaise || 0;
  const totalPaise = product.subtotalPaise - discountPaise + product.shippingPaise;
  // What would be kept back if this order were cancelled, shown before paying.
  const cancellationFeePaise = format === "physical" ? cancellationFeeFor(product.feePerCopyPaise, quantity, totalPaise) : 0;
  return { ...product, coupon: applied?.coupon || null, discountPaise, totalPaise, cancellationFeePaise, settings: config };
};

/* ---------------- create ---------------- */

/*
  user     the signed-in buyer, or null
  contact  who the order is for: { name, email, countryCode, phone }
  Returns { order, checkout }.
*/
export const createOrder = async ({ user, type = "book", slug, format = "digital", quantity = 1, couponCode, contact, gateway: preferred, track }) => {
  const priced = await priceCheckout({ type, slug, format, quantity, couponCode, email: contact.email });
  const physical = priced.format === "physical";

  // Only an account is told what it already owns: a guest's typed email must not reveal anyone's purchases.
  if (user && !physical) {
    const owned = await Promise.all(priced.books.map((b) => ownedOrder({ userId: user._id }, b._id).select("orderId")));
    if (owned.every(Boolean)) {
      throw new KidsError(409, "ALREADY_OWNED", type === "bundle" ? "You already have every book in this bundle." : "You already have this book. It's in your library.", { orderId: owned[0].orderId });
    }
  }

  let items;
  if (physical) items = [physicalSnapshot(priced.books[0], priced.quantity, priced.settings, priced.discountPaise)];
  else {
    const parts = shares(priced.totalPaise, priced.books.map((b) => bookPrice(b)));
    items = priced.books.map((book, i) => ({
      ...snapshot(book, type === "bundle" || priced.coupon ? parts[i] : bookPrice(book)),
      lineId: `L${i + 1}`,
      returnPolicy: PRINTABLE_POLICY,
    }));
  }
  const base = {
    orderId: newOrderRef("KID"),
    user: user?._id || null,
    guest: !user,
    customer: contact,
    ...(track || {}),
    kind: priced.format,
    items,
    returnRules: returnRulesFor(priced.settings, priced.coupon),
    ...(physical ? { buyerCanCancel: priced.settings.cancellation.buyerCanCancel } : {}),
    shippingPaise: priced.shippingPaise,
    subtotalPaise: priced.subtotalPaise,
    amountPaise: priced.totalPaise,
    ...(priced.bundle ? { bundle: { id: priced.bundle._id, title: priced.bundle.title, slug: priced.bundle.slug } } : {}),
    ...(priced.coupon ? { coupon: { code: priced.coupon.code, discountPaise: priced.discountPaise } } : {}),
  };
  return startPayment(base, { user, contact, preferred, coupon: priced.coupon, title: priced.title,
    notes: priced.bundle ? { bundle_id: String(priced.bundle._id) } : { book_id: String(priced.books[0]._id) },
  });
};

/* A cart order: several printed books and products, one payment. The total shown must still be right. */
export const createCartOrder = async ({ user, items, couponCode, contact, gateway: preferred, expectedTotalPaise, track }) => {
  const priced = await priceCart({ items, couponCode, email: contact.email });
  if (!priced.ready) {
    const problem = priced.lines.find((l) => l.problem);
    throw new KidsError(409, problem?.problem.code || "CART_NOT_READY", problem ? `${problem.title || "An item"}: ${problem.problem.message}` : priced.blocked);
  }
  if (priced.couponError) throw new KidsError(400, "INVALID_COUPON", priced.couponError, { issues: [{ path: "couponCode", message: priced.couponError }] });
  if (expectedTotalPaise !== undefined && expectedTotalPaise !== priced.totalPaise) {
    throw new KidsError(409, "PRICE_CHANGED", "The total has changed. Please check your cart and confirm again.", { totalPaise: priced.totalPaise });
  }

  // Only an account is told what it already owns (see createOrder).
  if (user) {
    for (const line of priced.lines.filter((l) => l.kind === "printable")) {
      const owned = await ownedOrder({ userId: user._id }, line.doc._id).select("orderId");
      if (owned) throw new KidsError(409, "ALREADY_OWNED", `You already have the printable "${line.title}". It's in My orders. Remove it from your cart to continue.`, { orderId: owned.orderId });
    }
  }

  const { coupon } = priced;
  const lines = cartItems(priced.lines);
  const common = {
    orderId: newOrderRef("KID"),
    user: user?._id || null,
    guest: !user,
    customer: contact,
    ...(track || {}),
    returnRules: returnRulesFor(priced.settings, coupon),
    subtotalPaise: priced.subtotalPaise,
    amountPaise: priced.totalPaise,
    ...(coupon ? { coupon: { code: coupon.code, discountPaise: priced.discountPaise } } : {}),
  };

  if (priced.printableOnly) {
    // Nothing to send: an ordinary download order. Like every download order, each line holds what was paid for it.
    const items = lines.map(({ discountPaise, ...line }) => ({ ...line, pricePaise: line.pricePaise - discountPaise }));
    const base = { ...common, kind: "digital", items, shippingPaise: 0 };
    return startPayment(base, { user, contact, preferred, coupon, title: itemsTitle({ ...base, cart: true }), notes: { cart_lines: String(items.length) } });
  }

  const rules = {
    ...plainRules(priced.settings),
    wasFreeByAmount: priced.shippingPaise === 0 && priced.settings.delivery.freeAbovePaise > 0 && priced.shippedPaise >= priced.settings.delivery.freeAbovePaise,
    ...(coupon ? { coupon: couponRule(coupon) } : {}),
  };
  const base = {
    ...common,
    kind: "physical",
    items: lines,
    shippingPaise: priced.shippingPaise,
    cart: { subtotalPaise: priced.subtotalPaise, discountPaise: priced.discountPaise, shippingPaise: priced.shippingPaise, version: 0, rules },
  };
  return startPayment(base, { user, contact, preferred, coupon, title: itemsTitle(base), notes: { cart_lines: String(lines.length) } });
};

/* Saves the order and opens its payment. A free order is finished straight away. */
const startPayment = async (base, { user, contact, preferred, coupon, title, notes }) => {
  const physical = base.kind === "physical";
  if (base.amountPaise === 0) {
    if (coupon) await reserveUse(coupon);
    const order = await KidsOrder.create({ ...base, payment: { gateway: "free" } });
    klog.info("checkout_free_order", { orderId: order.orderId, kind: base.kind, email: contact.email });
    return { order: await settleOrder(order, {}, "free"), checkout: null };
  }

  const front = kidsFrontendUrl();
  if (!front) throw new KidsError(503, "PAYMENTS_UNAVAILABLE", "Payments are not set up yet (KIDS_FRONTEND_URL is missing).");

  const gateway = chooseGateway(preferred);
  const contactPhone = gatewayPhone({ mobile: contact.phone });
  if (gateway === "cashfree" && !contactPhone) {
    throw new KidsError(400, "PHONE_REQUIRED", "Enter your mobile number to pay.");
  }

  const order = await KidsOrder.create({ ...base, payment: { gateway } });
  try {
    const started = await createPayment({
      product: PRODUCT,
      gateway,
      orderRef: order.orderId,
      amountPaise: order.amountPaise,
      currency: order.currency,
      customer: { id: user?._id || order.orderId, name: contact.name, email: contact.email, phone: contactPhone, rawPhone: contact.phone },
      // The buyer comes straight back to the website, which then asks us to check the payment.
      returnUrl: `${front}/payment/result?order=${encodeURIComponent(order.orderId)}`,
      webhookUrl: `${BACKEND_URL}/api/${KIDS.slug}/payments/webhook/${gateway}`,
      description: title.slice(0, 100),
      merchantName: KIDS.name,
      notes: { app: KIDS.slug, ...notes },
    });
    order.payment.mode = started.mode;
    order.payment.gatewayOrderId = started.gatewayOrderId;
    if (physical) order.checkout = started.checkout;
    await order.save();
    klog.info("payment_created", { orderId: order.orderId, gateway, mode: started.mode, gatewayOrderId: started.gatewayOrderId, amountPaise: order.amountPaise, kind: base.kind, email: contact.email, userId: user?._id ? String(user._id) : undefined });
    return { order, checkout: started.checkout };
  } catch (error) {
    await KidsOrder.updateOne({ _id: order._id, status: "created" }, { $set: { status: "failed", "payment.failureReason": error.code || "CREATE_FAILED" } });
    klog.error("payment_create_failed", { orderId: order.orderId, gateway, amountPaise: order.amountPaise, email: contact.email, ...errorFields(error) });
    if (error instanceof PaymentError) throw new KidsError(error.status, error.code, error.message);
    throw error;
  }
};

/* ---------------- confirm ---------------- */

/* The buyer is watching a button: a slow gateway gets this long, then they are told to try again. */
const gatewayWaitMs = () => envInt("KIDS_PAYMENT_CHECK_TIMEOUT_MS", 10_000);
const within = (ms, promise) => {
  let timer;
  const late = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new KidsError(504, "GATEWAY_SLOW", "The payment company is slow to answer. Your payment is safe: please check again in a moment.")), ms);
  });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
};

/* One question at a time for each order: the page's own checks, a tap and a webhook share the answer. */
const asking = new Map();
const askGateway = (order, proof) => {
  const key = `${order.orderId}:${proof ? JSON.stringify(proof) : ""}`;
  if (!asking.has(key)) {
    const answer = within(gatewayWaitMs(), verifyPayment({
      product: PRODUCT,
      gateway: order.payment.gateway,
      mode: order.payment.mode,
      gatewayOrderId: order.payment.gatewayOrderId,
      expectedAmountPaise: order.amountPaise,
      proof,
    })).finally(() => asking.delete(key));
    asking.set(key, answer);
  }
  return asking.get(key);
};

/*
  Asks the gateway about one order. proof = the signed answer from Razorpay's window (optional).
  Returns { order, state: "paid" | "pending" | "failed", progress? }.
  progress (pending only): "processing" = the bank has a payment in hand, "none" = nothing has arrived.
*/
export const confirmOrder = async (order, { proof, confirmedBy }) => {
  if (order.status === "paid") return { order, state: "paid" };
  if (!order.payment.gatewayOrderId) return { order, state: "failed" };

  let result;
  try {
    result = await askGateway(order, proof);
  } catch (error) {
    klog.error("payment_check_failed", { orderId: order.orderId, gateway: order.payment.gateway, confirmedBy, ...errorFields(error) });
    if (error instanceof PaymentError) throw new KidsError(error.status, error.code, error.message);
    throw error;
  }
  await KidsOrder.updateOne({ _id: order._id }, { $set: { "payment.lastCheckedAt": new Date() }, $inc: { "payment.checks": 1 } });

  if (result.status === "paid") {
    if (result.currency && result.currency !== order.currency) {
      console.error(`[kids orders] ${order.orderId}: paid in ${result.currency}, expected ${order.currency}`);
      klog.error("payment_currency_mismatch", { orderId: order.orderId, paid: result.currency, expected: order.currency });
      return { order, state: "failed" };
    }
    const settled = await settleOrder(order, result, confirmedBy);
    klog.info("payment_paid", { orderId: order.orderId, gateway: order.payment.gateway, confirmedBy, paymentId: result.paymentId, method: result.method, amountPaise: order.amountPaise, email: order.customer?.email });
    return { order: settled, state: "paid" };
  }

  if (result.status === "failed") {
    // A bad proof from a browser says nothing about the real payment, so it must not fail the order.
    if (!proof) {
      await KidsOrder.updateOne({ _id: order._id, status: "created" }, { $set: { status: "failed", "payment.failureReason": result.reason } });
    }
    klog.warn("payment_failed", { orderId: order.orderId, gateway: order.payment.gateway, confirmedBy, reason: result.reason, fromBrowserProof: Boolean(proof), amountPaise: order.amountPaise, email: order.customer?.email });
    return { order: await KidsOrder.findById(order._id), state: "failed" };
  }
  return { order, state: "pending", progress: result.progress || null };
};

/* ---------------- paying later ---------------- */

/* A restarted order keeps the ad touch of the one it replaces. */
const trackFrom = (order) => ({ attribution: order.attribution, ipAddress: order.ipAddress, userAgent: order.userAgent });

const REUSE_MS = 23 * 3600_000; // the background check watches an order for 24 hours

/*
  A printed order whose payment was not finished (window closed, payment failed, came back another day).
  The gateway is asked first, so nobody is charged twice. A recent order reopens the same payment;
  an old or failed one is restarted as a new order at today's price.
  Returns { order, checkout, state }.
*/
export const resumePayment = async (order, { gateway } = {}) => {
  if (order.kind !== "physical") throw new KidsError(409, "INVALID_STATE", "Please start this purchase again from the book page.");
  const refuseCancelled = (o) => { if (o.cancellation?.at) throw new KidsError(409, "ORDER_CANCELLED", "This order was cancelled. Please order again from the book page."); };
  refuseCancelled(order);
  if (order.status === "paid") return { order, checkout: null, state: "paid" };

  if (order.payment.gatewayOrderId) {
    const checked = await confirmOrder(order, { confirmedBy: "browser" });
    if (checked.state === "paid") return { order: checked.order, checkout: null, state: "paid" };
  }
  const fresh = await KidsOrder.findById(order._id);
  refuseCancelled(fresh);
  if (fresh.replacedBy) {
    const next = await KidsOrder.findOne({ orderId: fresh.replacedBy });
    if (next) return resumePayment(next, { gateway });
  }

  if (fresh.cart) return resumeCart(fresh, { gateway });

  const item = fresh.items[0];
  const book = await KidsBook.findById(item.book).select("slug");
  if (!book) throw new KidsError(409, "NOT_FOR_SALE", "This printed book can't be ordered any more.");

  if (reusable(fresh)) {
    // Only checks that it can still be had: the price stays as it was ordered.
    await priceCheckout({ slug: book.slug, format: "physical", quantity: item.quantity });
    return { order: fresh, checkout: fresh.checkout, state: "pending" };
  }

  const { name, email, countryCode, phone } = fresh.customer;
  const user = fresh.user ? { _id: fresh.user } : null;
  const made = await createOrder({
    user, slug: book.slug, format: "physical", quantity: item.quantity, couponCode: fresh.coupon?.code, gateway,
    contact: { name, email, countryCode, phone }, track: trackFrom(fresh),
  });
  if (!user) await KidsOrder.updateOne({ _id: made.order._id }, { $set: { guest: true } });
  await KidsOrder.updateOne({ _id: fresh._id }, { $set: { replacedBy: made.order.orderId } });
  return { ...made, state: made.order.status === "paid" ? "paid" : "pending" };
};

const reusable = (order) => order.status === "created" && order.checkout && Date.now() - order.createdAt.getTime() < REUSE_MS;

/* The same for a cart order: reopen the same payment, or start again from today's prices. */
const resumeCart = async (order, { gateway }) => {
  const docs = await itemDocs(order.items, "slug");
  const items = order.items.map((i) => ({ kind: cartKindOf(i), slug: docs.get(String(itemId(i)))?.slug || i.slug, quantity: i.quantity }));

  if (reusable(order)) {
    // Only checks that everything can still be had: the prices stay as they were ordered.
    const now = await priceCart({ items });
    const gone = now.lines.find((l) => l.problem);
    if (gone) throw new KidsError(409, gone.problem.code, `${gone.title || "An item"}: ${gone.problem.message}`);
    return { order, checkout: order.checkout, state: "pending" };
  }

  const { name, email, countryCode, phone } = order.customer;
  const user = order.user ? { _id: order.user } : null;
  const made = await createCartOrder({ user, items, couponCode: order.coupon?.code, gateway, contact: { name, email, countryCode, phone }, track: trackFrom(order) });
  if (!user) await KidsOrder.updateOne({ _id: made.order._id }, { $set: { guest: true } });
  await KidsOrder.updateOne({ _id: order._id }, { $set: { replacedBy: made.order.orderId } });
  return { ...made, state: made.order.status === "paid" ? "paid" : "pending" };
};

/*
  A buyer's own unfinished payments, asked about all at once, newest first (the one they just made).
  includeFailed: a tap on "check payment" also looks again at a try the gateway had called failed.
*/
const RECHECK_AFTER_MS = 5_000;
export const checkBuyerPayments = async (userId, { includeFailed = false, limit = 5 } = {}) => {
  const open = await KidsOrder.find({
    user: userId,
    status: includeFailed ? { $in: ["created", "failed"] } : "created",
    ...mailIsOurs(),
    "payment.gatewayOrderId": { $exists: true },
    replacedBy: null,
    "cancellation.at": null,
    createdAt: { $gt: new Date(Date.now() - 24 * 3600_000) },
  }).sort({ createdAt: -1 }).limit(limit);

  const due = open.filter((o) => Date.now() - (o.payment.lastCheckedAt?.getTime() || 0) >= RECHECK_AFTER_MS);
  const answers = await Promise.all(due.map((order) =>
    confirmOrder(order, { confirmedBy: "background" }).catch((error) => {
      console.error("[kids orders] payment check:", order.orderId, error.message);
      klog.error("payment_check_failed", { orderId: order.orderId, where: "buyer_orders", ...errorFields(error) });
      return { state: "error" };
    })));
  const count = (test) => answers.filter(test).length;
  return {
    found: open.length,
    paid: count((a) => a.state === "paid"),
    processing: count((a) => a.progress === "processing"),
    unreachable: count((a) => a.state === "error"),
  };
};

/*
  Background check, for buyers who paid and closed the page (and for local development, where the
  gateway's webhook cannot reach the computer). Checks less often as an order gets older.
*/
export const checkOpenOrders = async ({ limit = 15 } = {}) => {
  const now = Date.now();
  const open = await KidsOrder.find({
    status: "created",
    // A development server has no business with live payments in a shared database.
    ...mailIsOurs(),
    "payment.gatewayOrderId": { $exists: true },
    createdAt: { $gt: new Date(now - 24 * 3600_000), $lt: new Date(now - 2 * 60_000) },
  }).sort({ "payment.lastCheckedAt": 1 }).limit(limit);

  let paid = 0;
  for (const order of open) {
    const since = now - (order.payment.lastCheckedAt?.getTime() || 0);
    const wait = Math.min(60, 2 ** Math.min(order.payment.checks, 6)) * 60_000;
    if (since < wait) continue;
    try {
      if ((await confirmOrder(order, { confirmedBy: "background" })).state === "paid") paid += 1;
    } catch (error) {
      console.error("[kids orders] background check:", order.orderId, error.message);
      klog.error("payment_check_failed", { orderId: order.orderId, where: "background", ...errorFields(error) });
    }
  }
  return paid;
};
