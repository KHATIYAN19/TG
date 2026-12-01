/* The admin's email centre: every email the store sent or tried to, what went wrong, and what to do. */
import { z } from "zod";

import { kidsMailFrom, kidsMailProvider, kidsPurchaseMailFrom, kidsSupportEmail } from "../../config/kids.js";
import KidsEmailLog, { MAIL_LOG_STATUSES } from "../../models/kids/KidsEmailLog.js";
import KidsOrder from "../../models/kids/KidsOrder.js";
import { KidsError, handle } from "../../services/kids/errors.js";
import { escapeRegex } from "../../services/kids/catalog/common.js";
import { actionsFor, markHandled, prepareRetry, stopEmail } from "../../services/kids/emails/actions.js";
import { explain } from "../../services/kids/emails/log.js";
import { activeQuantity, itemsTitle } from "../../services/kids/orders/itemRef.js";
import { logFields, logRef, MAX_MAIL_TRIES } from "../../services/kids/orders/orderMail.js";
import { getMailProviderStatus } from "../../utils/MailSender.js";
import { noticeTries } from "../../services/kids/mail.js";
import { dayRange } from "./orders/adminOrderController.js";

export const KINDS = {
  signup_code: "Sign-up code", login_code: "Login code", reset_code: "Password reset code", already_registered: "Already registered",
  welcome: "Welcome", password_changed: "Password changed",
  purchase: "Printable books", order_paid: "Payment received", order_placed: "Order placed", shipped: "Order shipped", delivered: "Order delivered",
  parcel_update: "Parcel update", cancelled: "Order cancelled", items_cancelled: "Items cancelled", refund_update: "Refund update", return_update: "Return update",
  other: "Other",
};

/* Each view is a ready-made filter. "attention" is what an admin still has to deal with. */
const VIEWS = {
  all: {},
  attention: { status: { $in: ["failed", "stopped"] }, handledAt: null },
  retrying: { status: { $in: ["waiting", "retrying", "sending"] } },
  sent: { status: "sent" },
  /* Went, but not as intended: files left out, or only after failed tries. */
  trouble: { status: "sent", $or: [{ "attempts.outcome": { $in: ["failed", "interrupted"] } }, { "attempts.note": /without attachments/i }] },
};

const listSchema = z.strictObject({
  view: z.enum(Object.keys(VIEWS)).default("all"),
  status: z.enum(MAIL_LOG_STATUSES).optional(),
  category: z.enum(["order", "account"]).optional(),
  kind: z.enum(Object.keys(KINDS)).optional(),
  search: z.string().trim().max(120).optional(),
  orderId: z.string().trim().max(60).optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});
const idSchema = z.string().regex(/^[a-f0-9]{24}$/i, "Unknown email.");
const retrySchema = z.strictObject({ files: z.enum(["same", "attach", "links"]).default("same") });
const handledSchema = z.strictObject({ handled: z.boolean() });
const bulkSchema = z.strictObject({ ids: z.array(idSchema).min(1).max(50), action: z.enum(["retry", "handled"]) });

const find = async (id) => {
  const log = await KidsEmailLog.findById(idSchema.parse(id));
  if (!log) throw new KidsError(404, "NOT_FOUND", "Email not found.");
  return log;
};

/* Orders emailed (or failed) before this record existed are brought in once, so their problems show too. */
let imported = null;
const importOlder = () => {
  imported ||= (async () => {
    const cursor = KidsOrder.find({ status: "paid", "email.status": { $in: ["sent", "failed", "pending", "queued", "sending"] } })
      .select("orderId kind customer email delivery.status cancellation.at").sort({ createdAt: -1 }).limit(2000);
    for await (const order of cursor) {
      const status = { sent: "sent", failed: "failed", sending: "sending" }[order.email.status] || "retrying";
      await KidsEmailLog.updateOne(
        { ref: logRef(order) },
        {
          $setOnInsert: {
            ref: logRef(order), ...logFields(order), status, imported: true,
            subject: `Email for ${order.orderId}`, attemptCount: order.email.attempts || 0,
            lastError: status === "sent" ? "" : order.email.error || "", sentAt: order.email.sentAt || undefined,
            createdAt: order.email.changedAt || new Date(), updatedAt: order.email.changedAt || new Date(),
          },
        },
        { upsert: true, timestamps: false }
      );
    }
  })().catch((error) => {
    imported = null; // tried again next time
    console.error("[kids email log] import:", error.message);
  });
  return imported;
};

const row = (log) => ({
  id: String(log._id), category: log.category, kind: log.kind, label: KINDS[log.kind] || KINDS.other,
  status: log.status, to: log.to, name: log.name || "", subject: log.subject || "", orderId: log.orderId || null,
  tries: log.attemptCount, maxTries: log.category === "order" ? MAX_MAIL_TRIES : noticeTries(log.kind),
  failedTries: (log.attempts || []).filter((a) => ["failed", "interrupted"].includes(a.outcome)).length,
  problem: explain(log.lastError), error: log.lastError || "",
  note: [...(log.attempts || [])].reverse().find((a) => a.note)?.note || "",
  createdAt: log.createdAt, sentAt: log.sentAt || null, nextAttemptAt: log.nextAttemptAt || null,
  handled: log.handledAt ? { at: log.handledAt, by: log.handledBy } : null,
  secret: log.secret,
});

/* The figures above the list, and the problems that are behind most of the failures. */
const overview = async () => {
  const since = new Date(Date.now() - 24 * 3600_000);
  const [counts, day, open] = await Promise.all([
    Promise.all(Object.entries(VIEWS).map(async ([id, filter]) => [id, await KidsEmailLog.countDocuments(filter)])),
    KidsEmailLog.aggregate([
      { $match: { "attempts.at": { $gte: since } } },
      { $unwind: "$attempts" },
      { $match: { "attempts.at": { $gte: since } } },
      { $group: { _id: "$attempts.outcome", n: { $sum: 1 } } },
    ]),
    KidsEmailLog.find({ ...VIEWS.attention }).select("lastError").sort({ createdAt: -1 }).limit(500),
  ]);
  const tried = Object.fromEntries(day.map((d) => [d._id, d.n]));
  const problems = new Map();
  for (const { lastError } of open) {
    const problem = explain(lastError);
    if (!problem) continue;
    const seen = problems.get(problem.type) || { ...problem, count: 0, example: lastError };
    seen.count += 1;
    problems.set(problem.type, seen);
  }
  const provider = kidsMailProvider();
  const status = provider ? getMailProviderStatus().providers[provider] : null;
  return {
    counts: Object.fromEntries(counts),
    day: { sent: tried.sent || 0, failed: (tried.failed || 0) + (tried.interrupted || 0) },
    problems: [...problems.values()].sort((a, b) => b.count - a.count).slice(0, 4),
    service: {
      provider: provider || "platform setting",
      ready: status ? Boolean(status.configured) : true,
      missing: status?.missing || [],
      from: { orders: kidsPurchaseMailFrom().address, account: kidsMailFrom().address },
      replyTo: kidsSupportEmail(),
    },
  };
};

export const listEmails = handle(async (req, res) => {
  const { view, status, category, kind, search, orderId, from, to, page, limit } = listSchema.parse(req.query);
  await importOlder();
  const and = [VIEWS[view], dayRange(from, to), { ...(status && { status }), ...(category && { category }), ...(kind && { kind }), ...(orderId && { orderId }) }];
  if (search) {
    const pattern = new RegExp(escapeRegex(search), "i");
    and.push({ $or: ["to", "name", "subject", "orderId", "lastError"].map((f) => ({ [f]: pattern })) });
  }
  const filter = { $and: and };
  const [found, total, summary] = await Promise.all([
    KidsEmailLog.find(filter).select("-html -text").sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit),
    KidsEmailLog.countDocuments(filter),
    overview(),
  ]);
  res.json({ success: true, emails: found.map(row), total, page, pages: Math.ceil(total / limit), overview: summary, kinds: KINDS });
});

const orderView = (order) => ({
  orderId: order.orderId, status: order.status, kind: order.kind || "digital", title: itemsTitle(order),
  amountPaise: order.amountPaise, mode: order.payment.mode || null, createdAt: order.createdAt, paidAt: order.payment.paidAt || null,
  customer: { name: order.customer.name, email: order.customer.email, phone: `${order.customer.countryCode || ""} ${order.customer.phone || ""}`.trim() },
  delivery: order.delivery?.status || null,
  access: order.access.revokedAt ? "removed" : order.access.expiresAt && order.access.expiresAt <= new Date() ? "expired" : "open",
  items: order.items.map((i) => ({
    title: i.title, format: i.format, quantity: i.quantity || 1, active: activeQuantity(i), pricePaise: i.pricePaise,
    files: (i.files || []).map((f) => ({ name: f.title || f.fileName, size: f.size, downloads: order.downloadCounts.get(f.fileId) || 0, limit: i.maxDownloads || null })),
  })),
});

const detail = async (log) => {
  const order = log.orderId ? await KidsOrder.findOne({ orderId: log.orderId }) : null;
  const others = log.orderId
    ? await KidsEmailLog.find({ orderId: log.orderId, _id: { $ne: log._id } }).select("-html -text").sort({ createdAt: -1 }).limit(30)
    : await KidsEmailLog.find({ to: log.to, category: "account", _id: { $ne: log._id } }).select("-html -text").sort({ createdAt: -1 }).limit(10);
  return {
    ...row(log),
    from: log.from || "", replyTo: log.replyTo || "", imported: Boolean(log.imported),
    requestedBy: log.requestedBy || "", isResend: Boolean(log.resendOf),
    attachFiles: Boolean(log.attachFiles), files: log.files || [],
    attempts: [...log.attempts].reverse().map((a) => ({
      n: a.n, at: a.at, durationMs: a.durationMs ?? null, trigger: a.trigger, by: a.by || "", outcome: a.outcome,
      provider: a.provider || "", messageId: a.messageId || "", error: a.error || "", errorCode: a.errorCode || "",
      problem: explain(a.error, a.errorCode), attached: a.attached || 0, attachedBytes: a.attachedBytes || 0, note: a.note || "",
    })),
    // Shown in a locked frame. Private links were hidden before saving.
    preview: log.secret ? null : log.html || null,
    order: order ? orderView(order) : null,
    // Where this order's email stands now, which may be a newer email than this one.
    orderGone: Boolean(log.orderId && !order),
    others: others.map(row),
    actions: actionsFor(log, order),
  };
};

export const getEmail = handle(async (req, res) => res.json({ success: true, email: await detail(await find(req.params.id)) }));

/* The admin waits a little to see how it went; a big email carries on, and the page keeps looking. */
const WAIT_MS = 12_000;
const run = (send) => send().catch((error) => console.error("[kids email] admin retry:", error.message));

export const retryEmail = handle(async (req, res) => {
  const { files } = retrySchema.parse(req.body || {});
  const { ref, send } = await prepareRetry(await find(req.params.id), { admin: req.kidsUser, files });
  if (send) await Promise.race([run(send), new Promise((resolve) => { setTimeout(resolve, WAIT_MS).unref?.(); })]);
  const now = await KidsEmailLog.findOne({ ref });
  const message = now.status === "sent" ? "Sent." : ["failed", "retrying"].includes(now.status) ? "It didn't go through. See what happened below." : "It's on its way.";
  res.json({ success: true, message, email: await detail(now) });
});

export const stopRetries = handle(async (req, res) => {
  const log = await find(req.params.id);
  await stopEmail(log, { admin: req.kidsUser });
  res.json({ success: true, message: "Retries stopped.", email: await detail(await KidsEmailLog.findById(log._id)) });
});

export const setHandled = handle(async (req, res) => {
  const { handled } = handledSchema.parse(req.body);
  const log = await find(req.params.id);
  await markHandled(log, { admin: req.kidsUser, handled });
  res.json({ success: true, message: handled ? "Marked as handled." : "Back in Needs attention.", email: await detail(await KidsEmailLog.findById(log._id)) });
});

/* Many at once. Retries are sent one after another: fifty large emails together would exhaust the server. */
export const bulkEmails = handle(async (req, res) => {
  const { ids, action } = bulkSchema.parse(req.body);
  const logs = await KidsEmailLog.find({ _id: { $in: ids } });
  const failures = [];
  const sends = [];
  let done = 0;
  for (const log of logs) {
    try {
      if (action === "handled") await markHandled(log, { admin: req.kidsUser, handled: true });
      else {
        const { send } = await prepareRetry(log, { admin: req.kidsUser });
        if (send) sends.push(send);
      }
      done += 1;
    } catch (error) {
      if (!(error instanceof KidsError)) throw error;
      failures.push({ id: String(log._id), subject: log.subject, to: log.to, message: error.message });
    }
  }
  setImmediate(async () => { for (const send of sends) await run(send); });
  res.json({ success: true, done, failures });
});
