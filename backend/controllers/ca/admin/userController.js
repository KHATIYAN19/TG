/* Reading, creating and editing accounts. */
import { CA_DEFAULT_ROLE, CA_PERMISSIONS, CA_ROLE_KEYS, CA_STATUSES, can, getRole } from "../../../config/ca/roles.js";
import { caNeedsLoginOtp } from "../../../config/ca/auth.js";
import CaUser from "../../../models/ca/CaUser.js";
import CaSession from "../../../models/ca/CaSession.js";
import CaAuditLog from "../../../models/ca/CaAuditLog.js";
import { hashPassword, randomToken } from "../../../utils/authUtils.js";
import { mobileProblem } from "../../../utils/phone.js";
import { CaError, handle } from "../../../services/ca/errors.js";
import { sendCaMail, invitedMessage } from "../../../services/ca/mail.js";
import { getLockState } from "../../../services/ca/loginAttempts.js";
import { AUDIT, recordAudit, toAuditView } from "../../../services/ca/admin/audit.js";
import { SORTS, buildUserFilter, statusFilter, toAdminView } from "../../../services/ca/admin/userQuery.js";
import { countSessionsByHost, totalOf } from "../../../services/ca/guidance/queries.js";
import { findUser, findManageableUser, assertNotDeleted } from "../../../services/ca/admin/accountActions.js";
import { listUsersSchema, exportUsersSchema, createUserSchema, updateUserSchema } from "./schemas.js";

const EXPORT_LIMIT = 5000;

/* ---------- dashboard numbers ---------- */
export const getStats = handle(async (req, res) => {
  const now = new Date();
  const since = (days) => new Date(now.getTime() - days * 86400000);
  const open = { status: { $ne: CA_STATUSES.DELETED } };
  const count = (filter) => CaUser.countDocuments(filter);
  const statuses = Object.values(CA_STATUSES);

  const [statusCounts, roleRows, total, new7, new30, loggedIn30, googleLinked, activeSessions] = await Promise.all([
    Promise.all(statuses.map((s) => count(statusFilter(s, now)))),
    CaUser.aggregate([{ $match: open }, { $group: { _id: "$role", count: { $sum: 1 } } }]),
    count(open),
    count({ ...open, createdAt: { $gte: since(7) } }),
    count({ ...open, createdAt: { $gte: since(30) } }),
    count({ ...open, lastLoginAt: { $gte: since(30) } }),
    count({ ...open, googleId: { $ne: null } }),
    CaSession.countDocuments({ expiresAt: { $gt: now } }),
  ]);

  const byRole = Object.fromEntries(CA_ROLE_KEYS.map((key) => [key, 0]));
  for (const row of roleRows) byRole[row._id] = row.count;

  res.json({
    success: true,
    stats: {
      total, // closed accounts are not counted
      byStatus: Object.fromEntries(statuses.map((s, i) => [s, statusCounts[i]])),
      byRole,
      newLast7Days: new7,
      newLast30Days: new30,
      loggedInLast30Days: loggedIn30,
      googleLinked,
      activeSessions,
    },
  });
});

/* ---------- list ---------- */
export const listUsers = handle(async (req, res) => {
  const query = listUsersSchema.parse(req.query);
  const filter = buildUserFilter(query);

  const [users, total] = await Promise.all([
    CaUser.find(filter).sort(SORTS[query.sort]).skip((query.page - 1) * query.limit).limit(query.limit),
    CaUser.countDocuments(filter),
  ]);

  // Only for accounts that may see guidance sessions.
  const counts = can(req.caUser, CA_PERMISSIONS.SESSIONS_MANAGE_ANY)
    ? await countSessionsByHost(users.map((u) => u._id))
    : null;

  res.json({
    success: true,
    users: users.map((u) => ({ ...toAdminView(u), ...(counts ? { sessionCount: totalOf(counts.get(String(u._id))) } : {}) })),
    total,
    page: query.page,
    limit: query.limit,
    pages: Math.max(1, Math.ceil(total / query.limit)),
  });
});

/* ---------- CSV export ---------- */

/* Spreadsheet programs run cells that start with = + - @ as formulas, so those are defused. */
const csvCell = (value) => {
  let text = value instanceof Date ? value.toISOString() : String(value ?? "");
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
};

const COLUMNS = [
  ["Name", (u) => u.name],
  ["Email", (u) => u.email],
  ["Country code", (u) => u.countryCode?.replace("+", "")],
  ["Mobile", (u) => u.mobile],
  ["Role", (u) => u.roleLabel],
  ["Status", (u) => u.status],
  ["Signup method", (u) => u.signupMethod],
  ["Created", (u) => u.createdAt],
  ["Last login", (u) => u.lastLoginAt],
];

export const exportUsers = handle(async (req, res) => {
  const query = exportUsersSchema.parse(req.query);
  const filter = buildUserFilter(query);
  const users = await CaUser.find(filter).sort(SORTS[query.sort]).limit(EXPORT_LIMIT + 1);
  if (users.length > EXPORT_LIMIT) {
    throw new CaError(400, "EXPORT_TOO_LARGE", `More than ${EXPORT_LIMIT} users match. Narrow the filters and try again.`);
  }

  const rows = users.map((u) => {
    const view = toAdminView(u);
    return COLUMNS.map(([, read]) => csvCell(read(view))).join(",");
  });
  await recordAudit({ req, action: AUDIT.EXPORTED, changes: { count: users.length, filters: Object.keys(req.query) } });

  res.set({
    "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": `attachment; filename="ca-users-${new Date().toISOString().slice(0, 10)}.csv"`,
  });
  // The BOM makes Excel read names in other scripts correctly.
  res.send(`﻿${[COLUMNS.map(([title]) => csvCell(title)).join(","), ...rows].join("\r\n")}`);
});

/* ---------- one account, with everything an admin needs ---------- */
export const getUser = handle(async (req, res) => {
  const user = await findUser(req.params.id, "+adminNotes");
  const seesAudit = can(req.caUser, CA_PERMISSIONS.AUDIT_READ);

  const [activeSessions, loginLock, changedBy, activity] = await Promise.all([
    CaSession.countDocuments({ user: user._id, expiresAt: { $gt: new Date() } }),
    getLockState(user.email),
    user.statusChangedBy ? CaUser.findById(user.statusChangedBy).select("name email") : null,
    seesAudit ? CaAuditLog.find({ target: user._id }).sort({ createdAt: -1, _id: -1 }).limit(20) : null,
  ]);

  res.json({
    success: true,
    user: {
      ...toAdminView(user),
      statusChangedBy: changedBy ? { id: String(changedBy._id), name: changedBy.name, email: changedBy.email } : null,
      termsAcceptedAt: user.termsAcceptedAt,
      passwordChangedAt: user.passwordChangedAt,
      googleLinkedAt: user.googleLinkedAt,
    },
    security: { activeSessions, loginLock, loginCodeRequired: caNeedsLoginOtp(user.role) },
    notes: user.adminNotes.map(toNoteView).reverse(),
    recentActivity: activity ? activity.map(toAuditView) : null, // null = no audit:read
  });
});

export const toNoteView = (n) => ({ id: String(n._id), text: n.text, byName: n.byName, at: n.at });

/* ---------- create (invite) ---------- */
export const createUser = handle(async (req, res) => {
  const body = createUserSchema.parse(req.body || {});
  const role = body.role || CA_DEFAULT_ROLE;

  if (role !== CA_DEFAULT_ROLE && !can(req.caUser, CA_PERMISSIONS.USERS_ASSIGN_ROLE)) {
    throw new CaError(403, "FORBIDDEN", "You can only create accounts with the default role.");
  }

  let user;
  try {
    user = await CaUser.create({
      name: body.name,
      email: body.email,
      countryCode: body.mobile ? body.countryCode : undefined,
      mobile: body.mobile,
      role,
      status: CA_STATUSES.ACTIVE,
      signupMethod: "invite",
      // Nobody knows this password: the person sets their own through "Forgot password".
      passwordHash: await hashPassword(randomToken()),
    });
  } catch (error) {
    if (error?.code === 11000) throw new CaError(409, "ACCOUNT_EXISTS", "An account with this email already exists.");
    throw error;
  }

  await recordAudit({ req, action: AUDIT.CREATED, target: user, changes: { role } });

  let emailSent = true;
  try {
    await sendCaMail(user.email, invitedMessage({ name: user.name, email: user.email }));
  } catch (error) {
    console.error("[ca] invite email failed:", error.message);
    emailSent = false;
  }

  res.status(201).json({ success: true, user: toAdminView(user), roleLabel: getRole(role).label, emailSent });
});

/* ---------- edit profile ---------- */
export const updateUser = handle(async (req, res) => {
  const user = await findManageableUser(req);
  assertNotDeleted(user);
  const body = updateUserSchema.parse(req.body || {});

  if (body.mobile !== undefined || body.countryCode !== undefined) {
    const countryCode = body.countryCode || user.countryCode || "+91";
    const mobile = body.mobile ?? user.mobile ?? "";
    const problem = mobile ? mobileProblem(countryCode, mobile) : "Enter a mobile number";
    if (problem) {
      throw new CaError(400, "VALIDATION_ERROR", problem, { issues: [{ path: "mobile", message: problem }] });
    }
    body.countryCode = countryCode;
    body.mobile = mobile;
  }

  const changes = {};
  for (const [field, value] of Object.entries(body)) {
    if (user[field] !== value) {
      changes[field] = { from: user[field] ?? null, to: value };
      user[field] = value;
    }
  }

  if (Object.keys(changes).length) {
    await user.save();
    await recordAudit({ req, action: AUDIT.UPDATED, target: user, changes });
  }
  res.json({ success: true, user: toAdminView(user) });
});
