/* Status and role: suspend, block, reactivate, close, restore, erase. Rules: services/ca/admin/accountActions.js */
import { CA_STATUSES } from "../../../config/ca/roles.js";
import CaUser from "../../../models/ca/CaUser.js";
import CaGuidanceSession from "../../../models/ca/CaGuidanceSession.js";
import CaBooking from "../../../models/ca/CaBooking.js";
import { CaError, handle } from "../../../services/ca/errors.js";
import { clearAttempts } from "../../../services/ca/loginAttempts.js";
import { AUDIT, recordAudit, maskAuditFor } from "../../../services/ca/admin/audit.js";
import { toAdminView } from "../../../services/ca/admin/userQuery.js";
import {
  suspendUser, blockUser, reactivateUser, deleteUser, restoreUser, changeRole, logoutUser,
  findManageableUser, cutAccess,
} from "../../../services/ca/admin/accountActions.js";
import {
  suspendSchema, reasonedActionSchema, liftSchema, roleSchema, purgeSchema, bulkSchema,
} from "./schemas.js";

/* POST /users/:id/<action> -> validate the body, run the action, return the account. */
const action = (schema, run) =>
  handle(async (req, res) => {
    const body = schema.parse(req.body || {});
    res.json({ success: true, user: toAdminView(await run(req, req.params.id, body)) });
  });

export const suspend = action(suspendSchema, suspendUser);
export const block = action(reasonedActionSchema, blockUser);
export const reactivate = action(liftSchema, reactivateUser);
export const remove = action(reasonedActionSchema, deleteUser);
export const restore = action(liftSchema, restoreUser);
export const setRole = action(roleSchema, changeRole);

/*
  Permanent erasure (for example a data-deletion request). Two steps on purpose: close the account
  first, then erase it and type its email to confirm. This cannot be undone.
  The person's guidance sessions are erased with them.
*/
export const purge = handle(async (req, res) => {
  const user = await findManageableUser(req);
  const { confirmEmail, reason } = purgeSchema.parse(req.body || {});

  if (user.status !== CA_STATUSES.DELETED) {
    throw new CaError(409, "INVALID_STATE", "Close the account first, then erase it.");
  }
  if (confirmEmail !== user.email) {
    throw new CaError(400, "CONFIRMATION_MISMATCH", "The email does not match this account.");
  }

  // Money records must stay readable: a host with paid or upcoming bookings cannot be erased.
  const keeps = await CaBooking.exists({ host: user._id, $or: [{ "payment.paidAt": { $ne: null } }, { status: "confirmed" }] });
  if (keeps) throw new CaError(409, "HAS_BOOKINGS", "This account has hosted paid or confirmed bookings, so it cannot be erased. Keep it closed instead.");

  const result = await CaUser.deleteOne({ _id: user._id, status: CA_STATUSES.DELETED });
  if (!result.deletedCount) throw new CaError(409, "CONFLICT", "This account was just changed. Please reload and try again.");

  await Promise.all([
    cutAccess(user._id),
    clearAttempts(user.email).catch(() => {}),
    CaGuidanceSession.deleteMany({ host: user._id }),
  ]);
  // Notes other people wrote keep their text, without the erased person's name.
  await CaUser.updateMany(
    { "adminNotes.by": user._id },
    { $set: { "adminNotes.$[mine].byName": "Erased account" } },
    { arrayFilters: [{ "mine.by": user._id }] }
  );
  await maskAuditFor(user);
  await recordAudit({ req, action: AUDIT.PURGED, target: { _id: user._id, email: "" }, reason });

  res.json({ success: true, message: "The account was permanently erased." });
});

/* One at a time, with the same rules as the single actions. One failure does not stop the rest. */
export const bulk = handle(async (req, res) => {
  const { action: name, userIds, days, reason, notify } = bulkSchema.parse(req.body || {});
  const until = days ? new Date(Date.now() + days * 86400000) : null;
  const runners = {
    suspend: (id) => suspendUser(req, id, { until, reason, notify }),
    block: (id) => blockUser(req, id, { reason, notify }),
    reactivate: (id) => reactivateUser(req, id, { reason, notify }),
    logout: (id) => logoutUser(req, id, { reason }),
  };

  const results = [];
  for (const id of userIds) {
    try {
      await runners[name](id);
      results.push({ id, ok: true });
    } catch (error) {
      if (!(error instanceof CaError)) console.error("[ca] bulk action:", error);
      results.push({
        id,
        ok: false,
        code: error.code && error instanceof CaError ? error.code : "SERVER_ERROR",
        message: error instanceof CaError ? error.message : "Something went wrong.",
      });
    }
  }

  const succeeded = results.filter((r) => r.ok).length;
  res.json({ success: true, succeeded, failed: results.length - succeeded, results });
});
