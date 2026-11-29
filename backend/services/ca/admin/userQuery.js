import { CA_STATUSES } from "../../../config/ca/roles.js";

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/* "active" and "suspended" must follow the suspension end date, not just the stored value. */
export const statusFilter = (status, now = new Date()) => {
  if (status === CA_STATUSES.ACTIVE) {
    return { $or: [{ status: CA_STATUSES.ACTIVE }, { status: CA_STATUSES.SUSPENDED, suspendedUntil: { $lte: now } }] };
  }
  if (status === CA_STATUSES.SUSPENDED) return { status, suspendedUntil: { $gt: now } };
  return { status };
};

const DAY_MS = 86400000;

export const buildUserFilter = ({ search, role, status, signupMethod, googleLinked, createdFrom, createdTo, neverLoggedIn }) => {
  const all = [];
  // Closed accounts only appear when asked for.
  all.push(status ? statusFilter(status) : { status: { $ne: CA_STATUSES.DELETED } });
  if (role) all.push({ role });
  if (signupMethod) all.push({ signupMethod });
  if (googleLinked !== undefined) all.push({ googleId: googleLinked ? { $ne: null } : null });
  if (neverLoggedIn !== undefined) all.push({ lastLoginAt: neverLoggedIn ? null : { $ne: null } });
  if (createdFrom) all.push({ createdAt: { $gte: createdFrom.date } });
  if (createdTo) {
    // "2026-11-28" includes that whole day (UTC).
    all.push({ createdAt: createdTo.dayOnly ? { $lt: new Date(createdTo.date.getTime() + DAY_MS) } : { $lte: createdTo.date } });
  }
  if (search) {
    const pattern = new RegExp(escapeRegex(search), "i");
    all.push({ $or: [{ name: pattern }, { email: pattern }, { mobile: pattern }] });
  }
  return { $and: all };
};

export const SORTS = Object.freeze({
  newest: { createdAt: -1, _id: -1 },
  oldest: { createdAt: 1, _id: 1 },
  name: { name: 1, _id: 1 },
  "-name": { name: -1, _id: -1 },
  email: { email: 1 },
  "-email": { email: -1 },
  recentLogin: { lastLoginAt: -1, _id: -1 },
});

/* What admins see: the safe user plus the admin-only fields. */
export const toAdminView = (user) => {
  const safe = user.toSafeObject();
  const suspended = safe.status === CA_STATUSES.SUSPENDED;
  return {
    ...safe,
    signupMethod: user.signupMethod,
    statusReason: safe.status === CA_STATUSES.ACTIVE ? "" : user.statusReason,
    statusChangedAt: user.statusChangedAt,
    suspendedUntil: suspended ? user.suspendedUntil : null,
    updatedAt: user.updatedAt,
  };
};
