import mongoose from "mongoose";
import { z } from "zod";
import CaseFile, { FILE_KINDS } from "../../models/caseFiles/CaseFile.js";
import CaseOrder, { itemsOf, containingCase } from "../../models/caseFiles/CaseOrder.js";
import CaseFileSettings from "../../models/caseFiles/CaseFileSettings.js";
import { BACKEND_URL } from "../../config/urls.js";
import { StorageError, isS3Configured } from "../../services/storage/s3.js";
import { CASE_GATEWAYS, gatewaySettings } from "../../services/caseFiles/gateway.js";
import { createPdfUploadTarget, uploadedPdfSize, uploadCaseImage } from "../../services/caseFiles/files.js";
import { reconcileOrder, deliverOrderEmail, orderLink } from "../../services/caseFiles/orders.js";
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
const RESERVED = new Set(["order", "orders", "payments", "checkout"]); // these are routes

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
    if (!isS3Configured()) return fail(res, 503, "File storage isn't configured on the server. Use a link instead.");
    const target = await createPdfUploadTarget({ filename: req.body?.filename, size: Number(req.body?.size), contentType: String(req.body?.contentType || "") });
    return res.status(201).json({ success: true, data: target });
  } catch (error) {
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
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const adminOrder = (o) => {
  const { accessNonce, attribution, checkout, ...rest } = o.toObject ? o.toObject() : o;
  return { ...rest, items: itemsOf(rest) };
};

export const listOrders = async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = 25;
  const filter = {};
  const status = String(req.query.status || "");
  if (["PENDING", "PAID", "FAILED"].includes(status)) filter.status = status;
  const q = String(req.query.q || "").trim().slice(0, 80);
  if (q) {
    const match = new RegExp(escapeRegex(q), "i");
    filter.$or = [{ orderId: match }, { "buyer.email": match }, { "buyer.phone": match }, { "buyer.name": match }, { "items.title": match }, { "caseSnapshot.title": match }];
  }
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

export const resendEmail = async (req, res) => {
  const order = await findOrder(req);
  if (!order) return fail(res, 404, "Order not found.");
  if (order.status !== "PAID" || order.blocked) return fail(res, 400, "Only a paid order with downloads on can be emailed.");
  const sent = await deliverOrderEmail(order._id, { force: true });
  const after = await CaseOrder.findById(order._id).select("emailError emailProvider").lean();
  if (sent) return res.json({ success: true, data: { provider: after.emailProvider } });
  // the admin gets the provider's own words: it is how a setup problem is found
  return fail(res, 502, after.emailError ? `The email didn't go out: ${after.emailError}` : "An email for this order is being sent right now. Try again in a few minutes.");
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
