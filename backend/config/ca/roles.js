/*
  CA ROLE REGISTRY: the ONLY place roles are defined.

  Everyone signs up the same way and gets CA_DEFAULT_ROLE. Only an admin can change a role
  (PATCH /api/ca/admin/users/:id/role); the sign-up API ignores any role sent to it.

  TO ADD A ROLE, add one entry to CA_ROLES below. Validation, the database, the admin role list
  and the admin user filters all read this file.

  Each role:
    label        name shown to people
    description  one line, for the admin screens
    allowGoogle  true = may sign in with Google. Keep false for powerful roles.
    refreshDays  how long a login lasts without being used
    permissions  what the role may do. Routes check permissions, never role names,
                 so a new role needs no route changes.

  Never rename a role key once accounts use it (change `label` instead).
*/

export const CA_PERMISSIONS = Object.freeze({
  // Accounts
  USERS_READ: "users:read",
  USERS_MANAGE: "users:manage", // create, edit, suspend, block, sessions, notes
  USERS_ASSIGN_ROLE: "users:assign-role", // can make admins: give this out very carefully
  USERS_DELETE: "users:delete", // close, restore and permanently erase accounts
  USERS_EXPORT: "users:export", // download personal data in bulk
  AUDIT_READ: "audit:read", // see who did what

  // Guidance sessions (their APIs come in a later step)
  SESSIONS_MANAGE_OWN: "sessions:manage-own",
  SESSIONS_MANAGE_ANY: "sessions:manage-any",

  // Bookings
  BOOKINGS_MANAGE: "bookings:manage", // see every booking, cancel, resend emails, booking rules
  BOOKINGS_REFUND: "bookings:refund", // move money: start and record refunds
});

const defineRole = (role) =>
  Object.freeze({
    // Safe defaults: a half-filled new role gets the least access.
    description: "",
    allowGoogle: false,
    refreshDays: 7,
    ...role,
    permissions: Object.freeze([...(role.permissions || [])]),
  });

export const CA_ROLES = Object.freeze({
  user: defineRole({
    label: "Member",
    description: "A normal account. Every new sign-up starts here.",
    allowGoogle: true,
    refreshDays: 30,
    permissions: [],
  }),

  partner: defineRole({
    label: "Partner",
    description: "Lists and runs their own CA guidance sessions.",
    allowGoogle: true,
    refreshDays: 30,
    permissions: [CA_PERMISSIONS.SESSIONS_MANAGE_OWN],
  }),

  admin: defineRole({
    label: "Admin",
    description: "Manages accounts, roles and every guidance session.",
    allowGoogle: false,
    refreshDays: 7,
    permissions: Object.values(CA_PERMISSIONS),
  }),
});

export const CA_DEFAULT_ROLE = "user";

// A mistake here would give powers to everyone who signs up, so refuse to start.
if (!CA_ROLES[CA_DEFAULT_ROLE] || CA_ROLES[CA_DEFAULT_ROLE].permissions.length) {
  throw new Error("CA_DEFAULT_ROLE must exist in CA_ROLES and have no permissions");
}

export const CA_ROLE_KEYS = Object.freeze(Object.keys(CA_ROLES));

export const CA_STATUSES = Object.freeze({
  ACTIVE: "active",
  SUSPENDED: "suspended", // cannot log in until `suspendedUntil`, then works again by itself
  BLOCKED: "blocked", // cannot log in until an admin reactivates it
  DELETED: "deleted", // closed by an admin; can be restored or permanently erased
});

/* Own-property check, so "constructor" or "__proto__" is never treated as a role. */
export const getRole = (key) => (Object.hasOwn(CA_ROLES, key) ? CA_ROLES[key] : null);

/* The status that applies right now: a suspension that has run out counts as active.
   No background job is needed to lift it. */
export const effectiveStatus = (user, now = Date.now()) =>
  user?.status === CA_STATUSES.SUSPENDED && !(new Date(user.suspendedUntil).getTime() > now)
    ? CA_STATUSES.ACTIVE
    : user?.status;

/* What this account can do right now. Only ACTIVE accounts can do anything. */
export const permissionsFor = (user) =>
  effectiveStatus(user) === CA_STATUSES.ACTIVE ? [...(getRole(user.role)?.permissions || [])] : [];

export const can = (user, permission) => permissionsFor(user).includes(permission);

/* A staff role can see or change other accounts. Managing such an account needs users:assign-role,
   so a limited support role can never suspend or block an admin. */
export const isStaffRole = (key) =>
  Boolean(getRole(key)?.permissions.some((p) => p.startsWith("users:") || p === CA_PERMISSIONS.AUDIT_READ));
