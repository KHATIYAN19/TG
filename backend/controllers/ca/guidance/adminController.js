/* Session admins (sessions:manage-any) managing EVERY host's sessions. */
import CaGuidanceSession from "../../../models/ca/CaGuidanceSession.js";
import CaUser from "../../../models/ca/CaUser.js";
import { CaError, handle } from "../../../services/ca/errors.js";
import { contentFilters, stateFilter, publicPipeline } from "../../../services/ca/guidance/queries.js";
import { adminView, batchSummary, previewOf } from "../../../services/ca/guidance/views.js";
import { seatsTakenBySession } from "../../../services/ca/booking/service.js";
import {
  createSession, createSessionBatch, updateSession, approveSession, rejectSession, unpublishSession, removeSession, reinstateSession,
  cancelSession, deleteSession, restoreSession, purgeSession, verifyMeeting, duplicateSession, findSession,
} from "../../../services/ca/guidance/lifecycle.js";
import {
  adminCreateSchema, adminBatchSchema, expandBatch, updateSchema, reviewedSchema, reasonSchema, optionalReasonSchema, duplicateSchema, bulkSchema,
  adminListSchema, MANAGE_SORTS,
} from "./schemas.js";

const HOST_FIELDS = "name email role status suspendedUntil guideProfile";
const ctxOf = (req) => ({ req, actor: req.caUser, asAdmin: true });

const reply = async (res, session, status = 200) => {
  await session.populate("host", HOST_FIELDS);
  res.status(status).json({ success: true, session: (await withBooked([session]))[0] });
};

/* Admin views also say how many seats are taken. */
const withBooked = async (sessions) => {
  const taken = await seatsTakenBySession(sessions.map((s) => s._id));
  return sessions.map((s) => ({ ...adminView(s), booked: Boolean(taken.get(String(s._id))) }));
};

export const getStats = handle(async (req, res) => {
  const now = new Date();
  const states = ["draft", "pending_review", "published", "completed", "expired", "rejected", "cancelled", "removed", "deleted"];
  const [counts, publicNow] = await Promise.all([
    Promise.all(states.map((s) => CaGuidanceSession.countDocuments({ $and: stateFilter(s, now) }))),
    CaGuidanceSession.aggregate([...publicPipeline([], now), { $count: "n" }]),
  ]);
  const byState = Object.fromEntries(states.map((s, i) => [s, counts[i]]));
  res.json({
    success: true,
    stats: { byState, waitingForReview: byState.pending_review, visibleToPublic: publicNow[0]?.n || 0 },
  });
});

export const list = handle(async (req, res) => {
  const query = adminListSchema.parse(req.query);
  const all = [...contentFilters(query), ...(query.state ? stateFilter(query.state) : [{ deletedAt: null }])];
  if (query.hostId) all.push({ host: query.hostId });
  if (query.meetingVerified !== undefined) all.push({ "meeting.verifiedAt": query.meetingVerified ? { $ne: null } : null });
  const filter = { $and: all };

  const [sessions, total] = await Promise.all([
    CaGuidanceSession.find(filter).populate("host", HOST_FIELDS)
      .sort(MANAGE_SORTS[query.sort]).skip((query.page - 1) * query.limit).limit(query.limit),
    CaGuidanceSession.countDocuments(filter),
  ]);

  res.json({
    success: true,
    sessions: await withBooked(sessions),
    total,
    page: query.page,
    limit: query.limit,
    pages: Math.max(1, Math.ceil(total / query.limit)),
  });
});

export const getOne = handle(async (req, res) => {
  const session = await findSession(req.params.id);
  const [history] = await Promise.all([
    CaUser.find({ _id: { $in: session.history.map((h) => h.by) } }).select("name"),
    session.populate("host", HOST_FIELDS),
  ]);
  const names = new Map(history.map((u) => [String(u._id), u.name]));
  res.json({
    success: true,
    session: (await withBooked([session]))[0],
    history: [...session.history].reverse().map((h) => ({
      action: h.action, from: h.from, to: h.to, byAdmin: h.byAdmin, byName: names.get(String(h.by)) || "", note: h.note, at: h.at,
    })),
  });
});

/* For any host (hostId), or for yourself. */
export const create = handle(async (req, res) => {
  const { hostId, publish, ...data } = adminCreateSchema.parse(req.body || {});
  const host = hostId ? await CaUser.findById(hostId) : req.caUser;
  if (!host) throw new CaError(404, "HOST_NOT_FOUND", "Host not found.");
  await reply(res, await createSession(ctxOf(req), { host, data, goPublic: publish }), 201);
});

export const createMany = handle(async (req, res) => {
  const body = adminBatchSchema.parse(req.body || {});
  const host = body.hostId ? await CaUser.findById(body.hostId) : req.caUser;
  if (!host) throw new CaError(404, "HOST_NOT_FOUND", "Host not found.");

  const sessions = await createSessionBatch(ctxOf(req), {
    host, items: expandBatch(body), goPublic: body.publish, dryRun: body.dryRun,
  });
  if (!body.dryRun) await CaGuidanceSession.populate(sessions, { path: "host", select: HOST_FIELDS });

  res.status(body.dryRun ? 200 : 201).json({
    success: true,
    ...batchSummary(sessions, body.dryRun),
    sessions: sessions.map(body.dryRun ? previewOf : adminView),
  });
});

export const update = handle(async (req, res) =>
  reply(res, await updateSession(ctxOf(req), req.params.id, updateSchema.parse(req.body || {})))
);

export const approve = handle(async (req, res) =>
  reply(res, await approveSession(ctxOf(req), req.params.id, reviewedSchema.parse(req.body || {})))
);

const onSession = (schema, run) =>
  handle(async (req, res) => {
    const body = schema.parse(req.body || {});
    const session = await findSession(req.params.id);
    await reply(res, await run(ctxOf(req), session, body));
  });

export const reject = onSession(reasonSchema, rejectSession);
export const unpublish = onSession(optionalReasonSchema, unpublishSession);
export const takeDown = onSession(reasonSchema, removeSession);
export const reinstate = onSession(optionalReasonSchema, reinstateSession);
export const cancel = onSession(reasonSchema, cancelSession);
export const verifyLink = onSession(reviewedSchema, verifyMeeting);
export const restore = onSession(optionalReasonSchema, restoreSession);
export const remove = onSession(optionalReasonSchema, deleteSession);

export const purge = handle(async (req, res) => {
  const body = reasonSchema.parse(req.body || {});
  await purgeSession(ctxOf(req), await findSession(req.params.id), body);
  res.json({ success: true, message: "The session was permanently erased." });
});

export const duplicate = handle(async (req, res) => {
  const { startsAt } = duplicateSchema.parse(req.body || {});
  await reply(res, await duplicateSession(ctxOf(req), await findSession(req.params.id), startsAt), 201);
});

/* No bulk approve on purpose: each session must be looked at before it goes public. */
export const bulk = handle(async (req, res) => {
  const { action, ids, reason } = bulkSchema.parse(req.body || {});
  const run = { remove: removeSession, unpublish: unpublishSession, delete: deleteSession, restore: restoreSession }[action];

  const results = [];
  for (const id of ids) {
    try {
      await run(ctxOf(req), await findSession(id), { reason });
      results.push({ id, ok: true });
    } catch (error) {
      const known = error instanceof CaError;
      if (!known) console.error("[ca] bulk session action:", error);
      results.push({ id, ok: false, code: known ? error.code : "SERVER_ERROR", message: known ? error.message : "Something went wrong." });
    }
  }
  const succeeded = results.filter((r) => r.ok).length;
  res.json({ success: true, succeeded, failed: results.length - succeeded, results });
});
