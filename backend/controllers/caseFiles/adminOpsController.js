import mongoose from "mongoose";
import { z } from "zod";
import CaseFile from "../../models/caseFiles/CaseFile.js";
import CaseFileSettings from "../../models/caseFiles/CaseFileSettings.js";
import CaseMailLog from "../../models/caseFiles/CaseMailLog.js";
import CaseMigration from "../../models/caseFiles/CaseMigration.js";
import CaseOrder, { itemsOf } from "../../models/caseFiles/CaseOrder.js";
import { StorageError } from "../../services/storage/s3.js";
import { deliverOrderEmail } from "../../services/caseFiles/orders.js";
import { MAIL_NAMES, effectiveMail, envMailProvider, forgetMailChoice, mailServiceOptions, savedMailChoice } from "../../services/caseFiles/mailService.js";
import { migrationSummary, planMigration, rollbackMigration, startMigration, stopMigration, storageCensus } from "../../services/caseFiles/migration.js";
import * as storage from "../../services/caseFiles/storage.js";
import { clog, errorFields } from "../../services/caseFiles/logger.js";

const fail = (res, status, message, extra = {}) => res.status(status).json({ success: false, message, ...extra });
const adminName = (req) => String(req.user?.email || req.user?.name || req.user?._id || "admin").slice(0, 80);
const objectId = z.string().regex(/^[a-f\d]{24}$/i);

/* StorageError and friends carry a message that is safe and useful to show. */
const handle = (res, error) => {
  if (error instanceof StorageError) return fail(res, error.status || 400, error.message, { code: error.code });
  clog.error("admin_action_failed", errorFields(error));
  return fail(res, 500, "Something went wrong. Please try again.");
};

/* ====================================================================== storage */
const STORAGE_NAMES = ["aws", "gcs", "cloudinary"];

const recentJobs = async () =>
  (await CaseMigration.find().sort({ createdAt: -1 }).limit(10).select("from to state deleteSource by note createdAt startedAt finishedAt caseIds items.state items.bytes items.caseId").lean()).map(migrationSummary);

export const storageOverview = async (req, res) => {
  try {
    const [saved, census, jobs, cases] = await Promise.all([
      storage.savedProvider(), storageCensus(), recentJobs(),
      CaseFile.find().sort({ sortOrder: 1, createdAt: 1 }).select("title caseNumber").lean(),
    ]);
    return res.json({ success: true, data: { options: storage.storageOptions(), chosen: saved, pdfsGoTo: saved || "aws", picturesGoTo: saved || "cloudinary", census, jobs, cases: cases.map((c) => ({ id: String(c._id), title: c.title, caseNumber: c.caseNumber })) } });
  } catch (error) {
    return handle(res, error);
  }
};

/* New uploads go to this storage. It is tested first: a file is written, found and removed. */
export const chooseStorage = async (req, res) => {
  const provider = String(req.body?.provider || "");
  if (!STORAGE_NAMES.includes(provider)) return fail(res, 400, "Choose Amazon S3, Google Cloud Storage or Cloudinary.");
  try {
    await storage.checkProvider(provider);
    const before = (await storage.savedProvider()) || "default";
    await CaseFileSettings.updateOne({ key: "main" }, { $set: { "storage.provider": provider } }, { upsert: true });
    clog.info("settings_changed", { what: "case_storage", from: before, to: provider, by: adminName(req) });
    return res.json({ success: true, data: { chosen: provider } });
  } catch (error) {
    return handle(res, error);
  }
};

export const checkStorage = async (req, res) => {
  const provider = String(req.body?.provider || "");
  if (!STORAGE_NAMES.includes(provider)) return fail(res, 400, "Choose a storage to test.");
  try {
    await storage.checkProvider(provider);
    return res.json({ success: true, data: { ok: true } });
  } catch (error) {
    return handle(res, error);
  }
};

const planInput = z.object({
  from: z.enum(["any", ...STORAGE_NAMES]).default("any"),
  to: z.enum(STORAGE_NAMES),
  caseIds: z.array(objectId).max(200).default([]),
  deleteSource: z.boolean().default(false),
});

const jobView = (job, { items = false } = {}) => ({
  ...migrationSummary(job),
  ...(items ? { items: job.items.map((i) => ({ id: String(i._id), caseId: String(i.caseId), caseTitle: i.caseTitle, asset: i.asset, label: i.label, from: i.from, to: i.to, bytes: i.bytes, state: i.state, error: i.error })) } : {}),
});

export const planMove = async (req, res) => {
  const parsed = planInput.safeParse(req.body || {});
  if (!parsed.success) return fail(res, 400, parsed.error.issues[0]?.message || "Choose where the files should go.");
  try {
    const { job, alreadyThere } = await planMigration({ ...parsed.data, by: adminName(req) });
    return res.status(201).json({ success: true, data: { ...jobView(job, { items: true }), alreadyThere } });
  } catch (error) {
    return handle(res, error);
  }
};

export const listMoves = async (req, res) => res.json({ success: true, data: await recentJobs() });

export const getMove = async (req, res) => {
  const job = mongoose.isValidObjectId(req.params.id) ? await CaseMigration.findById(req.params.id) : null;
  if (!job) return fail(res, 404, "Move not found.");
  return res.json({ success: true, data: jobView(job, { items: true }) });
};

const withJob = (action) => async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return fail(res, 404, "Move not found.");
  try {
    const out = await action(req.params.id, req);
    const job = await CaseMigration.findById(req.params.id);
    clog.info("admin_move_action", { jobId: req.params.id, action: action.name || "action", by: adminName(req) });
    return res.json({ success: true, data: { ...jobView(job, { items: true }), ...(out?.problems ? { problems: out.problems, undone: out.undone } : {}) } });
  } catch (error) {
    return handle(res, error);
  }
};
export const startMove = withJob(async function start(id) { await startMigration(id); });
export const stopMove = withJob(async function stop(id) { await stopMigration(id); });
export const undoMove = withJob(async function rollback(id) { return rollbackMigration(id); });

export const deleteMove = async (req, res) => {
  const job = mongoose.isValidObjectId(req.params.id) ? await CaseMigration.findById(req.params.id).select("state") : null;
  if (!job) return fail(res, 404, "Move not found.");
  if (job.state === "running") return fail(res, 409, "Stop the move before removing it.");
  await job.deleteOne();
  return res.json({ success: true });
};

/* ====================================================================== mail: settings */
export const mailSettings = async (req, res) => {
  const [saved, effective] = await Promise.all([savedMailChoice(), effectiveMail()]);
  return res.json({ success: true, data: { services: mailServiceOptions(), saved, effective, server: envMailProvider() } });
};

const mailChoiceInput = z.object({ provider: z.enum(["", ...Object.keys(MAIL_NAMES)]), fallback: z.boolean().default(false) });

export const saveMailSettings = async (req, res) => {
  const parsed = mailChoiceInput.safeParse(req.body || {});
  if (!parsed.success) return fail(res, 400, "Choose Amazon SES, Resend or Mailtrap.");
  const { provider, fallback } = parsed.data;
  if (provider && !mailServiceOptions().find((s) => s.id === provider)?.configured) return fail(res, 400, `${MAIL_NAMES[provider]} has no keys on this server yet, so it can't be chosen.`);
  const before = await effectiveMail();
  await CaseFileSettings.updateOne({ key: "main" }, { $set: { "mail.provider": provider, "mail.fallback": provider ? fallback : false } }, { upsert: true });
  forgetMailChoice();
  clog.info("settings_changed", { what: "case_mail", from: before.provider, to: provider || "server setting", fallback, by: adminName(req) });
  return mailSettings(req, res);
};

/* ====================================================================== mail: the log */
const STATUS_FILTERS = ["sent", "failed", "retrying", "sending"];
const escapeRe = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const logView = (m) => ({
  id: String(m._id), orderId: m.orderId, kind: m.kind, to: m.to, subject: m.subject, status: m.status, provider: m.provider, messageId: m.messageId,
  tries: m.tries, attempts: m.attempts || [], cases: m.cases || [], attached: m.attached || [], skipped: m.skipped, error: m.error, by: m.by,
  sentAt: m.sentAt, nextTryAt: m.nextTryAt, createdAt: m.createdAt, deletedAt: m.deletedAt,
});

export const listMailLog = async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = 30;
  const trash = req.query.trash === "1";
  const base = { deletedAt: trash ? { $ne: null } : null };
  const filter = { ...base };
  if (STATUS_FILTERS.includes(req.query.status)) filter.status = req.query.status;
  if (["auto", "admin", "gift", "test", "retry"].includes(req.query.kind)) filter.kind = req.query.kind;
  const q = String(req.query.q || "").trim().slice(0, 80);
  if (q) filter.$or = ["to", "orderId", "subject", "messageId"].map((f) => ({ [f]: { $regex: escapeRe(q), $options: "i" } }));
  const [rows, total, counts, trashed] = await Promise.all([
    CaseMailLog.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    CaseMailLog.countDocuments(filter),
    CaseMailLog.aggregate([{ $match: base }, { $group: { _id: "$status", n: { $sum: 1 } } }]),
    CaseMailLog.countDocuments({ deletedAt: { $ne: null } }),
  ]);
  return res.json({
    success: true,
    data: { mails: rows.map(logView), total, page, pages: Math.max(1, Math.ceil(total / limit)), counts: Object.fromEntries(counts.map((c) => [c._id, c.n])), trashed },
  });
};

const findMail = (id) => (mongoose.isValidObjectId(id) ? CaseMailLog.findById(id) : null);

const retryInput = z.object({
  provider: z.enum(["", ...Object.keys(MAIL_NAMES)]).default(""), // "" = the usual choice
  attachFiles: z.boolean().default(true),
});

/* Try a failed email again, through the same service or a different one. A new log row records the new try. */
export const retryMail = async (req, res) => {
  const mail = await findMail(req.params.id);
  if (!mail) return fail(res, 404, "That email isn't in the log any more.");
  const parsed = retryInput.safeParse(req.body || {});
  if (!parsed.success) return fail(res, 400, "Choose Amazon SES, Resend or Mailtrap.");
  const { provider, attachFiles } = parsed.data;
  if (provider && !mailServiceOptions().find((s) => s.id === provider)?.configured) return fail(res, 400, `${MAIL_NAMES[provider]} has no keys on this server.`);
  const order = mail.orderId ? await CaseOrder.findOne({ orderId: mail.orderId }) : null;
  if (!order) return fail(res, 400, mail.kind === "test" ? "A test email can't be retried: send a new test." : "The order for this email no longer exists.");
  if (order.status !== "PAID" || order.blocked) return fail(res, 400, "Only a paid order with downloads on can be emailed.");
  const titles = new Set(mail.cases || []);
  const caseIds = itemsOf(order).filter((i) => titles.has(i.title)).map((i) => String(i.caseId));
  const sent = await deliverOrderEmail(order._id, { force: true, caseIds, attachFiles, to: mail.to, by: adminName(req), provider: provider || undefined, kind: "retry" });
  if (sent?.ok) {
    clog.info("admin_mail_retry", { orderId: order.orderId, provider: sent.provider, by: adminName(req), ok: true });
    return res.json({ success: true, data: { provider: sent.provider, to: sent.to, attached: sent.attached, skipped: sent.skipped } });
  }
  clog.warn("admin_mail_retry", { orderId: order.orderId, provider: provider || "default", by: adminName(req), ok: false, error: sent?.error });
  return fail(res, 502, sent?.error ? `It still didn't go out: ${sent.error}` : "An email for this order is being sent right now. Try again in a few minutes.");
};

/* "Delete" hides the email from the list (it can be restored). "Delete permanently" removes the record for good. */
export const deleteMail = async (req, res) => {
  const mail = await findMail(req.params.id);
  if (!mail) return fail(res, 404, "That email isn't in the log any more.");
  if (req.query.permanent === "1") {
    if (String(req.body?.confirm || "") !== "DELETE") return fail(res, 400, "Type DELETE to remove it for good.");
    await mail.deleteOne();
    clog.warn("admin_mail_purged", { mailId: String(mail._id), orderId: mail.orderId, by: adminName(req) });
    return res.json({ success: true, data: { purged: 1 } });
  }
  await CaseMailLog.updateOne({ _id: mail._id }, { $set: { deletedAt: new Date() } });
  return res.json({ success: true, data: { deleted: 1 } });
};

export const restoreMail = async (req, res) => {
  const { modifiedCount } = await CaseMailLog.updateOne({ _id: req.params.id, deletedAt: { $ne: null } }, { $set: { deletedAt: null } });
  return modifiedCount ? res.json({ success: true }) : fail(res, 404, "That email isn't in the bin.");
};

const bulkInput = z.object({
  action: z.enum(["delete", "restore", "purge", "empty-bin"]),
  ids: z.array(objectId).max(200).default([]),
  confirm: z.string().default(""),
});

export const bulkMail = async (req, res) => {
  const parsed = bulkInput.safeParse(req.body || {});
  if (!parsed.success) return fail(res, 400, "Choose at least one email.");
  const { action, ids, confirm } = parsed.data;
  if (action !== "empty-bin" && !ids.length) return fail(res, 400, "Choose at least one email.");
  if ((action === "purge" || action === "empty-bin") && confirm !== "DELETE") return fail(res, 400, "Type DELETE to remove them for good.");
  const some = { _id: { $in: ids } };
  let count = 0;
  if (action === "delete") count = (await CaseMailLog.updateMany({ ...some, deletedAt: null }, { $set: { deletedAt: new Date() } })).modifiedCount;
  else if (action === "restore") count = (await CaseMailLog.updateMany({ ...some, deletedAt: { $ne: null } }, { $set: { deletedAt: null } })).modifiedCount;
  else if (action === "purge") count = (await CaseMailLog.deleteMany(some)).deletedCount;
  else count = (await CaseMailLog.deleteMany({ deletedAt: { $ne: null } })).deletedCount;
  if (action === "purge" || action === "empty-bin") clog.warn("admin_mail_purged", { count, by: adminName(req) });
  return res.json({ success: true, data: { [action]: count } });
};

