/* What admins allow: platform settings, per-account hosting rules, and clearing a host's sessions. */
import { CA_STATUSES } from "../../../config/ca/roles.js";
import CaUser from "../../../models/ca/CaUser.js";
import { handle } from "../../../services/ca/errors.js";
import { AUDIT, recordAudit } from "../../../services/ca/admin/audit.js";
import { findUser, findManageableUser } from "../../../services/ca/admin/accountActions.js";
import { toAdminView } from "../../../services/ca/admin/userQuery.js";
import { getGuidanceSettings, saveGuidanceSettings } from "../../../services/ca/guidance/settings.js";
import { HOST_ROLE_KEYS, describeHosting } from "../../../services/ca/guidance/access.js";
import { MEETING_PROVIDERS } from "../../../services/ca/guidance/meetingUrl.js";
import { countSessionsByHost } from "../../../services/ca/guidance/queries.js";
import { hasGuideProfile } from "../../../services/ca/guide.js";
import { takeDownHostSessions } from "../../../services/ca/guidance/lifecycle.js";
import { fieldError } from "../../../services/ca/guidance/rules.js";
import { settingsSchema, hostAccessSchema, takeDownSchema, hostsListSchema } from "./schemas.js";

const RULES = ["canCreate", "requiresReview", "allowPaid", "maxOpenSessions"];
const overridesOf = (user) => Object.fromEntries(RULES.map((key) => [key, user.hosting?.[key] ?? null]));
const allProviders = () => Object.entries(MEETING_PROVIDERS).map(([key, p]) => ({ key, label: p.label, example: p.example }));

export const getSettings = handle(async (req, res) => {
  res.json({ success: true, settings: await getGuidanceSettings(), providers: allProviders() });
});

export const updateSettings = handle(async (req, res) => {
  const changes = settingsSchema.parse(req.body || {});
  const before = await getGuidanceSettings();
  const next = { ...before, ...changes };
  if (!next.allowedProviders.length && !next.extraMeetingDomains.length) {
    throw fieldError("allowedProviders", "Keep at least one meeting service or domain, or nobody can publish.");
  }

  const settings = await saveGuidanceSettings(changes, req.caUser._id);
  const diff = Object.fromEntries(Object.keys(changes).map((k) => [k, { from: before[k], to: settings[k] }]));
  await recordAudit({ req, action: AUDIT.GUIDANCE_SETTINGS_UPDATED, changes: diff });
  res.json({ success: true, settings });
});

/* Everyone whose role can host. */
export const listHosts = handle(async (req, res) => {
  const { search, page, limit } = hostsListSchema.parse(req.query);
  const filter = { role: { $in: HOST_ROLE_KEYS }, status: { $ne: CA_STATUSES.DELETED } };
  if (search) {
    const pattern = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    filter.$or = [{ name: pattern }, { email: pattern }];
  }
  const [users, total] = await Promise.all([
    CaUser.find(filter).sort({ name: 1, _id: 1 }).skip((page - 1) * limit).limit(limit),
    CaUser.countDocuments(filter),
  ]);
  const counts = await countSessionsByHost(users.map((u) => u._id));

  res.json({
    success: true,
    hosts: users.map((u) => ({
      ...toAdminView(u), hosting: overridesOf(u), sessionCounts: counts.get(String(u._id)) || {},
      guideComplete: hasGuideProfile(u), guideVerified: Boolean(u.guideProfile?.verifiedAt),
    })),
    total,
    page,
    limit,
    pages: Math.max(1, Math.ceil(total / limit)),
  });
});

const hostSummary = async (user) => {
  const [effective, counts] = await Promise.all([
    describeHosting(user, await getGuidanceSettings()),
    countSessionsByHost([user._id]),
  ]);
  return {
    user: toAdminView(user),
    guideComplete: hasGuideProfile(user),
    overrides: overridesOf(user), // what was set for this account
    effective, // what applies after role + overrides + platform settings
    sessionCounts: counts.get(String(user._id)) || {},
  };
};

export const getHost = handle(async (req, res) => {
  res.json({ success: true, ...(await hostSummary(await findUser(req.params.userId))) });
});

export const updateHostAccess = handle(async (req, res) => {
  const user = await findManageableUser(req, req.params.userId);
  const { reason, ...changes } = hostAccessSchema.parse(req.body || {});
  const before = overridesOf(user);

  await CaUser.updateOne(
    { _id: user._id },
    { $set: Object.fromEntries(Object.entries(changes).map(([k, v]) => [`hosting.${k}`, v])) }
  );
  const diff = Object.fromEntries(Object.entries(changes).map(([k, v]) => [k, { from: before[k], to: v }]));
  await recordAudit({ req, action: AUDIT.HOST_ACCESS_UPDATED, target: user, reason, changes: diff });

  res.json({ success: true, ...(await hostSummary(await findUser(String(user._id)))) });
});

/* Remove all of one host's sessions from public view, optionally switching their hosting off too. */
export const takeDownAll = handle(async (req, res) => {
  const { disableHosting, ...options } = takeDownSchema.parse(req.body || {});
  const { userId } = req.params;
  // An admin may clear their own; anyone else's goes through the staff protection.
  const host = userId === String(req.caUser._id) ? req.caUser : await findManageableUser(req, userId);

  if (disableHosting) {
    // First, so nothing new can be submitted while the existing ones are being removed.
    await CaUser.updateOne({ _id: host._id }, { $set: { "hosting.canCreate": false } });
    await recordAudit({
      req, action: AUDIT.HOST_ACCESS_UPDATED, target: host, reason: options.reason, changes: { canCreate: { to: false } },
    });
  }
  const removed = await takeDownHostSessions({ req, actor: req.caUser, asAdmin: true }, host, options);
  res.json({ success: true, removed, hostingDisabled: disableHosting });
});
