import crypto from "node:crypto";
import CaseFile from "../../models/caseFiles/CaseFile.js";
import CaseOrder, { itemsOf, isPhysical } from "../../models/caseFiles/CaseOrder.js";
import { FRONTEND_URL, getPublicSiteUrl } from "../../config/urls.js";
import { verifyPayment, paymentStatus } from "../payments/index.js";
import { sendCaseOrderMail } from "./orderMail.js";
import { sendShippingMail } from "./shippingMail.js";
import { PRODUCT } from "./gateway.js";
import { sendCasePurchase } from "./metaPurchase.js";
import { importOrderMailHistory, logBuildFailure, markMailRetry } from "./mailService.js";
import { resumeMigrations } from "./migration.js";
import { clog, errorFields } from "./logger.js";

/* ---------- the buyer's private link: derived, so it can be re-sent but is never stored ---------- */
export const accessToken = (order) =>
  crypto.createHmac("sha256", process.env.JWT_SECRET).update(`case-file:${order.orderId}:${order.accessNonce}`).digest("hex");

export const tokenMatches = (order, token) => {
  const given = Buffer.from(String(token || ""));
  const real = Buffer.from(accessToken(order));
  return given.length === real.length && crypto.timingSafeEqual(given, real);
};

export const orderLink = (order) => `${FRONTEND_URL}/cases/order/${encodeURIComponent(order.orderId)}?token=${accessToken(order)}`;

/* The link inside an email always uses the live website, even when this server runs on a developer's machine. */
export const orderEmailLink = (order) => `${getPublicSiteUrl()}/cases/order/${encodeURIComponent(order.orderId)}?token=${accessToken(order)}`;

/* Where a physical order's buyer adds the delivery address, and where anyone can check an order's progress. */
export const addressLink = (order) => `${orderEmailLink(order)}&step=address`;
export const trackLink = (order) => `${getPublicSiteUrl()}/cases/track?order=${encodeURIComponent(order.orderId)}`;

/* ---------- email ---------- */
const EMAIL_MAX_ATTEMPTS = 8;
const EMAIL_CLAIM_MS = 3 * 60 * 1000; // longer than a send can take, including trying other providers
const EMAIL_WAIT_MS = 15000; // a send with the PDFs attached takes longer than a link-only one
/* 2, 4, 8 ... minutes between automatic tries: about four hours in all, enough to ride out an outage. */
const retryDelayMs = (attempt) => Math.min(6 * 60, 2 ** attempt) * 60 * 1000;

const logEntry = (order, kind, by, extra) => ({ at: new Date(), kind, to: order.buyer.email, by: by || "", cases: [], attached: [], provider: "", messageId: "", error: "", ...extra });
const pushLog = (id, entry) => ({ updateOne: { filter: { _id: id }, update: { $push: { emailLog: { $each: [entry], $slice: -25 } } } } });

/**
 * Sends the download email once. Never throws.
 * `force` is the admin's "send again". With force an admin can also choose the cases, attach the PDFs, add a note or change who gets it.
 * @returns {Promise<false|{ok:true,provider:string,messageId:string,attached:string[],skipped:string,to:string}|{ok:false,error:string}>} false: another send is already under way, or the order can not be mailed
 */
export const deliverOrderEmail = async (orderDocId, { force = false, caseIds, attachFiles = false, note = "", to, by = "", provider, kind: asKind } = {}) => {
  const now = new Date();
  // The claim stops the webhook, the browser and the sweeper from each sending one.
  const filter = { _id: orderDocId, status: "PAID", blocked: false, $and: [{ $or: [{ emailClaimedAt: null }, { emailClaimedAt: { $lt: new Date(now - EMAIL_CLAIM_MS) } }] }] };
  if (!force) {
    Object.assign(filter, { emailSentAt: null, emailAttempts: { $lt: EMAIL_MAX_ATTEMPTS } });
    filter.$and.push({ $or: [{ emailNextTryAt: null }, { emailNextTryAt: { $lte: now } }] });
  }
  const order = await CaseOrder.findOneAndUpdate(filter, { $set: { emailClaimedAt: now }, $inc: { emailAttempts: force ? 0 : 1 } }, { new: true });
  if (!order) return false;
  const kind = asKind || (force ? "admin" : "auto");
  try {
    // The mail after a payment always carries the PDFs (the buyer paid for them); only an admin's own send chooses.
    // A home-delivery order is mailed "payment received: add your address to confirm" instead of the download mail.
    const sent = !force && isPhysical(order)
      ? await sendShippingMail({ order, kind: "payment", link: orderEmailLink(order), addressLink: addressLink(order), trackLink: trackLink(order) })
      : await sendCaseOrderMail({
          order, link: orderEmailLink(order), to, caseIds, note, resend: force, kind, by, provider,
          attachFiles: force ? attachFiles : true,
          mustAttach: !force && order.emailAttempts < EMAIL_MAX_ATTEMPTS, // the last automatic try sends the link alone rather than nothing
        });
    await CaseOrder.bulkWrite([
      { updateOne: { filter: { _id: order._id }, update: { $set: { emailSentAt: new Date(), emailProvider: sent.provider, emailMessageId: sent.messageId, emailError: "", emailClaimedAt: null, emailNextTryAt: null } } } },
      pushLog(order._id, logEntry(order, kind, by, { ok: true, to: sent.to, provider: sent.provider, messageId: sent.messageId, cases: sent.titles, attached: sent.attached })),
    ]);
    clog.info("order_mail_done", { orderId: order.orderId, kind, provider: sent.provider, messageId: sent.messageId, attached: sent.attached.length, attempt: order.emailAttempts, ...(sent.skipped ? { skipped: sent.skipped } : {}) });
    console.log(`[case-files] email for ${order.orderId} accepted${sent.provider ? ` by ${sent.provider}` : ""}${sent.messageId ? ` (${sent.messageId})` : ""}${sent.tries > 1 ? ` after ${sent.tries} tries` : ""}`);
    return { ok: true, ...sent };
  } catch (error) {
    console.error(`[case-files] email for ${order.orderId} FAILED (attempt ${order.emailAttempts} of ${EMAIL_MAX_ATTEMPTS}):`, error.message);
    const reason = String(error.message).slice(0, 300);
    const retryAt = new Date(Date.now() + retryDelayMs(order.emailAttempts));
    const willRetry = !force && order.emailAttempts < EMAIL_MAX_ATTEMPTS;
    if (!error.logId) await logBuildFailure({ orderId: order.orderId, to: to || order.buyer.email, kind, by, error });
    await markMailRetry(error.logId, willRetry ? retryAt : null);
    clog[willRetry ? "warn" : "error"](willRetry ? "order_mail_retry" : "order_mail_gave_up", { orderId: order.orderId, kind, attempt: order.emailAttempts, ...(willRetry ? { nextTryAt: retryAt.toISOString() } : {}), ...errorFields(error) });
    // An admin's extra send must not make an order that was already delivered look broken, or restart its automatic tries.
    const state = force && order.emailSentAt ? { emailClaimedAt: null } : { emailError: reason, emailClaimedAt: null, emailNextTryAt: retryAt };
    await CaseOrder.bulkWrite([
      { updateOne: { filter: { _id: order._id }, update: { $set: state } } },
      pushLog(order._id, logEntry(order, kind, by, { ok: false, to: to || order.buyer.email, error: reason })),
    ]).catch(() => {});
    return { ok: false, error: reason };
  }
};

/*
  Wait a few seconds for the email before answering. A server that is paused between requests (Cloud Run) may
  never finish work left running after the answer. A slow provider carries on, and the sweeper is the backstop.
*/
const sendWithoutHoldingUp = (orderDocId) => {
  let timer;
  const limit = new Promise((resolve) => {
    timer = setTimeout(resolve, EMAIL_WAIT_MS);
  });
  return Promise.race([deliverOrderEmail(orderDocId).catch((e) => console.error("[case-files] email:", e.message)), limit]).finally(() => clearTimeout(timer));
};

/* ---------- settle ---------- */
const markPaid = async (order, result) => {
  // Only the first caller gets the document back, so counting and mailing happen exactly once.
  const paid = await CaseOrder.findOneAndUpdate(
    { _id: order._id, status: { $ne: "PAID" } },
    { $set: { status: "PAID", paidAt: new Date(), paymentId: result.paymentId || "", method: result.method || "", failureReason: "" } },
    { new: true }
  );
  if (!paid) return CaseOrder.findById(order._id);
  await CaseFile.updateMany({ _id: { $in: itemsOf(paid).map((i) => i.caseId) } }, { $inc: { salesCount: 1 } });
  clog.info("payment_paid", { orderId: paid.orderId, gateway: paid.gateway, mode: paid.mode, method: result.method, amountPaise: paid.amountPaise, cases: itemsOf(paid).length, email: paid.buyer?.email });
  void sendCasePurchase(paid); // Meta Conversions API (Meta-ad sales only); never awaited, never throws
  await sendWithoutHoldingUp(paid._id);
  return paid;
};

const markFailed = async (order, reason) => {
  await CaseOrder.updateOne({ _id: order._id, status: { $ne: "PAID" } }, { $set: { status: "FAILED", failureReason: reason || "PAYMENT_FAILED" } });
  clog.warn("payment_failed", { orderId: order.orderId, gateway: order.gateway, reason: reason || "PAYMENT_FAILED" });
  return CaseOrder.findById(order._id);
};

/**
 * Ask the gateway what really happened and record it. Safe to call any number of times, from anywhere.
 * A FAILED order can still become PAID (the buyer may retry inside the same checkout).
 * @returns {{ order, progress?: "processing"|"none" }}
 */
export const reconcileOrder = async (order, { proof } = {}) => {
  if (order.status === "PAID" || !order.gatewayOrderId) return { order };
  const ask = (withProof) =>
    verifyPayment({ product: PRODUCT, gateway: order.gateway, mode: order.mode, gatewayOrderId: order.gatewayOrderId, expectedAmountPaise: order.amountPaise, proof: withProof });

  let result = await ask(proof);
  // A bad proof from a browser says nothing about the money: ask the gateway directly.
  if (proof && ["SIGNATURE_MISMATCH", "ORDER_MISMATCH"].includes(result.reason)) result = await ask(undefined);
  await CaseOrder.updateOne({ _id: order._id }, { $set: { lastCheckedAt: new Date() } });

  if (result.status === "paid") {
    if (result.currency && result.currency !== order.currency) return { order: await markFailed(order, "CURRENCY_MISMATCH") };
    return { order: await markPaid(order, result) };
  }
  if (result.status === "failed") return { order: await markFailed(order, result.reason) };
  return { order, progress: result.progress || "none" };
};

/* ---------- background: payments whose buyer never came back, and emails that didn't go ---------- */
export const sweepCaseOrders = async () => {
  const now = Date.now();
  await resumeMigrations().catch((e) => clog.error("migration_resume_failed", errorFields(e))); // a file move another server stopped halfway
  const modes = paymentStatus(PRODUCT).gateways.filter((g) => g.configured);
  if (!modes.length) return;
  // Only orders this server's keys belong to. (A test-key machine must never touch, or email about, live orders.)
  const mine = modes.map((g) => ({ gateway: g.id, mode: g.mode }));

  const open = await CaseOrder.find({
    $and: [{ $or: mine }, { $or: [{ lastCheckedAt: null }, { lastCheckedAt: { $lt: new Date(now - 15 * 60 * 1000) } }] }],
    status: { $ne: "PAID" },
    gatewayOrderId: { $ne: "" },
    createdAt: { $gt: new Date(now - 24 * 60 * 60 * 1000), $lt: new Date(now - 3 * 60 * 1000) },
  }).sort({ lastCheckedAt: 1 }).limit(20);
  for (const order of open) {
    await reconcileOrder(order).catch((e) => { console.error(`[case-files] check ${order.orderId}:`, e.message); clog.error("payment_check_failed", { orderId: order.orderId, ...errorFields(e) }); });
  }

  const unsent = await CaseOrder.find({
    $and: [{ $or: mine }, { $or: [{ emailNextTryAt: null }, { emailNextTryAt: { $lte: new Date() } }] }],
    status: "PAID", blocked: false, emailSentAt: null, emailAttempts: { $lt: EMAIL_MAX_ATTEMPTS },
  }).sort({ emailNextTryAt: 1 }).select("_id").limit(20);
  for (const order of unsent) await deliverOrderEmail(order._id);
};

export const startCaseOrderJobs = () => {
  setTimeout(() => importOrderMailHistory().catch((e) => clog.error("mail_history_import_failed", errorFields(e))), 60 * 1000).unref();
  const run = () => sweepCaseOrders().catch((e) => console.error("[case-files] sweep failed:", e.message));
  setTimeout(run, 90 * 1000).unref();
  setInterval(run, 5 * 60 * 1000).unref();
};
