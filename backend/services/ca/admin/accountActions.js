/*
  Every change an admin makes to an account's status or role goes through here, so single and bulk
  actions follow exactly the same rules.
*/
import mongoose from "mongoose";

import { CA_PERMISSIONS, CA_STATUSES, can, effectiveStatus, getRole, isStaffRole } from "../../../config/ca/roles.js";
import CaUser from "../../../models/ca/CaUser.js";
import CaOtp from "../../../models/ca/CaOtp.js";
import { CaError } from "../errors.js";
import { endAllSessions } from "../sessionService.js";
import { sendCaMail, accountStatusMessage, roleChangedMessage } from "../mail.js";
import { AUDIT, recordAudit } from "./audit.js";

const { ACTIVE, SUSPENDED, BLOCKED, DELETED } = CA_STATUSES;

export const findUser = async (id, select) => {
  if (!mongoose.isValidObjectId(id)) throw new CaError(400, "INVALID_ID", "Invalid identifier");
  const query = CaUser.findById(id);
  const user = await (select ? query.select(select) : query);
  if (!user) throw new CaError(404, "USER_NOT_FOUND", "User not found.");
  return user;
};

/*
  The guard for every change to another account:
    - nobody changes their own account here (so the last admin cannot lock everyone out)
    - staff accounts need users:assign-role (a limited support role cannot touch admins)
*/
export const findManageableUser = async (req, id = req.params.id, select) => {
  const user = await findUser(id, select);
  if (String(user._id) === String(req.caUser._id)) {
    throw new CaError(400, "SELF_CHANGE", "You cannot do this to your own account.");
  }
  if ((isStaffRole(user.role) || !getRole(user.role)) && !can(req.caUser, CA_PERMISSIONS.USERS_ASSIGN_ROLE)) {
    throw new CaError(403, "FORBIDDEN_TARGET", "You are not allowed to manage this account.");
  }
  return user;
};

export const assertNotDeleted = (user) => {
  if (user.status === DELETED) {
    throw new CaError(409, "INVALID_STATE", "This account is closed. Restore it first.");
  }
};

/* Sign the account out everywhere: logins and pending codes. */
export const cutAccess = (userId) => Promise.all([endAllSessions(userId), CaOtp.deleteMany({ user: userId })]);

/* A mail failure must not undo a finished action. */
const notifyInBackground = (user, message) =>
  sendCaMail(user.email, message).catch((error) => console.error("[ca] admin notice email failed:", error.message));

/*
  Save a change only if the account is still as we read it, so two admins acting at once cannot
  silently overwrite each other.
*/
export const applyIfUnchanged = async (before, set, { signOut }) => {
  const user = await CaUser.findOneAndUpdate(
    { _id: before._id, status: before.status, role: before.role, authVersion: before.authVersion },
    {
      $set: { ...set, ...(signOut ? { trustedDevices: [] } : {}) },
      ...(signOut ? { $inc: { authVersion: 1 } } : {}),
    },
    { new: true }
  );
  if (!user) throw new CaError(409, "CONFLICT", "This account was just changed. Please reload and try again.");
  if (signOut) await cutAccess(user._id);
  return user;
};

const changeStatus = async ({ req, before, status, reason, notify, action, suspendedUntil = null }) => {
  const signOut = status !== ACTIVE;
  const user = await applyIfUnchanged(
    before,
    { status, suspendedUntil, statusReason: reason, statusChangedAt: new Date(), statusChangedBy: req.caUser._id },
    { signOut }
  );

  await recordAudit({
    req, action, target: user, reason,
    changes: { status: { from: effectiveStatus(before), to: status }, ...(suspendedUntil ? { suspendedUntil } : {}) },
  });
  if (notify) notifyInBackground(user, accountStatusMessage({ name: user.name, status, until: suspendedUntil }));
  return user;
};

/* Suspend (or change the end of a running suspension). */
export const suspendUser = async (req, id, { until, reason, notify }) => {
  const before = await findManageableUser(req, id);
  assertNotDeleted(before);
  return changeStatus({ req, before, status: SUSPENDED, suspendedUntil: until, reason, notify, action: AUDIT.SUSPENDED });
};

export const blockUser = async (req, id, { reason, notify }) => {
  const before = await findManageableUser(req, id);
  assertNotDeleted(before);
  if (before.status === BLOCKED) return before;
  return changeStatus({ req, before, status: BLOCKED, reason, notify, action: AUDIT.BLOCKED });
};

/* Lift a suspension or a block. */
export const reactivateUser = async (req, id, { reason, notify }) => {
  const before = await findManageableUser(req, id);
  assertNotDeleted(before);
  if (effectiveStatus(before) === ACTIVE) return before;
  return changeStatus({ req, before, status: ACTIVE, reason, notify, action: AUDIT.REACTIVATED });
};

/* Close the account. The data is kept so it can be restored. */
export const deleteUser = async (req, id, { reason, notify }) => {
  const before = await findManageableUser(req, id);
  if (before.status === DELETED) return before;
  return changeStatus({ req, before, status: DELETED, reason, notify, action: AUDIT.DELETED });
};

export const restoreUser = async (req, id, { reason, notify }) => {
  const before = await findManageableUser(req, id);
  if (before.status !== DELETED) throw new CaError(409, "INVALID_STATE", "Only a closed account can be restored.");
  return changeStatus({ req, before, status: ACTIVE, reason, notify, action: AUDIT.RESTORED });
};

/* The account is signed out everywhere, so the new role's login rules apply from its next login. */
export const changeRole = async (req, id, { role, reason }) => {
  const before = await findManageableUser(req, id);
  assertNotDeleted(before);
  if (before.role === role) return before;

  const user = await applyIfUnchanged(before, { role }, { signOut: true });
  await recordAudit({ req, action: AUDIT.ROLE_CHANGED, target: user, reason, changes: { role: { from: before.role, to: role } } });
  notifyInBackground(user, roleChangedMessage({ name: user.name, roleLabel: getRole(role).label }));
  return user;
};

export const logoutUser = async (req, id, { reason = "" } = {}) => {
  const user = await findManageableUser(req, id);
  // Bumping authVersion also cuts off a login that is happening at this very moment.
  const updated = await applyIfUnchanged(user, {}, { signOut: true });
  await recordAudit({ req, action: AUDIT.SESSIONS_REVOKED, target: updated, reason });
  return updated;
};
