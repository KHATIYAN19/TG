import crypto from "node:crypto";
import { z } from "zod";
import CaseFile from "../../models/caseFiles/CaseFile.js";
import CaseOrder, { itemsOf, isPhysical } from "../../models/caseFiles/CaseOrder.js";
import { BACKEND_URL, FRONTEND_URL } from "../../config/urls.js";
import { buildAttribution, publicAttribution } from "../../utils/attribution.js";
import { createPayment, parseWebhook, parseCallback, newOrderRef, PaymentError } from "../../services/payments/index.js";
import { PRODUCT, CASE_GATEWAYS, gatewaySettings } from "../../services/caseFiles/gateway.js";
import { pdfDownloadLink, imageContentType } from "../../services/caseFiles/files.js";
import sharp from "sharp";
import { MEDIA_FOLDER, getObjectStream, getObjectBuffer } from "../../services/caseFiles/storage.js";
import { clog, errorFields } from "../../services/caseFiles/logger.js";
import { quote, MAX_CART } from "../../services/caseFiles/pricing.js";
import { shopSettings, publicOffer, publicDelivery, forgetSettings } from "../../services/caseFiles/settings.js";
import { buyerDelivery } from "../../services/caseFiles/delivery.js";
import { accessToken, tokenMatches, reconcileOrder, orderLink } from "../../services/caseFiles/orders.js";

/*
  CASE FILES SHOP (public, no account needed)
    GET  /api/case-files                          published cases
    GET  /api/case-files/:slug                    one published case
    POST /api/case-files/orders                   {slugs, name, email, phone, expectedTotalPaise?} start one payment for them all
    POST /api/case-files/orders/:id/status        {token, payload?}  ask the gateway, return the order
    POST /api/case-files/orders/:id/retry         {token}  reopen the same payment after a failure
    POST /api/case-files/orders/:id/download      {token, fileId}    a short-lived link to one file
    ALL  /api/case-files/payments/return          Cashfree sends the buyer back here
    POST /api/case-files/payments/webhook/:gw     raw body (mounted in index.js)
*/

const money = (c) => ({ pricePaise: c.pricePaise, mrpPaise: c.mrpPaise });

/* Allow-lists: a file's key or link must never reach the public. */
const card = (c) => ({
  slug: c.slug, caseNumber: c.caseNumber, title: c.title, tagline: c.tagline, place: c.place, year: c.year,
  level: c.level, levelName: c.levelName, players: c.players, duration: c.duration, age: c.age, tone: c.tone, bestseller: !!c.bestseller,
  cover: c.images?.[0] ? { url: c.images[0].url, alt: c.images[0].alt } : null,
  ...money(c),
});
const detail = (c) => ({
  ...card(c),
  images: (c.images || []).map((i) => ({ url: i.url, alt: i.alt })),
  story: c.story, victim: c.victim, suspects: c.suspects, exhibit: c.exhibit, objectives: c.objectives, contents: c.contents,
  fileTitles: (c.files || []).map((f) => f.title),
  scene: c.scene || "", buyLine: c.buyLine || "", goodFor: c.goodFor || "",
  stages: c.stages || [], peek: c.peek || [], included: c.included || [], playSteps: c.playSteps || [],
});

/* The public pages read the same few documents all day, and the database is a network hop away (~130 ms).
   Keep the built answers in memory for a minute. Any admin change clears them (see dropShopCache), so edits show at once. */
const TTL_MS = 60_000; // after this a copy is refreshed in the background...
const STALE_MS = 15 * 60_000; // ...and until this old it is still served, so nobody waits on the database
const memo = new Map(); // key -> { at, value, pending }
export const dropShopCache = () => { memo.clear(); forgetSettings(); };
const rebuild = (key, build) => {
  const pending = build()
    .then((value) => {
      if (value) memo.set(key, { at: Date.now(), value });
      else memo.delete(key); // nothing to remember (e.g. no such case)
      return value;
    })
    .catch((error) => {
      const old = memo.get(key);
      if (old?.value) memo.set(key, { at: old.at, value: old.value }); // keep serving the old copy
      else memo.delete(key);
      throw error;
    });
  const old = memo.get(key);
  memo.set(key, { at: old?.at || 0, value: old?.value, pending });
  return pending;
};
const remembered = (key, build) => {
  const hit = memo.get(key);
  const age = hit ? Date.now() - hit.at : Infinity;
  if (hit?.value && age < STALE_MS) {
    if (age >= TTL_MS && !hit.pending) rebuild(key, build).catch(() => {});
    return Promise.resolve(hit.value);
  }
  return hit?.pending || rebuild(key, build);
};

/* Don't advertise "choose 3" while there aren't 3 cases to choose from. */
const offerFor = (offer, casesOnSale) => publicOffer({ ...offer, enabled: offer.enabled && casesOnSale >= offer.size });

export const listCases = async (req, res) => {
  const body = await remembered("list", async () => {
    const [cases, { offer, delivery }, { gateway }] = await Promise.all([
      // Only what a card shows, to keep the list small on phone networks.
      CaseFile.find({ status: "published" }).sort({ sortOrder: 1, createdAt: 1 }).limit(100)
        .select({ slug: 1, caseNumber: 1, title: 1, tagline: 1, place: 1, year: 1, level: 1, levelName: 1, players: 1, duration: 1, age: 1, tone: 1, pricePaise: 1, mrpPaise: 1, bestseller: 1, images: { $slice: 1 } })
        .lean(),
      shopSettings(),
      gatewaySettings(),
    ]);
    // only the gateway's name, so checkout can say who handles the payment
    return { success: true, data: cases.map(card), offer: offerFor(offer, cases.length), payment: { gateway }, delivery: publicDelivery(delivery) };
  });
  res.set("Cache-Control", "public, max-age=60, stale-while-revalidate=300");
  return res.json(body);
};

export const getCase = async (req, res) => {
  const slug = String(req.params.slug).toLowerCase().slice(0, 80);
  const body = await remembered(`case:${slug}`, async () => {
    const found = await CaseFile.findOne({ slug, status: "published" }).lean();
    if (!found) return null;
    const [{ offer, delivery }, onSale] = await Promise.all([shopSettings(), CaseFile.countDocuments({ status: "published" })]);
    return { success: true, data: detail(found), offer: offerFor(offer, onSale), delivery: publicDelivery(delivery) };
  });
  if (!body) return res.status(404).json({ success: false, message: "Case not found." });
  res.set("Cache-Control", "public, max-age=60, stale-while-revalidate=300");
  return res.json(body);
};

const orderInput = z.object({
  slugs: z.array(z.string().trim().toLowerCase().min(1).max(80)).min(1, "Choose at least one case").max(MAX_CART, `Choose up to ${MAX_CART} cases at a time`),
  name: z.string().trim().min(2, "Enter your name").max(80),
  email: z.string().trim().toLowerCase().email("Enter a valid email address").max(120),
  phone: z.string().trim().regex(/^[6-9]\d{9}$/, "Enter a valid 10-digit mobile number"),
  expectedTotalPaise: z.number().int().optional(), // what the buyer saw
  attribution: z.any().optional(),
});

export const createOrder = async (req, res) => {
  const parsed = orderInput.safeParse(req.body || {});
  if (!parsed.success) return res.status(400).json({ success: false, message: parsed.error.issues[0]?.message || "Check your details." });
  const input = parsed.data;

  const slugs = [...new Set(input.slugs)]; // one copy of each: it is the same download
  const found = await CaseFile.find({ slug: { $in: slugs }, status: "published" }).lean();
  const bySlug = new Map(found.filter((c) => c.files.length && c.pricePaise >= 100).map((c) => [c.slug, c]));
  const missing = slugs.filter((s) => !bySlug.has(s));
  if (missing.length) {
    return res.status(409).json({ success: false, code: "CASE_UNAVAILABLE", missing, message: "A case in your order isn't available any more. We've removed it: please check your total." });
  }

  let order = null;
  try {
    const [{ gateway }, { offer, delivery }] = await Promise.all([gatewaySettings(), shopSettings()]);
    if (!CASE_GATEWAYS.includes(gateway)) throw new PaymentError(503, "Payments are not available right now.", "GATEWAY_NOT_CONFIGURED");

    const chosen = slugs.map((s) => bySlug.get(s));
    const price = quote(chosen.map((c) => c.pricePaise), offer, delivery); // prices, offer and the delivery charge always come from the database
    // Never charge a total the buyer didn't see.
    if (input.expectedTotalPaise !== undefined && input.expectedTotalPaise !== price.totalPaise) {
      return res.status(409).json({ success: false, code: "PRICE_CHANGED", message: "The price or offer has just changed. Please check your new total." });
    }

    order = await CaseOrder.create({
      orderId: newOrderRef("CASE"),
      items: chosen.map((c) => ({ caseId: c._id, title: c.title, slug: c.slug, caseNumber: c.caseNumber, pricePaise: c.pricePaise })),
      subtotalPaise: price.subtotalPaise,
      discountPaise: price.discountPaise,
      buyer: { name: input.name, email: input.email, phone: input.phone },
      amountPaise: price.totalPaise,
      // a home-delivery order waits for the buyer's address after the payment (services/caseFiles/delivery.js)
      ...(delivery.mode === "physical" ? { delivery: { type: "physical", stage: "awaiting_address", shippingPaise: price.shippingPaise, includePdf: delivery.includePdf } } : {}),
      gateway,
      accessNonce: crypto.randomBytes(16).toString("hex"),
      attribution: buildAttribution(input.attribution, {}),
      ipAddress: String(req.ip || "").slice(0, 64),
      userAgent: String(req.get?.("user-agent") || "").slice(0, 400),
    });
    const token = accessToken(order);

    const payment = await createPayment({
      product: PRODUCT,
      gateway,
      orderRef: order.orderId,
      amountPaise: order.amountPaise,
      currency: order.currency,
      customer: { id: order.orderId, name: input.name, email: input.email, phone: input.phone, rawPhone: input.phone },
      returnUrl: `${BACKEND_URL}/api/case-files/payments/return?order=${encodeURIComponent(order.orderId)}&token=${token}`,
      webhookUrl: `${BACKEND_URL}/api/case-files/payments/webhook/${gateway}`,
      description: (chosen.length > 1 ? `${chosen.length} cases` : `Case: ${chosen[0].title}`).slice(0, 100),
      notes: { cases: String(chosen.length) },
    });

    order.gatewayOrderId = payment.gatewayOrderId;
    order.mode = payment.mode;
    order.checkout = payment.checkout;
    await order.save();

    clog.info("order_created", { orderId: order.orderId, gateway, mode: payment.mode, amountPaise: order.amountPaise, cases: chosen.length, email: input.email });
    return res.status(201).json({ success: true, data: { orderId: order.orderId, token, gateway, checkout: payment.checkout } });
  } catch (error) {
    console.error("[case-files] create failed:", error?.detail || error?.message || error);
    clog.error("order_create_failed", { orderId: order?.orderId, ...errorFields(error), code: error?.code });
    if (order) await CaseOrder.updateOne({ _id: order._id, status: "PENDING" }, { $set: { status: "FAILED", failureReason: "CREATE_FAILED" } }).catch(() => {});
    const known = error instanceof PaymentError;
    return res.status(known ? error.status : 502).json({ success: false, code: known ? error.code : undefined, message: known ? error.message : "We couldn't start the payment. Please try again." });
  }
};

/* Order id + the private token. A wrong token and a missing order look the same. */
const findOwnOrder = async (req) => {
  const order = await CaseOrder.findOne({ orderId: String(req.params.orderId || "") });
  return order && tokenMatches(order, req.body?.token) ? order : null;
};
const NOT_FOUND = { success: false, message: "We couldn't find that order. Check that you opened the full link." };

const maskEmail = (email = "") => email.replace(/^(.{2})[^@]*(?=@)/, "$1•••");

/* The order's cases as they are now: archived ones stay downloadable for their buyers. */
const casesOf = async (order) => {
  const found = await CaseFile.find({ _id: { $in: itemsOf(order).map((i) => i.caseId) } }).lean();
  const byId = new Map(found.map((c) => [String(c._id), c]));
  return itemsOf(order).map((item) => ({ item, current: byId.get(String(item.caseId)) }));
};

/*
  A retry reopens the SAME gateway order. The gateway lets an order be paid once, so retrying can't charge twice
  (a second order could). Only for recent orders: after a day the background job stops watching them, and prices may
  have moved on.
*/
const RETRY_WINDOW_MS = 23 * 60 * 60 * 1000;
const NEVER_RETRY = new Set(["CREATE_FAILED", "AMOUNT_MISMATCH", "CURRENCY_MISMATCH"]);
const retryable = (order, cases) =>
  order.status !== "PAID" &&
  Boolean(order.checkout && order.gatewayOrderId) &&
  !NEVER_RETRY.has(order.failureReason) &&
  Date.now() - order.createdAt.getTime() < RETRY_WINDOW_MS &&
  cases.every(({ current }) => current?.status === "published");

const orderView = async (order, progress) => {
  const physical = isPhysical(order);
  // a home-delivery order keeps its PDFs only when the admin left "also include the PDF" on
  const unlocked = order.status === "PAID" && !order.blocked && (!physical || order.delivery.includePdf !== false);
  const cases = await casesOf(order);
  return {
    canRetry: retryable(order, cases) && progress !== "processing",
    orderId: order.orderId,
    status: order.status,
    progress: order.status === "PENDING" ? progress || "none" : undefined,
    blocked: order.blocked,
    amountPaise: order.amountPaise,
    currency: order.currency || "INR",
    // lets the order page report the sale to the Meta pixel (same event id as the server's Conversions API send)
    track: order.status === "PAID" && !order.blocked && order.gateway !== "manual" && order.mode !== "test" ? { ...publicAttribution(order.attribution), consent: order.attribution?.adConsent !== false } : null,
    subtotalPaise: order.subtotalPaise || order.amountPaise,
    discountPaise: order.discountPaise || 0,
    shippingPaise: physical ? order.delivery.shippingPaise || 0 : 0,
    physical,
    delivery: order.status === "PAID" && !order.blocked ? buyerDelivery(order, "full") : null,
    email: maskEmail(order.buyer.email),
    cases: cases.map(({ item, current }) => ({
      title: item.title,
      cover: current?.images?.[0]?.url || "",
      tone: current?.tone || "",
      slug: current?.status === "published" ? current.slug : null,
      pricePaise: item.pricePaise,
      id: item.slug || null,
      files: unlocked ? (current?.files || []).map((f) => ({ id: String(f._id), kind: f.kind, title: f.title, size: f.size, external: f.source === "link" })) : [],
    })),
  };
};

export const orderStatus = async (req, res) => {
  let order = await findOwnOrder(req);
  if (!order) return res.status(404).json(NOT_FOUND);
  let progress;
  try {
    const payload = req.body?.payload;
    ({ order, progress } = await reconcileOrder(order, { proof: payload && typeof payload === "object" ? payload : undefined }));
  } catch (error) {
    // The gateway can't be reached: report what we know. The order stays open and is checked again.
    console.error("[case-files] status check failed:", error?.detail || error?.message || error);
    progress = "processing";
  }
  res.set("Cache-Control", "no-store");
  return res.json({ success: true, data: await orderView(order, progress) });
};

export const retryPayment = async (req, res) => {
  let order = await findOwnOrder(req);
  if (!order) return res.status(404).json(NOT_FOUND);
  res.set("Cache-Control", "no-store");

  // Never reopen a payment without first asking the gateway whether it already went through.
  let progress;
  try {
    ({ order, progress } = await reconcileOrder(order));
  } catch (error) {
    console.error("[case-files] retry check failed:", error?.detail || error?.message || error);
    return res.status(503).json({ success: false, code: "CHECK_FAILED", message: "We couldn't check your last payment just now. Please wait a minute and try again." });
  }
  if (order.status === "PAID") return res.json({ success: true, data: { status: "PAID" } });
  if (progress === "processing") {
    return res.status(409).json({ success: false, code: "PAYMENT_PROCESSING", message: "Your bank is still confirming the last payment. Please don't pay again yet." });
  }
  if (!retryable(order, await casesOf(order))) {
    return res.status(409).json({ success: false, code: "RETRY_UNAVAILABLE", message: "This payment can't be reopened. Please start a new checkout." });
  }
  return res.json({ success: true, data: { status: "RETRY", gateway: order.gateway, checkout: order.checkout } });
};

export const downloadFile = async (req, res) => {
  const order = await findOwnOrder(req);
  if (!order) return res.status(404).json(NOT_FOUND);
  if (order.status !== "PAID") return res.status(402).json({ success: false, message: "This order hasn't been paid yet." });
  if (order.blocked) return res.status(403).json({ success: false, message: "Downloads for this order are turned off. Please contact support." });
  if (isPhysical(order) && order.delivery.includePdf === false) return res.status(403).json({ success: false, message: "This order is delivered to your address. There is no PDF download." });

  const wanted = String(req.body?.fileId || "");
  // Looked up only inside the cases this order paid for.
  const file = (await casesOf(order)).flatMap(({ current }) => current?.files || []).find((f) => String(f._id) === wanted);
  if (!file) return res.status(404).json({ success: false, message: "That file has changed. Refresh the page and try again." });

  try {
    const url = file.source === "link" ? file.url : await pdfDownloadLink(file);
    await CaseOrder.updateOne({ _id: order._id }, { $inc: { downloadCount: 1 }, $set: { lastDownloadAt: new Date() } });
    clog.info("download_link_created", { orderId: order.orderId, kind: file.kind, source: file.source, key: file.key || undefined });
    res.set("Cache-Control", "no-store");
    return res.json({ success: true, data: { url, external: file.source === "link" } });
  } catch (error) {
    console.error("[case-files] download link failed:", error.message);
    clog.error("download_failed", { orderId: order.orderId, kind: file.kind, key: file.key || undefined, ...errorFields(error) });
    return res.status(502).json({ success: false, message: "We couldn't prepare the download. Please try again." });
  }
};

/* The query is only a hint: the gateway is asked directly. */
export const paymentReturn = async (req, res) => {
  const body = req.body && typeof req.body === "object" ? req.body : {};
  try {
    const order = await CaseOrder.findOne({ orderId: String(req.query.order || "") });
    if (!order || !tokenMatches(order, req.query.token)) return res.redirect(303, `${FRONTEND_URL}/cases`);
    const claimed = parseCallback({ product: PRODUCT, gateway: order.gateway, mode: order.mode, body: { ...req.query, ...body } })?.gatewayOrderId;
    if (!claimed || claimed === order.gatewayOrderId) {
      await reconcileOrder(order).catch((e) => console.error("[case-files] return check failed:", e.message));
    }
    return res.redirect(303, orderLink(order)); // the order page shows success, pending or failure
  } catch (error) {
    console.error("[case-files] return failed:", error.message);
    return res.redirect(303, `${FRONTEND_URL}/cases`);
  }
};

export const paymentWebhook = async (req, res) => {
  const gateway = String(req.params.gateway || "").toLowerCase();
  if (!CASE_GATEWAYS.includes(gateway) || !Buffer.isBuffer(req.body)) return res.status(404).json({ success: false });
  try {
    const parsed = parseWebhook({ product: PRODUCT, gateway, rawBody: req.body.toString("utf8"), headers: req.headers });
    clog.info("webhook_received", { gateway, valid: Boolean(parsed.valid), ignored: Boolean(parsed.ignore) });
    if (parsed.reason === "WEBHOOK_SECRET_MISSING") { clog.error("webhook_secret_missing", { gateway }); return res.status(503).json({ success: false, message: "Webhook configuration unavailable" }); }
    if (!parsed.valid) { clog.warn("webhook_bad_signature", { gateway }); return res.status(400).json({ success: false, message: "Invalid signature" }); }
    if (parsed.ignore) return res.json({ success: true });
    const order = await CaseOrder.findOne({ gateway, gatewayOrderId: parsed.gatewayOrderId });
    if (order) await reconcileOrder(order); // re-checked with the gateway, not taken from the webhook body
    return res.json({ success: true });
  } catch (error) {
    console.error("[case-files] webhook failed:", error?.detail || error?.message || error);
    clog.error("webhook_failed", { gateway, ...errorFields(error) });
    return res.status(500).json({ success: false }); // the gateway will retry
  }
};

/*
  A picture of a case stored in one of our buckets (AWS or Google). Public and cached for a year: the file name is random and
  never reused. The bucket stays private; this server reads it from wherever the picture is stored now.
*/
/*
  Resized copies. The originals are ~500 KB and come through a bucket hop, so a page with several pictures felt frozen.
  `?w=` snaps to one of a few widths, is made once with sharp, and is then kept in memory (bounded) and cached by the browser for a year.
*/
const WIDTHS = [160, 320, 480, 640, 960, 1280, 1600];
const RESIZE_CACHE_BYTES = 96 * 1024 * 1024;
const resized = new Map(); // key -> Buffer (Map order = least recently used first)
const resizing = new Map(); // key -> Promise<Buffer>
let resizedBytes = 0;
const remember = (key, buf) => {
  resized.set(key, buf);
  resizedBytes += buf.length;
  for (const [k, v] of resized) {
    if (resizedBytes <= RESIZE_CACHE_BYTES) break;
    resized.delete(k);
    resizedBytes -= v.length;
  }
};
const widthFor = (raw) => {
  const w = Number(raw);
  if (!Number.isFinite(w) || w <= 0) return 0;
  return WIDTHS.find((x) => x >= w) || WIDTHS[WIDTHS.length - 1];
};
const resizedPicture = (name, width, webp) => {
  const key = `${name}:${width}:${webp ? "w" : "j"}`;
  const hit = resized.get(key);
  if (hit) {
    resized.delete(key);
    resized.set(key, hit);
    return Promise.resolve(hit);
  }
  if (resizing.has(key)) return resizing.get(key);
  const job = (async () => {
    const source = await getObjectBuffer(`${MEDIA_FOLDER()}${name}`, 30 * 1024 * 1024);
    const img = sharp(source, { failOn: "none" }).rotate().resize({ width, withoutEnlargement: true });
    const out = await (webp ? img.webp({ quality: 78 }) : img.flatten({ background: "#ffffff" }).jpeg({ quality: 80, mozjpeg: true })).toBuffer();
    remember(key, out);
    return out;
  })().finally(() => resizing.delete(key));
  resizing.set(key, job);
  return job;
};

export const mediaFile = async (req, res) => {
  const name = String(req.params.name || "");
  const type = imageContentType(name);
  if (!/^[a-f0-9-]{36}\.(jpg|png|webp)$/.test(name) || !type) return res.status(404).end();
  const headers = { "Cache-Control": "public, max-age=31536000, immutable", "Cross-Origin-Resource-Policy": "cross-origin", "X-Content-Type-Options": "nosniff" };
  try {
    const width = widthFor(req.query.w);
    if (width) {
      const webp = /image\/webp/.test(req.get("accept") || "");
      const body = await resizedPicture(name, width, webp);
      res.set({ ...headers, Vary: "Accept", "Content-Type": webp ? "image/webp" : "image/jpeg" });
      return res.send(body);
    }
    const body = await getObjectStream(`${MEDIA_FOLDER()}${name}`);
    res.set({ ...headers, "Content-Type": type });
    body.on("error", () => res.destroy());
    return body.pipe(res);
  } catch (error) {
    if (error?.status === 404 || error?.name === "NoSuchKey" || error?.$metadata?.httpStatusCode === 404) return res.status(404).end();
    clog.error("media_failed", { name, ...errorFields(error) });
    return res.status(502).end();
  }
};
