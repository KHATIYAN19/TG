/* A host managing their OWN sessions. Rules: services/ca/guidance/lifecycle.js */
import CaGuidanceSession from "../../../models/ca/CaGuidanceSession.js";
import { handle } from "../../../services/ca/errors.js";
import { getGuidanceSettings } from "../../../services/ca/guidance/settings.js";
import { describeHosting, getHostingRules } from "../../../services/ca/guidance/access.js";
import { MEETING_PROVIDERS, checkMeetingUrl } from "../../../services/ca/guidance/meetingUrl.js";
import { contentFilters, stateFilter } from "../../../services/ca/guidance/queries.js";
import { hostView, hostActions, batchSummary, previewOf } from "../../../services/ca/guidance/views.js";
import {
  createSession, createSessionBatch, updateSession, submitSession, withdrawSession, unpublishSession, cancelSession,
  deleteSession, duplicateSession, findOwnSession,
} from "../../../services/ca/guidance/lifecycle.js";
import {
  createSchema, batchSchema, expandBatch, updateSchema, submitSchema, reasonSchema, optionalReasonSchema, duplicateSchema,
  meetingCheckSchema, hostListSchema, MANAGE_SORTS,
} from "./schemas.js";
import { hostBookingsOf } from "../booking/adminController.js";
import { seatsTakenBySession } from "../../../services/ca/booking/service.js";

const ctxOf = (req) => ({ req, actor: req.caUser, asAdmin: false });

/* The list also says which slots a student has taken. */
const withBooked = async (sessions, rules) => {
  const taken = await seatsTakenBySession(sessions.map((s) => s._id));
  return sessions.map((s) => ({ ...hostView(s), booked: Boolean(taken.get(String(s._id))), actions: hostActions(s, rules) }));
};

/* Every single-session answer has the same shape. */
const reply = async (req, res, session, status = 200) => {
  const rules = getHostingRules(req.caUser, await getGuidanceSettings());
  res.status(status).json({
    success: true,
    session: { ...hostView(session), actions: hostActions(session, rules) },
  });
};

const providerList = (settings) => [
  ...settings.allowedProviders.map((key) => ({
    key, label: MEETING_PROVIDERS[key].label, example: MEETING_PROVIDERS[key].example,
  })),
  ...settings.extraMeetingDomains.map((domain) => ({ key: "custom", label: domain, example: `https://${domain}/...` })),
];

/* "Can I create a session, and under which rules?" Open to every signed-in account. */
export const getEligibility = handle(async (req, res) => {
  const settings = await getGuidanceSettings();
  res.json({
    success: true,
    ...(await describeHosting(req.caUser, settings)),
    meetingProviders: providerList(settings),
    minLeadMinutes: settings.minLeadMinutes,
    maxAdvanceDays: settings.maxAdvanceDays,
  });
});

/* Check a link while the host types it. */
export const checkLink = handle(async (req, res) => {
  const { url } = meetingCheckSchema.parse(req.body || {});
  res.json({ success: true, ...checkMeetingUrl(url, await getGuidanceSettings()) });
});

export const listMine = handle(async (req, res) => {
  const query = hostListSchema.parse(req.query);
  const filter = { $and: [{ host: req.caUser._id, deletedAt: null }, ...contentFilters(query)] };
  // A host never lists deleted sessions.
  if (query.state) filter.$and.push(...stateFilter(query.state));

  const [sessions, total, settings] = await Promise.all([
    CaGuidanceSession.find(filter).sort(MANAGE_SORTS[query.sort]).skip((query.page - 1) * query.limit).limit(query.limit),
    CaGuidanceSession.countDocuments(filter),
    getGuidanceSettings(),
  ]);
  const rules = getHostingRules(req.caUser, settings);

  res.json({
    success: true,
    sessions: await withBooked(sessions, rules),
    total,
    page: query.page,
    limit: query.limit,
    pages: Math.max(1, Math.ceil(total / query.limit)),
  });
});

export const getMine = handle(async (req, res) => reply(req, res, await findOwnSession(req.caUser, req.params.id)));

/* Who booked my session, and what they want to ask. */
export const listBookings = handle(async (req, res) => {
  const session = await findOwnSession(req.caUser, req.params.id);
  res.json({ success: true, bookings: await hostBookingsOf(session._id) });
});

export const create = handle(async (req, res) => {
  const { submit, ...data } = createSchema.parse(req.body || {});
  const session = await createSession(ctxOf(req), { host: req.caUser, data, goPublic: submit });
  await reply(req, res, session, 201);
});

/* Many sessions in one go: all are created, or none. */
export const createMany = handle(async (req, res) => {
  const body = batchSchema.parse(req.body || {});
  const sessions = await createSessionBatch(ctxOf(req), {
    host: req.caUser, items: expandBatch(body), goPublic: body.submit, dryRun: body.dryRun,
  });
  const rules = getHostingRules(req.caUser, await getGuidanceSettings());
  res.status(body.dryRun ? 200 : 201).json({
    success: true,
    ...batchSummary(sessions, body.dryRun),
    sessions: body.dryRun
      ? sessions.map(previewOf)
      : sessions.map((s) => ({ ...hostView(s), actions: hostActions(s, rules) })),
  });
});

export const update = handle(async (req, res) =>
  reply(req, res, await updateSession(ctxOf(req), req.params.id, updateSchema.parse(req.body || {})))
);

export const submit = handle(async (req, res) =>
  reply(req, res, await submitSession(ctxOf(req), req.params.id, submitSchema.parse(req.body || {})))
);

/* POST /:id/<move> on one of my sessions. */
const onMine = (schema, run) =>
  handle(async (req, res) => {
    const body = schema.parse(req.body || {});
    const session = await findOwnSession(req.caUser, req.params.id);
    await reply(req, res, await run(ctxOf(req), session, body));
  });

export const withdraw = onMine(submitSchema, withdrawSession);
export const unpublish = onMine(optionalReasonSchema, unpublishSession);
export const cancel = onMine(reasonSchema, cancelSession);

export const remove = handle(async (req, res) => {
  const body = optionalReasonSchema.parse(req.body || {});
  await deleteSession(ctxOf(req), await findOwnSession(req.caUser, req.params.id), body);
  res.json({ success: true, message: "Session deleted." });
});

export const duplicate = handle(async (req, res) => {
  const { startsAt } = duplicateSchema.parse(req.body || {});
  const source = await findOwnSession(req.caUser, req.params.id);
  await reply(req, res, await duplicateSession(ctxOf(req), source, startsAt), 201);
});
