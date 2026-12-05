import crypto from "node:crypto";
import mongoose from "mongoose";
import { z } from "zod";
import CaseFile, { FILE_KINDS } from "../../models/caseFiles/CaseFile.js";
import CaseOrder, { itemsOf, containingCase } from "../../models/caseFiles/CaseOrder.js";
import CaseFileSettings from "../../models/caseFiles/CaseFileSettings.js";
import { BACKEND_URL } from "../../config/urls.js";
import { StorageError } from "../../services/storage/s3.js";
import { CASE_GATEWAYS, gatewaySettings } from "../../services/caseFiles/gateway.js";
import { createPdfUploadTarget, uploadedPdfSize, uploadCaseImage, pdfDownloadLink } from "../../services/caseFiles/files.js";
import { reconcileOrder, deliverOrderEmail, orderLink, orderEmailLink } from "../../services/caseFiles/orders.js";
import { buildCaseOrderMail, CASES_FROM, CASES_REPLY_TO } from "../../services/caseFiles/orderMail.js";
import { deliverCaseMail, effectiveMail, mailServiceOptions, openMailLog, MAIL_NAMES } from "../../services/caseFiles/mailService.js";
import { getMailProviderStatus } from "../../utils/MailSender.js";
import { clog, errorFields } from "../../services/caseFiles/logger.js";
import { newOrderRef } from "../../services/payments/index.js";
import { getPublicSiteUrl } from "../../config/urls.js";
import { SAMPLE_CASES } from "../../services/caseFiles/samples.js";
import { shopSettings } from "../../services/caseFiles/settings.js";

const fail = (res, status, message) => res.status(status).json({ success: false, message });

/* ---------- validation ---------- */
const str = (max) => z.string().trim().max(max).default("");
const httpsUrl = z.string().trim().max(2000).url("Enter a full link").refine((u) => u.startsWith("https://"), "Links must start with https://");
const paise = z.number().int().min(0).max(10_000_000);

const fileInput = z
  .object({
    _id: z.string().optional(),
    kind: z.enum(["case", "solution"]),
    source: z.enum(["upload", "link"]),
    key: str(1024),
    url: str(2000),
    fileName: str(200),
  })
  .superRefine((f, ctx) => {
    if (f.source === "upload" && !f.key) ctx.addIssue({ code: "custom", message: `Upload the ${FILE_KINDS[f.kind]} PDF` });
    if (f.source === "link" && !httpsUrl.safeParse(f.url).success) ctx.addIssue({ code: "custom", message: `The ${FILE_KINDS[f.kind]} link must start with https://` });
  });

const caseInput = z.object({
  title: z.string().trim().min(3, "Enter a title").max(120),
  slug: str(80),
  caseNumber: str(20), tagline: str(200), place: str(80), year: str(20),
  level: z.number().int().min(1).max(5).default(3),
  levelName: str(30), players: str(30), duration: str(30), age: str(10),
  tone: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#1f4e5f"),
  story: z.array(z.string().trim().max(3000)).max(12).default([]),
  victim: z.object({ name: str(120), detail: str(300) }).default({ name: "", detail: "" }),
  suspects: z.array(z.object({ name: str(120), role: str(80), note: str(300) })).max(20).default([]),
  exhibit: z.object({ label: str(40), title: str(160), lines: z.array(z.string().max(300)).max(40).default([]) }).default({ label: "", title: "", lines: [] }),
  objectives: z.array(z.string().trim().max(200)).max(10).default([]),
  contents: z.array(z.object({ title: str(120), text: str(400) })).max(15).default([]),
  scene: str(700),
  buyLine: str(160),
  stages: z.array(z.object({ title: str(120), text: str(300) })).max(6, "Up to 6 stages").default([]),
  peek: z.array(z.string().trim().max(120)).max(16, "Up to 16 items in the peek inside").default([]),
  included: z.array(z.string().trim().max(200)).max(12).default([]),
  playSteps: z.array(z.string().trim().max(200)).max(10).default([]),
  goodFor: str(300),
  images: z.array(z.object({ url: httpsUrl, alt: str(200) })).max(8, "Up to 8 pictures").default([]),
  files: z.array(fileInput).max(2).refine((list) => new Set(list.map((f) => f.kind)).size === list.length, "Add one case file and one hints and solution file").default([]),
  pricePaise: paise.default(0),
  mrpPaise: paise.default(0),
  status: z.enum(["draft", "published", "archived"]).default("draft"),
  sortOrder: z.number().int().min(-1000).max(1000).default(0),
  bestseller: z.boolean().optional(), // left out by older forms: then it stays as it was
});

const slugify = (value) => String(value).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80).replace(/-+$/, "");
const RESERVED = new Set(["order", "orders", "payments", "checkout", "media", "reviews", "track", "pincode", "delivery", "delivery-time", "videos"]); // these are routes

const hasBothFiles = (c) => c.files.length === Object.keys(FILE_KINDS).length; // kinds are unique

const publishProblem = (c) => {
  if (c.pricePaise < 100) return "Set a price of at least ₹1 before publishing.";
  if (c.mrpPaise && c.mrpPaise < c.pricePaise) return "The regular price can't be lower than the selling price.";
  if (!hasBothFiles(c)) return "Add both PDFs, the case file and the hints and solution, before publishing.";
  if (!c.story.some(Boolean)) return "Write the case brief before publishing.";
  return "";
};

const readCase = async (body, existing) => {
  const parsed = caseInput.safeParse(body || {});
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { error: issue.code === "custom" || !issue.path.length ? issue.message : `${issue.path.join(" › ")}: ${issue.message}` };
  }
  const data = parsed.data;
  data.slug = slugify(data.slug || data.title);
  if (!data.slug || RESERVED.has(data.slug)) return { error: "Choose a different page address (slug)." };
  data.story = data.story.filter(Boolean);
  data.objectives = data.objectives.filter(Boolean);
  data.suspects = data.suspects.filter((s) => s.name);
  data.contents = data.contents.filter((c) => c.title);
  data.stages = data.stages.filter((s) => s.title);
  data.peek = data.peek.filter(Boolean);
  data.included = data.included.filter(Boolean);
  data.playSteps = data.playSteps.filter(Boolean);

  const files = [];
  for (const { _id, ...f } of data.files) {
    const known = _id ? existing?.files?.id(_id) : null;
    const base = { ...(known ? { _id: known._id } : {}), kind: f.kind, title: FILE_KINDS[f.kind], source: f.source };
    if (f.source === "link") files.push({ ...base, url: f.url, key: "", fileName: "", size: 0 });
    else {
      const size = known && known.key === f.key ? known.size : await uploadedPdfSize(f.key); // proves the upload really arrived
      files.push({ ...base, key: f.key, url: "", fileName: f.fileName, size });
    }
  }
  data.files = files.sort((a, b) => (a.kind === "case" ? -1 : 1) - (b.kind === "case" ? -1 : 1)); // the case always comes first

  if (data.status === "published") {
    const problem = publishProblem(data);
    if (problem) return { error: problem };
  }
  return { data };
};

const saveError = (res, error) => {
  if (error?.code === 11000) return fail(res, 409, "Another case already uses that page address (slug).");
  if (error instanceof StorageError) return fail(res, error.status, error.message);
  throw error;
};

/* ---------- cases ---------- */
export const adminListCases = async (req, res) => {
  const cases = await CaseFile.find().sort({ sortOrder: 1, createdAt: 1 }).lean();
  return res.json({ success: true, data: cases });
};

/* A short-lived link so an admin can open either PDF of a case. */
export const caseFileLink = async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return fail(res, 404, "Case not found.");
  const item = await CaseFile.findById(req.params.id).lean();
  const file = item?.files?.find((f) => String(f._id) === String(req.params.fileId));
  if (!file) return fail(res, 404, "That file was not found.");
  try {
    const url = file.source === "link" ? file.url : await pdfDownloadLink({ ...file, title: item.title });
    res.set("Cache-Control", "no-store");
    return res.json({ success: true, data: { url } });
  } catch (error) {
    clog.error("admin_download_failed", { caseId: String(item._id), kind: file.kind, key: file.key || undefined, ...errorFields(error) });
    return fail(res, 502, "Couldn't prepare the download. Check the storage settings.");
  }
};

export const createCase = async (req, res) => {
  try {
    const { data, error } = await readCase(req.body);
    if (error) return fail(res, 400, error);
    return res.status(201).json({ success: true, data: await CaseFile.create(data) });
  } catch (error) {
    return saveError(res, error);
  }
};

export const updateCase = async (req, res) => {
  try {
    const item = mongoose.isValidObjectId(req.params.id) ? await CaseFile.findById(req.params.id) : null;
    if (!item) return fail(res, 404, "Case not found.");
    const { data, error } = await readCase(req.body, item);
    if (error) return fail(res, 400, error);
    // Buyers download whatever the case holds now, so a sold case can never be left with nothing to download.
    if (!hasBothFiles(data) && (await CaseOrder.exists({ ...containingCase(item._id), status: "PAID" }))) {
      return fail(res, 400, "People have bought this case, so it needs both files.");
    }
    item.set(data);
    await item.save();
    return res.json({ success: true, data: item });
  } catch (error) {
    return saveError(res, error);
  }
};

export const deleteCase = async (req, res) => {
  const item = mongoose.isValidObjectId(req.params.id) ? await CaseFile.findById(req.params.id) : null;
  if (!item) return fail(res, 404, "Case not found.");
  if (await CaseOrder.exists(containingCase(item._id))) return fail(res, 409, "This case has orders, so it can't be deleted. Set it to Archived instead.");
  await item.deleteOne();
  return res.json({ success: true });
};

/* Example cases as DRAFTS (no files, so they can't be published by accident). */
export const addSamples = async (req, res) => {
  const have = new Set((await CaseFile.find({ slug: { $in: SAMPLE_CASES.map((c) => c.slug) } }).select("slug").lean()).map((c) => c.slug));
  const missing = SAMPLE_CASES.filter((c) => !have.has(c.slug));
  if (missing.length) {
    const { defaultPricePaise } = await shopSettings();
    await CaseFile.insertMany(missing.map((c) => ({ ...c, pricePaise: defaultPricePaise, mrpPaise: 0 })));
  }
  return res.json({ success: true, data: { added: missing.length } });
};

/* ---------- uploads ---------- */
export const presignPdf = async (req, res) => {
  try {
    const target = await createPdfUploadTarget({ filename: req.body?.filename, size: Number(req.body?.size), contentType: String(req.body?.contentType || "") });
    return res.status(201).json({ success: true, data: target });
  } catch (error) {
    if (error instanceof StorageError && error.code === "STORAGE_NOT_CONFIGURED") return fail(res, 503, `${error.message} Use a link instead, or choose another storage in the Storage tab.`);
    return saveError(res, error);
  }
};

export const uploadImage = async (req, res) => {
  try {
    if (!req.file) return fail(res, 400, "Choose a picture to upload.");
    return res.status(201).json({ success: true, data: { url: await uploadCaseImage(req.file.buffer) } });
  } catch (error) {
    if (error instanceof StorageError) return fail(res, error.status, error.message);
    console.error("[case-files] image upload failed:", error.message);
    clog.error("image_upload_failed", errorFields(error));
    return fail(res, 502, "The picture couldn't be uploaded. Please try again.");
  }
};

/* ---------- payment gateway ---------- */
const settingsView = async () => ({
  ...(await gatewaySettings()),
  ...(await shopSettings()),
  webhookUrls: Object.fromEntries(CASE_GATEWAYS.map((g) => [g, `${BACKEND_URL}/api/case-files/payments/webhook/${g}`])),
});

export const getSettings = async (req, res) => res.json({ success: true, data: await settingsView() });

export const saveSettings = async (req, res) => {
  const gateway = String(req.body?.gateway ?? "none"); // "" = go back to the PAYMENT_GATEWAY variable
  if (gateway && !CASE_GATEWAYS.includes(gateway)) return fail(res, 400, "Choose Razorpay or Cashfree.");
  const { options } = await gatewaySettings();
  if (gateway && !options.find((o) => o.id === gateway)?.configured) return fail(res, 400, `Add the ${gateway.toUpperCase()} keys to the server before choosing it.`);
  await CaseFileSettings.updateOne({ key: "main" }, { $set: { gateway } }, { upsert: true });
  return res.json({ success: true, data: await settingsView() });
};

/* ---------- price and offer ---------- */
const offerInput = z.object({
  enabled: z.boolean(),
  size: z.number().int().min(2, "The offer needs at least 2 cases").max(10, "The offer can need at most 10 cases"),
  type: z.enum(["free", "amount"]),
  amountPaise: paise,
  repeat: z.boolean(),
});

export const saveOffer = async (req, res) => {
  const parsed = offerInput.safeParse(req.body || {});
  if (!parsed.success) return fail(res, 400, parsed.error.issues[0]?.message || "Check the offer.");
  if (parsed.data.type === "amount" && parsed.data.amountPaise < 100) return fail(res, 400, "Enter how many rupees come off.");
  await CaseFileSettings.updateOne({ key: "main" }, { $set: { offer: parsed.data } }, { upsert: true });
  return res.json({ success: true, data: await settingsView() });
};

export const savePrice = async (req, res) => {
  const price = paise.min(100, "Enter a price of at least ₹1").safeParse(req.body?.defaultPricePaise);
  if (!price.success) return fail(res, 400, price.error.issues[0]?.message || "Enter a price.");
  await CaseFileSettings.updateOne({ key: "main" }, { $set: { defaultPricePaise: price.data } }, { upsert: true });
  let updated = 0;
  if (req.body?.applyToAll === true) {
    // The struck-through price goes too: left in place it could advertise a discount that was never real.
    updated = (await CaseFile.updateMany({}, { $set: { pricePaise: price.data, mrpPaise: 0 } })).modifiedCount;
  }
  return res.json({ success: true, data: { ...(await settingsView()), updated } });
};

/* ---------- orders ---------- */
const DAY = 24 * 60 * 60 * 1000;
const IST = "Asia/Kolkata";
const IST_OFFSET = 5.5 * 60 * 60 * 1000; // India has no daylight saving
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const adminOrder = (o) => {
  const { accessNonce, attribution, checkout, ipAddress, userAgent, ...rest } = o.toObject ? o.toObject() : o;
  // Only the ad source is shown: click ids and browser cookies stay on the server.
  const a = attribution || {};
  const source = {
    platform: a.platform || "organic", aff: a.aff || "", utmSource: a.utmSource || "", utmMedium: a.utmMedium || "", utmCampaign: a.utmCampaign || "", utmContent: a.utmContent || "",
    campaignId: a.campaignId || "", adsetId: a.adsetId || "", adId: a.adId || "", landingPath: a.landingPath || "", touchedAt: a.touchedAt || "", adConsent: a.adConsent !== false,
  };
  return { ...rest, source, items: itemsOf(rest) };
};

/* The search box and filters of the orders page; the spreadsheet download uses the same ones. */
const ordersFilter = (query = {}) => {
  const filter = {};
  const status = String(query.status || "");
  if (["PENDING", "PAID", "FAILED"].includes(status)) filter.status = status;
  const kind = String(query.kind || "");
  if (kind === "live" || kind === "test") filter.mode = kind;
  if (kind === "gift") filter.gateway = "manual";
  const mail = String(query.mail || "");
  if (mail === "unsent") Object.assign(filter, { status: "PAID", emailSentAt: null });
  if (mail === "failed") Object.assign(filter, { status: "PAID", emailSentAt: null, emailError: { $ne: "" } });
  if (mail === "sent") filter.emailSentAt = { $ne: null };
  if (query.blocked === "1") filter.blocked = true;
  const source = String(query.source || "");
  if (source === "meta" || source === "google") filter["attribution.platform"] = source;
  if (source === "organic") filter["attribution.platform"] = { $nin: ["meta", "google"] };
  const from = new Date(String(query.from || ""));
  const to = new Date(String(query.to || ""));
  if (!Number.isNaN(from.getTime()) || !Number.isNaN(to.getTime())) {
    filter.createdAt = {};
    if (!Number.isNaN(from.getTime())) filter.createdAt.$gte = from;
    if (!Number.isNaN(to.getTime())) filter.createdAt.$lt = new Date(to.getTime() + DAY);
  }
  const q = String(query.q || "").trim().slice(0, 80);
  if (q) {
    const match = new RegExp(escapeRegex(q), "i");
    filter.$or = [{ orderId: match }, { "buyer.email": match }, { "buyer.phone": match }, { "buyer.name": match }, { "items.title": match }, { "caseSnapshot.title": match }, { paymentId: match }];
  }
  return filter;
};

export const listOrders = async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = 25;
  const filter = ordersFilter(req.query);
  const [rows, total, totals] = await Promise.all([
    CaseOrder.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    CaseOrder.countDocuments(filter),
    // Real money only: live payments, without orders an admin has turned off.
    CaseOrder.aggregate([{ $match: { status: "PAID", mode: "live", blocked: false } }, { $group: { _id: null, sales: { $sum: 1 }, revenuePaise: { $sum: "$amountPaise" } } }]),
  ]);
  return res.json({
    success: true,
    data: { orders: rows.map(adminOrder), total, page, pages: Math.max(1, Math.ceil(total / limit)), sales: totals[0]?.sales || 0, revenuePaise: totals[0]?.revenuePaise || 0 },
  });
};

const findOrder = (req) => CaseOrder.findOne({ orderId: String(req.params.orderId || "") });

export const recheckOrder = async (req, res) => {
  const order = await findOrder(req);
  if (!order) return fail(res, 404, "Order not found.");
  try {
    const out = await reconcileOrder(order);
    return res.json({ success: true, data: adminOrder(out.order) });
  } catch (error) {
    console.error("[case-files] admin recheck failed:", error?.detail || error.message);
    return fail(res, 502, "The payment provider couldn't be checked right now. (An order made with other keys can't be checked from this server.)");
  }
};

const sendInput = z.object({
  caseIds: z.array(z.string().regex(/^[a-f\d]{24}$/i)).max(20).default([]),
  attachFiles: z.boolean().default(false),
  note: z.string().trim().max(600).default(""),
  to: z.string().trim().toLowerCase().email("Enter a valid email address").max(200).optional().or(z.literal("")),
});

const readSend = (req, order) => {
  const parsed = sendInput.safeParse(req.body || {});
  if (!parsed.success) return { error: parsed.error.issues[0]?.message || "Check the email details." };
  const have = new Set(itemsOf(order).map((i) => String(i.caseId)));
  if (parsed.data.caseIds.some((id) => !have.has(id))) return { error: "One of those cases isn't part of this order." };
  return { data: { ...parsed.data, to: parsed.data.to || undefined } };
};

const adminName = (req) => String(req.user?.email || req.user?.name || req.user?._id || "admin").slice(0, 80);

/* The mail an admin is about to send, drawn exactly as the buyer would see it (nothing is sent and nothing is attached). */
export const previewEmail = async (req, res) => {
  const order = await findOrder(req);
  if (!order) return fail(res, 404, "Order not found.");
  const { data, error } = readSend(req, order);
  if (error) return fail(res, 400, error);
  const mail = await buildCaseOrderMail({ order, link: orderEmailLink(order), caseIds: data.caseIds, note: data.note, resend: true });
  return res.json({ success: true, data: { subject: mail.subject, html: mail.html, to: data.to || order.buyer.email } });
};

/* Send the buyer their case mail again. One order, one case or several, with or without the PDFs attached, to the buyer or to another address. */
export const resendEmail = async (req, res) => {
  const order = await findOrder(req);
  if (!order) return fail(res, 404, "Order not found.");
  if (order.status !== "PAID" || order.blocked) return fail(res, 400, "Only a paid order with downloads on can be emailed.");
  const { data, error } = readSend(req, order);
  if (error) return fail(res, 400, error);
  const sent = await deliverOrderEmail(order._id, { force: true, ...data, by: adminName(req) });
  if (sent?.ok) return res.json({ success: true, data: { provider: sent.provider, to: sent.to, attached: sent.attached, skipped: sent.skipped } });
  // the admin gets the provider's own words: it is how a setup problem is found
  return fail(res, 502, sent?.error ? `The email didn't go out: ${sent.error}` : "An email for this order is being sent right now. Try again in a few minutes.");
};

export const getOrderLink = async (req, res) => {
  const order = await findOrder(req);
  if (!order) return fail(res, 404, "Order not found.");
  return res.json({ success: true, data: { url: orderLink(order) } });
};

export const setBlocked = async (req, res) => {
  if (typeof req.body?.blocked !== "boolean") return fail(res, 400, "blocked must be true or false.");
  const order = await CaseOrder.findOneAndUpdate({ orderId: String(req.params.orderId || "") }, { $set: { blocked: req.body.blocked } }, { new: true });
  if (!order) return fail(res, 404, "Order not found.");
  return res.json({ success: true, data: adminOrder(order) });
};

/* ---------- delete payments for good ---------- */
const ORDER_ID = /^[A-Za-z0-9_-]{6,60}$/;

/* A paid order counted towards each case's "sold"; taking it away takes that back. */
const forget = async (orders) => {
  const paid = orders.filter((o) => o.status === "PAID" && o.gateway !== "manual");
  const per = new Map();
  for (const o of paid) for (const i of itemsOf(o)) if (i.caseId) per.set(String(i.caseId), (per.get(String(i.caseId)) || 0) + 1);
  for (const [id, n] of per) await CaseFile.updateOne({ _id: id, salesCount: { $gte: n } }, { $inc: { salesCount: -n } });
};

/* The admin must type the order id: a stray click can never remove a payment record. */
export const deleteOrder = async (req, res) => {
  const order = await findOrder(req);
  if (!order) return fail(res, 404, "Order not found.");
  if (String(req.body?.confirm || "") !== order.orderId) return fail(res, 400, "Type the order ID to confirm.");
  await forget([order]);
  await order.deleteOne();
  console.warn(`[case-files] ADMIN ${adminName(req)} permanently deleted order ${order.orderId} (${order.status}, ${order.amountPaise} paise, ${order.buyer?.email})`);
  return res.json({ success: true });
};

export const deleteOrders = async (req, res) => {
  const ids = [...new Set((Array.isArray(req.body?.orderIds) ? req.body.orderIds : []).map(String))].filter((id) => ORDER_ID.test(id)).slice(0, 200);
  if (!ids.length) return fail(res, 400, "Choose at least one order.");
  if (String(req.body?.confirm || "") !== "DELETE") return fail(res, 400, "Type DELETE to confirm.");
  const found = await CaseOrder.find({ orderId: { $in: ids } });
  await forget(found);
  const { deletedCount } = await CaseOrder.deleteMany({ _id: { $in: found.map((o) => o._id) } });
  console.warn(`[case-files] ADMIN ${adminName(req)} permanently deleted ${deletedCount} orders: ${found.map((o) => o.orderId).join(", ")}`);
  return res.json({ success: true, data: { deleted: deletedCount } });
};

/* ---------- give a case away ---------- */
const giftInput = z.object({
  name: z.string().trim().min(2, "Enter the person's name").max(80),
  email: z.string().trim().toLowerCase().email("Enter a valid email address").max(200),
  phone: z.string().trim().max(20).default(""),
  caseIds: z.array(z.string().regex(/^[a-f\d]{24}$/i)).min(1, "Choose at least one case").max(20),
  sendEmail: z.boolean().default(true),
  attachFiles: z.boolean().default(false),
  note: z.string().trim().max(600).default(""),
});

/* A free order made by hand (press, a friend, a replacement for a lost file). It is "manual": it is never counted as revenue or as a sale. */
export const giftCase = async (req, res) => {
  const parsed = giftInput.safeParse(req.body || {});
  if (!parsed.success) return fail(res, 400, parsed.error.issues[0]?.message || "Check the details.");
  const input = parsed.data;
  const cases = await CaseFile.find({ _id: { $in: [...new Set(input.caseIds)] }, "files.0": { $exists: true } }).lean();
  if (!cases.length || cases.length !== new Set(input.caseIds).size) return fail(res, 400, "Choose cases that have files.");
  const order = await CaseOrder.create({
    orderId: newOrderRef("GIFT"),
    items: cases.map((c) => ({ caseId: c._id, title: c.title, slug: c.slug, caseNumber: c.caseNumber, pricePaise: c.pricePaise })),
    subtotalPaise: cases.reduce((n, c) => n + c.pricePaise, 0),
    discountPaise: cases.reduce((n, c) => n + c.pricePaise, 0),
    buyer: { name: input.name, email: input.email, phone: input.phone },
    amountPaise: 0,
    gateway: "manual",
    mode: "manual",
    status: "PAID",
    paidAt: new Date(),
    method: "gift",
    accessNonce: crypto.randomBytes(16).toString("hex"),
  });
  let mail = null;
  if (input.sendEmail) {
    const sent = await deliverOrderEmail(order._id, { force: true, attachFiles: input.attachFiles, note: input.note, by: adminName(req) });
    mail = sent?.ok ? { ok: true, to: sent.to, skipped: sent.skipped } : { ok: false, error: sent?.error || "Another send is under way." };
  }
  return res.status(201).json({ success: true, data: { order: adminOrder(await CaseOrder.findById(order._id)), mail } });
};

/* ---------- the numbers ---------- */
const REAL = { status: "PAID", mode: "live", blocked: false }; // real money: paid on live keys and not switched off

export const overview = async (req, res) => {
  const now = Date.now();
  const todayStart = new Date(Math.floor((now + IST_OFFSET) / DAY) * DAY - IST_OFFSET); // midnight in India
  const since = (days) => new Date(todayStart.getTime() - (days - 1) * DAY);
  const sum = (from) => CaseOrder.aggregate([{ $match: { ...REAL, paidAt: { $gte: from } } }, { $group: { _id: null, n: { $sum: 1 }, paise: { $sum: "$amountPaise" } } }]);
  const [today, week, month, all, byStatus, daily, top, recent, mailBad, mailWaiting, downloads, repeat, unpaidOld, testCount, gifts, adSources] = await Promise.all([
    sum(todayStart), sum(since(7)), sum(since(30)),
    CaseOrder.aggregate([{ $match: REAL }, { $group: { _id: null, n: { $sum: 1 }, paise: { $sum: "$amountPaise" }, buyers: { $addToSet: "$buyer.email" } } }]),
    CaseOrder.aggregate([{ $group: { _id: "$status", n: { $sum: 1 } } }]),
    CaseOrder.aggregate([
      { $match: { ...REAL, paidAt: { $gte: since(30) } } },
      { $group: { _id: { $dateToString: { format: "%Y-%m-%d", date: "$paidAt", timezone: IST } }, n: { $sum: 1 }, paise: { $sum: "$amountPaise" } } },
    ]),
    CaseOrder.aggregate([
      { $match: REAL }, { $addFields: { list: { $cond: [{ $gt: [{ $size: { $ifNull: ["$items", []] } }, 0] }, "$items", [{ title: "$caseSnapshot.title", pricePaise: "$amountPaise" }]] } } },
      { $unwind: "$list" }, { $group: { _id: "$list.title", sold: { $sum: 1 }, paise: { $sum: "$list.pricePaise" } } }, { $sort: { sold: -1, paise: -1 } }, { $limit: 5 },
    ]),
    CaseOrder.find({ status: "PAID" }).sort({ createdAt: -1 }).limit(5).select("orderId buyer items caseSnapshot amountPaise gateway mode createdAt").lean(),
    CaseOrder.countDocuments({ status: "PAID", blocked: false, emailSentAt: null, emailError: { $ne: "" } }),
    CaseOrder.countDocuments({ status: "PAID", blocked: false, emailSentAt: null, emailError: "" }),
    CaseOrder.aggregate([{ $match: { status: "PAID" } }, { $group: { _id: null, n: { $sum: "$downloadCount" } } }]),
    CaseOrder.aggregate([{ $match: REAL }, { $group: { _id: "$buyer.email", n: { $sum: 1 } } }, { $match: { n: { $gt: 1 } } }, { $count: "n" }]),
    CaseOrder.countDocuments({ status: { $ne: "PAID" }, createdAt: { $lt: new Date(now - 2 * DAY) } }),
    CaseOrder.countDocuments({ status: "PAID", mode: "test" }),
    CaseOrder.countDocuments({ gateway: "manual" }),
    // Where orders came from: every checkout started, and the live sales, per ad platform. Meta sent = reported to Meta by the server.
    CaseOrder.aggregate([
      { $match: { gateway: { $ne: "manual" }, mode: { $ne: "test" } } },
      { $group: {
        _id: { $cond: [{ $in: ["$attribution.platform", ["meta", "google"]] }, "$attribution.platform", "organic"] },
        started: { $sum: 1 },
        sales: { $sum: { $cond: [{ $and: [{ $eq: ["$status", "PAID"] }, { $eq: ["$mode", "live"] }, { $eq: ["$blocked", false] }] }, 1, 0] } },
        paise: { $sum: { $cond: [{ $and: [{ $eq: ["$status", "PAID"] }, { $eq: ["$mode", "live"] }, { $eq: ["$blocked", false] }] }, "$amountPaise", 0] } },
        sentToMeta: { $sum: { $cond: [{ $ne: [{ $ifNull: ["$metaPurchaseSentAt", null] }, null] }, 1, 0] } },
      } },
    ]),
  ]);
  const byDay = new Map(daily.map((d) => [d._id, d]));
  const series = Array.from({ length: 30 }, (_, i) => {
    const day = new Date(since(30).getTime() + i * DAY);
    const key = day.toLocaleDateString("en-CA", { timeZone: IST });
    return { day: key, orders: byDay.get(key)?.n || 0, paise: byDay.get(key)?.paise || 0 };
  });
  const status = Object.fromEntries(byStatus.map((s) => [s._id, s.n]));
  const sales = all[0]?.n || 0;
  return res.json({
    success: true,
    data: {
      today: { orders: today[0]?.n || 0, paise: today[0]?.paise || 0 },
      week: { orders: week[0]?.n || 0, paise: week[0]?.paise || 0 },
      month: { orders: month[0]?.n || 0, paise: month[0]?.paise || 0 },
      all: { orders: sales, paise: all[0]?.paise || 0, buyers: all[0]?.buyers?.length || 0, average: sales ? Math.round((all[0].paise || 0) / sales) : 0 },
      status: { PAID: status.PAID || 0, PENDING: status.PENDING || 0, FAILED: status.FAILED || 0 },
      series,
      top: top.map((t) => ({ title: t._id, sold: t.sold, paise: t.paise })),
      recent: recent.map(adminOrder),
      mail: { failing: mailBad, waiting: mailWaiting },
      downloads: downloads[0]?.n || 0,
      repeatBuyers: repeat[0]?.n || 0,
      staleUnpaid: unpaidOld,
      testOrders: testCount,
      gifts,
      sources: Object.fromEntries(["meta", "google", "organic"].map((k) => {
        const r = adSources.find((x) => x._id === k);
        return [k, { started: r?.started || 0, sales: r?.sales || 0, paise: r?.paise || 0, sentToMeta: r?.sentToMeta || 0 }];
      })),
    },
  });
};

/* ---------- people who bought ---------- */
export const listCustomers = async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = 25;
  const q = String(req.query.q || "").trim().slice(0, 80);
  const match = { status: "PAID", ...(q ? { $or: ["buyer.email", "buyer.name", "buyer.phone"].map((f) => ({ [f]: new RegExp(escapeRegex(q), "i") })) } : {}) };
  const pipeline = [
    { $match: match },
    { $addFields: { list: { $cond: [{ $gt: [{ $size: { $ifNull: ["$items", []] } }, 0] }, "$items.title", ["$caseSnapshot.title"]] } } },
    { $sort: { createdAt: -1 } },
    { $group: { _id: { $toLower: "$buyer.email" }, name: { $first: "$buyer.name" }, phone: { $first: "$buyer.phone" }, orders: { $sum: 1 }, spentPaise: { $sum: { $cond: [{ $and: [{ $eq: ["$mode", "live"] }, { $eq: ["$blocked", false] }] }, "$amountPaise", 0] } }, lists: { $push: "$list" }, last: { $max: "$createdAt" }, first: { $min: "$createdAt" }, orderIds: { $push: "$orderId" } } },
    { $sort: { last: -1 } },
  ];
  const [rows, count] = await Promise.all([
    CaseOrder.aggregate([...pipeline, { $skip: (page - 1) * limit }, { $limit: limit }]),
    CaseOrder.aggregate([...pipeline, { $count: "n" }]),
  ]);
  const total = count[0]?.n || 0;
  return res.json({
    success: true,
    data: {
      total, page, pages: Math.max(1, Math.ceil(total / limit)),
      customers: rows.map((r) => ({ email: r._id, name: r.name, phone: r.phone, orders: r.orders, spentPaise: r.spentPaise, cases: [...new Set(r.lists.flat().filter(Boolean))], first: r.first, last: r.last, latestOrderId: r.orderIds[0] })),
    },
  });
};

/* ---------- download the orders as a spreadsheet ---------- */
const csvCell = (v) => {
  let t = String(v ?? "");
  if (/^[=+\-@\t\r]/.test(t)) t = `'${t}`; // a buyer's name must not run as a formula in Excel
  return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
};

export const exportOrders = async (req, res) => {
  const filter = ordersFilter(req.query);
  const rows = await CaseOrder.find(filter).sort({ createdAt: -1 }).limit(20000).lean();
  const head = ["Ad source", "Aff", "Campaign", "Sent to Meta", "Order ID", "Created", "Paid at", "Status", "Mode", "Gateway", "Payment ID", "Amount (INR)", "Discount (INR)", "Cases", "Name", "Email", "Phone", "Downloads", "Downloads off", "Email sent", "Email error"];
  const lines = [head, ...rows.map((o) => [
    o.attribution?.platform || "organic", o.attribution?.aff || "", o.attribution?.utmCampaign || o.attribution?.campaignId || "", o.metaPurchaseSentAt ? new Date(o.metaPurchaseSentAt).toISOString() : "",
    o.orderId, new Date(o.createdAt).toISOString(), o.paidAt ? new Date(o.paidAt).toISOString() : "", o.status, o.mode, o.gateway, o.paymentId,
    (o.amountPaise / 100).toFixed(2), ((o.discountPaise || 0) / 100).toFixed(2), itemsOf(o).map((i) => i.title).join(" + "),
    o.buyer?.name, o.buyer?.email, o.buyer?.phone, o.downloadCount, o.blocked ? "yes" : "no", o.emailSentAt ? new Date(o.emailSentAt).toISOString() : "", o.emailError,
  ])];
  res.set({ "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="case-orders-${new Date().toISOString().slice(0, 10)}.csv"`, "Cache-Control": "no-store" });
  return res.send(`﻿${lines.map((l) => l.map(csvCell).join(",")).join("\r\n")}`);
};

/* ---------- mail: is it set up, does it work, what is stuck ---------- */
const mailBase = () => {
  const status = getMailProviderStatus();
  return { providers: status.providers, stats: status.stats };
};

export const mailOverview = async (req, res) => {
  const [stuck, sentToday, failedLogs] = await Promise.all([
    CaseOrder.find({ status: "PAID", blocked: false, emailSentAt: null }).sort({ createdAt: -1 }).limit(50).select("orderId buyer items caseSnapshot emailError emailAttempts emailNextTryAt createdAt").lean(),
    CaseOrder.countDocuments({ emailSentAt: { $gte: new Date(Date.now() - DAY) } }),
    CaseOrder.countDocuments({ status: "PAID", emailSentAt: null, emailError: { $ne: "" } }),
  ]);
  const effective = await effectiveMail();
  return res.json({
    success: true,
    data: {
      ...mailBase(),
      // what case mail is sent with: the admin's choice, else the server's setting (blank = the main mail page, with failover)
      provider: effective.provider || "auto",
      source: effective.source,
      fallback: effective.fallback,
      services: mailServiceOptions(),
      from: `${CASES_FROM.name} <${CASES_FROM.address}>`,
      replyTo: CASES_REPLY_TO,
      siteUrl: getPublicSiteUrl(),
      sentToday, failing: failedLogs,
      stuck: stuck.map((o) => ({ orderId: o.orderId, buyer: o.buyer, titles: itemsOf(o).map((i) => i.title), error: o.emailError, attempts: o.emailAttempts, nextTryAt: o.emailNextTryAt, createdAt: o.createdAt })),
    },
  });
};

/* A real case email, sent to any address, so the admin can see exactly what buyers get and prove SES works. */
export const testMail = async (req, res) => {
  const to = z.string().trim().toLowerCase().email().safeParse(req.body?.to);
  if (!to.success) return fail(res, 400, "Enter a valid email address.");
  const cases = await CaseFile.find({ status: "published" }).sort({ salesCount: -1 }).limit(2).lean();
  const order = {
    orderId: "TEST-ORDER", gateway: "razorpay", method: "upi", amountPaise: cases.reduce((n, c) => n + c.pricePaise, 0), paidAt: new Date(),
    buyer: { name: "Test Detective", email: to.data },
    items: cases.length ? cases.map((c) => ({ caseId: c._id, title: c.title, slug: c.slug, caseNumber: c.caseNumber, pricePaise: c.pricePaise })) : [{ caseId: null, title: "The Quiet House", slug: "", caseNumber: "CASE 001", pricePaise: 39900 }],
  };
  const link = `${getPublicSiteUrl()}/cases`;
  const mail = await buildCaseOrderMail({ order, link, attachFiles: false });
  const provider = String(req.body?.provider || "");
  if (provider && !MAIL_NAMES[provider]) return fail(res, 400, "Choose Amazon SES, Resend or Mailtrap.");
  const subject = `[TEST] ${mail.subject}`;
  const log = await openMailLog({ orderId: "TEST-ORDER", kind: "test", by: adminName(req), to: to.data, subject, cases: mail.titles });
  try {
    const info = await deliverCaseMail({
      mail: { to: to.data, subject, text: mail.text, html: mail.html, options: { from: CASES_FROM, replyTo: CASES_REPLY_TO } },
      log, provider: provider || undefined, context: { orderId: "TEST-ORDER", kind: "test" },
    });
    return res.json({ success: true, data: { provider: info?.provider || provider, messageId: String(info?.messageId || ""), to: to.data } });
  } catch (error) {
    return fail(res, 502, `The test email didn't go out: ${error.message}`);
  }
};

/* Try every paid order whose email never arrived, now (without waiting for the timer). */
export const retryStuckMail = async (req, res) => {
  const provider = String(req.body?.provider || "");
  if (provider && !MAIL_NAMES[provider]) return fail(res, 400, "Choose Amazon SES, Resend or Mailtrap.");
  const stuck = await CaseOrder.find({ status: "PAID", blocked: false, emailSentAt: null }).sort({ createdAt: 1 }).limit(25).select("_id").lean();
  let sent = 0;
  let failed = 0;
  let firstError = "";
  for (const { _id } of stuck) {
    const out = await deliverOrderEmail(_id, { force: true, attachFiles: true, by: adminName(req), provider: provider || undefined, kind: "retry" });
    if (out?.ok) sent += 1;
    else { failed += 1; firstError ||= out?.error || ""; }
  }
  return res.json({ success: true, data: { tried: stuck.length, sent, failed, error: firstError } });
};
