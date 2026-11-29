import CaAuditLog from "../../../models/ca/CaAuditLog.js";

export const AUDIT = Object.freeze({
  CREATED: "user.created",
  UPDATED: "user.updated",
  SUSPENDED: "user.suspended",
  BLOCKED: "user.blocked",
  REACTIVATED: "user.reactivated",
  ROLE_CHANGED: "user.role_changed",
  DELETED: "user.deleted",
  RESTORED: "user.restored",
  PURGED: "user.purged",
  SESSIONS_REVOKED: "user.sessions_revoked",
  PASSWORD_RESET_FORCED: "user.password_reset_forced",
  LOGIN_UNLOCKED: "user.login_unlocked",
  GOOGLE_UNLINKED: "user.google_unlinked",
  NOTE_ADDED: "user.note_added",
  NOTE_DELETED: "user.note_deleted",
  EXPORTED: "users.exported",
  CLI_UPSERT: "user.cli_upsert",

  SESSION_CREATED: "session.created",
  SESSION_UPDATED: "session.updated",
  SESSION_PUBLISHED: "session.published",
  SESSION_APPROVED: "session.approved",
  SESSION_REJECTED: "session.rejected",
  SESSION_UNPUBLISHED: "session.unpublished",
  SESSION_REMOVED: "session.removed",
  SESSION_REINSTATED: "session.reinstated",
  SESSION_CANCELLED: "session.cancelled",
  SESSION_DELETED: "session.deleted",
  SESSION_RESTORED: "session.restored",
  SESSION_PURGED: "session.purged",
  SESSION_MEETING_VERIFIED: "session.meeting_verified",
  HOST_ACCESS_UPDATED: "host.access_updated",
  HOST_SESSIONS_TAKEN_DOWN: "host.sessions_taken_down",
  GUIDANCE_SETTINGS_UPDATED: "guidance.settings_updated",

  GUIDE_PROFILE_UPDATED: "guide.profile_updated",
  GUIDE_PROFILE_VERIFIED: "guide.profile_verified",

  BOOKING_CANCELLED: "booking.cancelled",
  BOOKING_REFUND_STARTED: "booking.refund_started",
  BOOKING_REFUND_UPDATED: "booking.refund_updated",
  BOOKING_REFUND_RECORDED: "booking.refund_recorded",
  BOOKING_PAYMENT_CHECKED: "booking.payment_checked",
  BOOKING_EMAIL_RESENT: "booking.email_resent",
  BOOKING_SETTINGS_UPDATED: "booking.settings_updated",
});

/* Called AFTER the action succeeded. A logging problem is reported loudly but does not turn a
   finished action into an error. */
export const recordAudit = async ({ req, action, target = null, session = null, reason = "", changes = null, actorEmail }) => {
  try {
    await CaAuditLog.create({
      action,
      actor: req?.caUser?._id || null,
      actorEmail: actorEmail || req?.caUser?.email || "",
      target: target?._id || null,
      targetEmail: target?.email || "",
      session,
      reason,
      changes,
      ipAddress: req?.ip,
      userAgent: req?.get("user-agent")?.slice(0, 300),
    });
  } catch (error) {
    console.error(`[ca] AUDIT LOG FAILED action=${action} target=${target?._id || "-"}:`, error.message);
  }
};

const maskEmail = (email) => String(email).replace(/^(.).*(@.*)$/, "$1***$2");

/* After permanent erasure: keep WHAT happened, remove the personal data. */
export const maskAuditFor = async (user) => {
  await CaAuditLog.updateMany({ target: user._id }, { $set: { targetEmail: maskEmail(user.email), changes: null, reason: "" } });
  await CaAuditLog.updateMany({ actor: user._id }, { $set: { actorEmail: maskEmail(user.email) } });
};

export const toAuditView = (row) => ({
  id: String(row._id),
  action: row.action,
  actor: row.actor ? String(row.actor) : null,
  actorEmail: row.actorEmail,
  target: row.target ? String(row.target) : null,
  targetEmail: row.targetEmail,
  session: row.session ? String(row.session) : null,
  reason: row.reason,
  changes: row.changes,
  ipAddress: row.ipAddress || null,
  createdAt: row.createdAt,
});
