/*
  WHAT MAY THIS ACCOUNT DO? The one place that answers it. Layers, all of which must pass:
    1. the role has sessions:manage-own            (config/ca/roles.js)
    2. an admin has not switched hosting off       (user.hosting.canCreate)
    3. the platform switch is on                   (settings.creationEnabled)
    4. the host is under the open-session limit
  Accounts with sessions:manage-any (session admins) skip 2 to 4 and need no review.
*/
import { CA_PERMISSIONS, CA_ROLE_KEYS, CA_ROLES, can } from "../../../config/ca/roles.js";
import { FIELD_LIMITS, GUIDANCE_STATUS as S } from "../../../config/ca/guidance.js";
import CaGuidanceSession from "../../../models/ca/CaGuidanceSession.js";
import { CaError } from "../errors.js";
import { hasGuideProfile } from "../guide.js";

export const isSessionAdmin = (user) => can(user, CA_PERMISSIONS.SESSIONS_MANAGE_ANY);

export const HOST_ROLE_KEYS = CA_ROLE_KEYS.filter((key) =>
  CA_ROLES[key].permissions.includes(CA_PERMISSIONS.SESSIONS_MANAGE_OWN)
);

/* Sessions that count against the limit: anything that is or could still become public. */
export const countOpenSessions = (hostId, now = new Date()) =>
  CaGuidanceSession.countDocuments({
    host: hostId,
    deletedAt: null,
    $or: [
      { status: { $in: [S.DRAFT, S.REJECTED, S.PENDING] } },
      { status: S.PUBLISHED, endsAt: { $gt: now } },
    ],
  });

export const getHostingRules = (user, settings) => {
  const hasPermission = can(user, CA_PERMISSIONS.SESSIONS_MANAGE_OWN);
  const admin = isSessionAdmin(user);
  const own = user.hosting || {};
  return {
    hasPermission,
    isSessionAdmin: admin,
    disabledByAdmin: !admin && own.canCreate === false,
    creationPaused: !admin && !settings.creationEnabled,
    profileMissing: !hasGuideProfile(user),
    requiresReview: admin ? false : own.requiresReview ?? settings.requireReview,
    allowPaid: admin ? true : own.allowPaid ?? settings.allowPaid,
    maxPriceInr: settings.maxPriceInr,
    maxOpenSessions: admin ? null : own.maxOpenSessions ?? settings.maxOpenSessions,
  };
};

const BLOCKERS = {
  NO_PERMISSION: "Your account cannot host sessions. Ask an admin to give you hosting access.",
  HOSTING_DISABLED: "An admin has turned off hosting for your account.",
  CREATION_PAUSED: "Creating sessions is paused for now.",
  PROFILE_REQUIRED: "Add your CA record (results and number of attempts) before creating sessions.",
  LIMIT_REACHED: "You have reached your limit of open sessions. Finish, cancel or delete one first.",
};
const blocker = (code) => ({ code, message: BLOCKERS[code] });
const refuse = (code) => new CaError(403, code, BLOCKERS[code]);

/* For the "can I create?" screen: every reason at once. */
export const describeHosting = async (user, settings) => {
  const rules = getHostingRules(user, settings);
  const openSessions = rules.hasPermission ? await countOpenSessions(user._id) : 0;
  const blockers = [];
  if (!rules.hasPermission) blockers.push(blocker("NO_PERMISSION"));
  else {
    if (rules.disabledByAdmin) blockers.push(blocker("HOSTING_DISABLED"));
    if (rules.creationPaused) blockers.push(blocker("CREATION_PAUSED"));
    if (rules.profileMissing) blockers.push(blocker("PROFILE_REQUIRED"));
    if (rules.maxOpenSessions !== null && openSessions >= rules.maxOpenSessions) blockers.push(blocker("LIMIT_REACHED"));
  }
  return {
    canCreate: blockers.length === 0,
    blockers,
    requiresReview: rules.requiresReview,
    allowPaid: rules.allowPaid,
    maxPriceInr: rules.maxPriceInr,
    maxOpenSessions: rules.maxOpenSessions,
    openSessions,
    maxPerBatch: FIELD_LIMITS.maxBatchSize,
    remaining: rules.maxOpenSessions === null ? null : Math.max(0, rules.maxOpenSessions - openSessions),
  };
};

/* Changing existing sessions: stops when hosting is switched off for this account. */
export const assertMayEdit = (rules) => {
  if (!rules.hasPermission) throw refuse("NO_PERMISSION");
  if (rules.disabledByAdmin) throw refuse("HOSTING_DISABLED");
};

/* Putting something new forward: create, submit, duplicate. */
export const assertMayOffer = (rules) => {
  assertMayEdit(rules);
  if (rules.creationPaused) throw refuse("CREATION_PAUSED");
  if (rules.profileMissing) throw refuse("PROFILE_REQUIRED");
};

export const assertUnderLimit = async (rules, hostId) => {
  if (rules.maxOpenSessions !== null && (await countOpenSessions(hostId)) >= rules.maxOpenSessions) {
    throw refuse("LIMIT_REACHED");
  }
};

export const assertPriceAllowed = (rules, priceInr) => {
  if (priceInr <= 0 || rules.isSessionAdmin) return;
  const fail = (code, message) => {
    throw new CaError(403, code, message, { issues: [{ path: "priceInr", message }] });
  };
  if (!rules.allowPaid) fail("PAID_NOT_ALLOWED", "Your account can only offer free sessions.");
  if (priceInr > rules.maxPriceInr) fail("PRICE_TOO_HIGH", `The highest price allowed is ₹${rules.maxPriceInr}.`);
};
