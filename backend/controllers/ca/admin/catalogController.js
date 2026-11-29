/* Roles and the audit log. */
import { CA_DEFAULT_ROLE, CA_PERMISSIONS, CA_ROLE_KEYS, CA_ROLES, CA_STATUSES, isStaffRole } from "../../../config/ca/roles.js";
import CaUser from "../../../models/ca/CaUser.js";
import CaAuditLog from "../../../models/ca/CaAuditLog.js";
import { handle } from "../../../services/ca/errors.js";
import { AUDIT, toAuditView } from "../../../services/ca/admin/audit.js";
import { auditQuerySchema, MAX_SUSPEND_DAYS, MAX_BULK } from "./schemas.js";

/* Everything an admin screen needs to build its dropdowns. */
export const listRoles = handle(async (req, res) => {
  const rows = await CaUser.aggregate([
    { $match: { status: { $ne: CA_STATUSES.DELETED } } },
    { $group: { _id: "$role", count: { $sum: 1 } } },
  ]);
  const counts = Object.fromEntries(rows.map((r) => [r._id, r.count]));

  res.json({
    success: true,
    defaultRole: CA_DEFAULT_ROLE,
    roles: CA_ROLE_KEYS.map((key) => ({ key, ...CA_ROLES[key], isStaff: isStaffRole(key), userCount: counts[key] || 0 })),
    permissions: Object.values(CA_PERMISSIONS),
    statuses: Object.values(CA_STATUSES),
    auditActions: Object.values(AUDIT),
    limits: { maxSuspendDays: MAX_SUSPEND_DAYS, maxBulkUsers: MAX_BULK },
  });
});

export const listAuditLogs = handle(async (req, res) => {
  const { action, actorId, targetId, sessionId, from, to, page, limit } = auditQuerySchema.parse(req.query);

  const filter = {};
  if (action) filter.action = action;
  if (actorId) filter.actor = actorId;
  if (targetId) filter.target = targetId;
  if (sessionId) filter.session = sessionId;
  if (from || to) {
    filter.createdAt = {};
    if (from) filter.createdAt.$gte = from.date;
    if (to) {
      if (to.dayOnly) filter.createdAt.$lt = new Date(to.date.getTime() + 86400000);
      else filter.createdAt.$lte = to.date;
    }
  }

  const [rows, total] = await Promise.all([
    CaAuditLog.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit),
    CaAuditLog.countDocuments(filter),
  ]);

  res.json({ success: true, logs: rows.map(toAuditView), total, page, limit, pages: Math.max(1, Math.ceil(total / limit)) });
});
