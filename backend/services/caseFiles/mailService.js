/*
  HOW CASE EMAILS LEAVE: one place that picks the mail service, tries it, falls back to another if asked, and writes
  the result to the mail log (CaseMailLog) and to Grafana.

  Which service:
    1. one named for this send (an admin retrying "through Resend")        only that one
    2. the admin's choice in Admin > Cases > Mail (Amazon SES, Resend or Mailtrap), with or without failover
    3. the server's CASES_MAIL_PROVIDER (Amazon SES when it isn't set); an empty value follows the main mail page
*/
import CaseFileSettings from "../../models/caseFiles/CaseFileSettings.js";
import CaseMailLog from "../../models/caseFiles/CaseMailLog.js";
import CaseOrder from "../../models/caseFiles/CaseOrder.js";
import { deliverMail, getMailProviderStatus } from "../../utils/MailSender.js";
import { explain } from "../kids/emails/log.js";
import { clog, errorFields } from "./logger.js";

export const MAIL_NAMES = { ses: "Amazon SES", resend: "Resend", mailtrap: "Mailtrap" };
const CHOICE_MS = 10_000;
let choice = null; // { value, at }

export const forgetMailChoice = () => { choice = null; };

/** The server's own choice: a service name, "" for the main mail page, and "ses" when CASES_MAIL_PROVIDER isn't set. */
export const envMailProvider = () => (process.env.CASES_MAIL_PROVIDER === undefined ? "ses" : process.env.CASES_MAIL_PROVIDER.trim().toLowerCase());

export const savedMailChoice = async () => {
  if (!choice || Date.now() - choice.at >= CHOICE_MS) {
    let value = { provider: "", fallback: false };
    try {
      const saved = (await CaseFileSettings.findOne({ key: "main" }).select("mail").lean())?.mail;
      value = { provider: MAIL_NAMES[saved?.provider] ? saved.provider : "", fallback: Boolean(saved?.fallback) };
    } catch (error) {
      clog.warn("mail_settings_unreadable", errorFields(error)); // the server's own choice still sends
    }
    choice = { value, at: Date.now() };
  }
  return choice.value;
};

/* What case mail will use right now, for the admin's page. */
export const effectiveMail = async () => {
  const saved = await savedMailChoice();
  if (saved.provider) return { source: "admin", provider: saved.provider, fallback: saved.fallback };
  const env = envMailProvider();
  return { source: "server", provider: env || "", fallback: false };
};

export const mailServiceOptions = () => {
  const { providers } = getMailProviderStatus();
  return Object.keys(MAIL_NAMES).map((id) => ({ id, label: MAIL_NAMES[id], configured: Boolean(providers[id]?.configured), missing: providers[id]?.missing || [], from: providers[id]?.from || "" }));
};

const configuredIds = () => mailServiceOptions().filter((o) => o.configured).map((o) => o.id);

/* ---------------- the log ---------------- */

export const openMailLog = (fields) => CaseMailLog.create({ status: "sending", ...fields }).catch((error) => { clog.error("mail_log_failed", errorFields(error)); return null; });

const closeMailLog = (log, set) => (log ? CaseMailLog.updateOne({ _id: log._id }, set).catch((error) => clog.error("mail_log_failed", errorFields(error))) : null);

/* The mail will be tried again at `at` (or never, when null). */
export const markMailRetry = (id, at) => (id ? CaseMailLog.updateOne({ _id: id }, { $set: at ? { status: "retrying", nextTryAt: at } : { status: "failed", nextTryAt: null } }).catch(() => {}) : null);

/** A failed send that never got as far as a log row (the email couldn't even be built). */
export const logBuildFailure = async ({ orderId, to, kind, by, error }) => {
  const reason = String(error?.message || error).slice(0, 300);
  return openMailLog({ orderId, to, kind, by, status: "failed", subject: "(the email could not be built)", error: reason, attempts: [{ at: new Date(), provider: "", ok: false, error: reason, problem: explain(reason, error?.code)?.type }] });
};

/* ---------------- sending ---------------- */

const retryDelays = () => String(process.env.CASES_MAIL_RETRY_MS ?? "1000,3500").split(",").map((n) => Math.max(0, Number(n) || 0));

/** Worth trying again at once: a timeout, a dropped connection, throttling or an outage. A refused message or bad keys are not. */
export const isTransientMailError = (e) =>
  [429, 500, 502, 503, 504].includes(Number(e?.statusCode)) ||
  /ETIMEDOUT|ECONNRESET|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|UND_ERR|fetch failed|timed out|socket hang up/i.test(`${e?.code || ""} ${e?.message || ""}`) ||
  /Throttl|TooManyRequests|ServiceUnavailable|InternalFailure|SlowDown|RequestLimitExceeded|LimitExceeded/i.test(String(e?.code || ""));

/* One service, with a couple of quick tries of its own for the errors that pass by themselves. */
const viaService = async (service, args, log, context) => {
  const delays = retryDelays();
  for (let attempt = 0; ; attempt += 1) {
    const started = Date.now();
    try {
      const info = await deliverMail(...args(service));
      const messageId = String(info?.messageId || info?.message_ids?.[0] || "");
      const provider = info?.provider || service || "platform";
      await closeMailLog(log, { $push: { attempts: { at: new Date(), provider, ok: true, ms: Date.now() - started, messageId } }, $inc: { tries: 1 } });
      return { ...info, provider, messageId, tries: attempt + 1 };
    } catch (error) {
      const problem = explain(error.message, error.code);
      await closeMailLog(log, { $push: { attempts: { at: new Date(), provider: service || "platform", ok: false, error: String(error.message).slice(0, 300), problem: problem?.type, ms: Date.now() - started } }, $inc: { tries: 1 } });
      clog.error("mail_failed", { ...context, provider: service || "platform", attempt: attempt + 1, ms: Date.now() - started, ...errorFields(error), problem: problem?.type });
      if (attempt >= delays.length || !isTransientMailError(error)) throw error;
      await new Promise((r) => setTimeout(r, delays[attempt]));
    }
  }
};

/**
 * Sends one email and records it. Throws the first error when every service refused it (error.logId names the log row).
 * @param {object} p
 * @param {object} p.mail     { to, subject, text, html, options }  options: from, replyTo, attachments
 * @param {object} p.log      the CaseMailLog row opened for this email (or null)
 * @param {string} [p.provider] force this one service (no failover)
 * @param {object} [p.context] fields added to every log line (orderId, kind, ...)
 */
export const deliverCaseMail = async ({ mail, log, provider, context = {} }) => {
  const saved = await savedMailChoice();
  const wanted = provider || saved.provider || envMailProvider();
  const fallback = provider ? false : saved.provider ? saved.fallback : false;
  // "" follows the main mail page (the platform's own choice and failover): one go, with no named service.
  const order = wanted ? [wanted, ...(fallback ? configuredIds().filter((id) => id !== wanted) : [])] : [null];
  const args = (service) => [mail.to, mail.subject, mail.text, mail.html, { ...mail.options, ...(service ? { provider: service } : {}) }];
  const attachments = mail.options?.attachments?.length || 0;
  let first = null;

  for (const [i, service] of order.entries()) {
    const started = Date.now();
    try {
      const info = await viaService(service, args, log, { ...context, to: mail.to, subject: mail.subject });
      await closeMailLog(log, { $set: { status: "sent", provider: info.provider, messageId: info.messageId, sentAt: new Date(), error: "", nextTryAt: null } });
      clog.info("mail_sent", { ...context, to: mail.to, subject: mail.subject, provider: info.provider, messageId: info.messageId, ms: Date.now() - started, attachments, tries: info.tries, ...(i ? { fellBackFrom: order[0], afterError: first?.message } : {}) });
      return info;
    } catch (error) {
      first ||= error;
      if (order[i + 1]) clog.warn("mail_falling_back", { ...context, from: service, to: order[i + 1], afterError: error.message });
    }
  }
  const reason = String(first?.message || "unknown error").slice(0, 300);
  await closeMailLog(log, { $set: { status: "failed", error: reason, provider: order[order.length - 1] || "" } });
  if (first) first.logId = log?._id;
  throw first;
};

/* ---------------- earlier history ---------------- */

/**
 * Copies what each order remembers of its emails (its last 25 sends, kept before there was a mail log) into the log, once.
 * Safe to call from every server: the first to claim it does the work.
 */
export const importOrderMailHistory = async () => {
  try {
    const claimed = await CaseFileSettings.findOneAndUpdate({ key: "main", mailLogImportedAt: { $exists: false } }, { $set: { mailLogImportedAt: new Date() } }, { upsert: true, new: true });
    if (!claimed) return 0;
  } catch (error) {
    if (error?.code === 11000) return 0; // the settings row exists and is already marked: someone did it
    throw error;
  }
  let imported = 0;
  const cursor = CaseOrder.find({ "emailLog.0": { $exists: true } }).select("orderId buyer emailLog").lean().cursor();
  for await (const order of cursor) {
    const rows = (order.emailLog || []).map((e) => ({
      orderId: order.orderId, kind: e.kind || "auto", to: e.to || order.buyer?.email, subject: "Your case is ready | Target Trek Cases",
      status: e.ok ? "sent" : "failed", provider: e.provider || "", messageId: e.messageId || "", tries: 1,
      attempts: [{ at: e.at, provider: e.provider || "", ok: Boolean(e.ok), error: e.error || "", messageId: e.messageId || "" }],
      cases: e.cases || [], attached: e.attached || [], error: e.error || "", by: e.by || "", sentAt: e.ok ? e.at : undefined, createdAt: e.at, updatedAt: e.at,
    }));
    if (rows.length) { await CaseMailLog.insertMany(rows, { ordered: false }); imported += rows.length; }
  }
  clog.info("mail_history_imported", { imported });
  return imported;
};
