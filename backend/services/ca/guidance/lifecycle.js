/*
  Every change to a guidance session goes through here, for hosts and admins alike.
  `ctx` = { req, actor, asAdmin }. asAdmin is true only on the admin API.
*/
import mongoose from "mongoose";

import { effectiveStatus } from "../../../config/ca/roles.js";
import { GUIDANCE_STATUS as S } from "../../../config/ca/guidance.js";
import CaGuidanceSession from "../../../models/ca/CaGuidanceSession.js";
import CaUser from "../../../models/ca/CaUser.js";
import { randomToken } from "../../../utils/authUtils.js";
import { CaError } from "../errors.js";
import { AUDIT, recordAudit } from "../admin/audit.js";
import { sendCaMail, guidanceStatusMessage } from "../mail.js";
import { getGuidanceSettings } from "./settings.js";
import { hasGuideProfile } from "../guide.js";
import {
  getHostingRules, countOpenSessions, assertMayEdit, assertMayOffer, assertUnderLimit, assertPriceAllowed,
} from "./access.js";
import {
  effectiveState, hasStarted, endTime, assertStartTime, applyMeeting, assertNoClash, assertReadyForPublic, fieldError,
} from "./rules.js";
import { withHostLock } from "./lock.js";
import CaBooking from "../../../models/ca/CaBooking.js";
import { seatsTakenBySession, cancelBookingsForSession, bookingsSessionChanged } from "../booking/service.js";

const MAX_HISTORY = 50;

/* A change to any of these sends a published session back to review (when its host needs review).
   Time and length can change freely, so rescheduling stays easy. */
const REVIEWED_FIELDS = ["title", "description", "category", "caLevels", "priceInr"];

const invalidState = (message) => new CaError(409, "INVALID_STATE", message);
const staleRevision = () =>
  new CaError(409, "CONFLICT", "This session was changed since you opened it. Reload and review it again.");

const assertRevision = (session, revision) => {
  if (revision !== undefined && revision !== session.revision) throw staleRevision();
};

const save = async (session) => {
  try {
    await session.save();
  } catch (error) {
    if (error instanceof mongoose.Error.VersionError) throw staleRevision();
    throw error;
  }
  return session;
};

const note = (session, ctx, action, from, text = "") => {
  session.history.push({ action, from, to: session.status, by: ctx.actor._id, byAdmin: ctx.asAdmin, note: text, at: new Date() });
  if (session.history.length > MAX_HISTORY) session.history.splice(0, session.history.length - MAX_HISTORY);
};

const loadHost = async (hostId) => {
  const host = await CaUser.findById(hostId);
  if (!host) throw new CaError(404, "HOST_NOT_FOUND", "The host account no longer exists.");
  return host;
};

/* Admin actions go to the audit log, filed under the host's account. */
const audit = async (ctx, action, session, { reason = "", changes = null } = {}) => {
  if (!ctx.asAdmin) return;
  const host = await CaUser.findById(session.host).select("email");
  await recordAudit({
    req: ctx.req, action, session: session._id, reason,
    target: host || { _id: session.host, email: "" },
    changes: { title: session.title, ...changes },
  });
};

/* Tell the host what an admin did. A mail failure never undoes the action. */
const tellHost = async (ctx, session, event, reason = "") => {
  if (!ctx.asAdmin || String(session.host) === String(ctx.actor._id)) return;
  const host = await CaUser.findById(session.host).select("email name");
  if (!host) return;
  sendCaMail(host.email, guidanceStatusMessage({ name: host.name, title: session.title, event, reason }))
    .catch((error) => console.error("[ca] session notice email failed:", error.message));
};

/* ---------- finding ---------- */
export const findSession = async (id, filter = {}) => {
  if (!mongoose.isValidObjectId(id)) throw new CaError(400, "INVALID_ID", "Invalid identifier");
  const session = await CaGuidanceSession.findOne({ _id: id, ...filter }).select("+history");
  if (!session) throw new CaError(404, "SESSION_NOT_FOUND", "Session not found.");
  return session;
};

/* A host only ever sees their own. Someone else's id answers "not found". */
export const findOwnSession = (user, id) => findSession(id, { host: user._id, deletedAt: null });

const assertNotDeleted = (session) => {
  if (session.deletedAt) throw invalidState("This session is deleted. Restore it first.");
};

const slugFor = (title) => {
  const base = title.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
  return `${base || "session"}-${randomToken(4)}`;
};

/* ---------- students who already booked ---------- */
const STUDENT_REASON = "The session is no longer taking place.";

const seatsTaken = async (session) => (await seatsTakenBySession([session._id])).get(String(session._id)) || 0;

/* Hiding or deleting a session must never leave people who booked it in the dark. */
const assertNoUpcomingBookings = async (session) => {
  if (session.endsAt <= new Date()) return;
  const taken = await seatsTaken(session);
  if (taken) {
    throw new CaError(
      409, "HAS_BOOKINGS",
      `${taken} student${taken === 1 ? " has" : "s have"} booked this session. Cancel it instead: they are told and get a full refund.`
    );
  }
};

/* ---------- going public (shared by create, submit, publish) ---------- */
const sendForward = async (session, { settings, rules }) => {
  const needsReview = rules.requiresReview;
  await assertReadyForPublic(session, {
    settings, rules, leadMinutes: rules.isSessionAdmin ? 0 : settings.minLeadMinutes,
  });
  session.status = needsReview ? S.PENDING : S.PUBLISHED;
  session.submittedAt = new Date();
  session.publishedAt = needsReview ? null : new Date();
  session.statusNote = "";
};

/* ---------- create ---------- */
const build = ({ data, host, actor, settings }) => {
  const { meeting, ...fields } = data;
  return new CaGuidanceSession({
    ...fields,
    host: host._id,
    createdBy: actor._id,
    slug: slugFor(fields.title),
    endsAt: endTime(fields.startsAt, fields.durationMinutes),
    meeting: applyMeeting(null, meeting ?? undefined, settings).meeting || {},
    status: S.DRAFT,
    history: [],
  });
};

/* The HOST must be able to host. An admin creating for someone skips switches and limits only. */
const assertHostMayReceive = (ctx, host, settings) => {
  const hostRules = getHostingRules(host, settings);
  if (ctx.asAdmin) {
    if (effectiveStatus(host) !== "active" || !hostRules.hasPermission) {
      throw new CaError(409, "HOST_NOT_ELIGIBLE", "This account cannot host sessions. Give it a hosting role first.");
    }
    if (!hasGuideProfile(host)) {
      throw new CaError(409, "PROFILE_REQUIRED", "Add this guide's CA record (results and attempts) before creating sessions.");
    }
  } else {
    assertMayOffer(hostRules);
  }
  return hostRules;
};

/* Every rule for ONE new session. Returns it unsaved. Used for single and batch creation. */
const prepare = async (ctx, { host, data, goPublic, settings, hostRules }) => {
  if (!ctx.asAdmin) assertPriceAllowed(hostRules, data.priceInr);
  assertStartTime(data.startsAt, settings, { isAdmin: ctx.asAdmin });
  const session = build({ data, host, actor: ctx.actor, settings });

  if (goPublic) {
    const rules = ctx.asAdmin ? getHostingRules(ctx.actor, settings) : hostRules;
    await sendForward(session, { settings, rules });
    if (ctx.asAdmin) { session.reviewedAt = new Date(); session.reviewedBy = ctx.actor._id; }
  }

  note(session, ctx, "created", null);
  return session;
};

/* `goPublic`: a host submits it straight away; an admin publishes it. Otherwise it is a draft. */
export const createSession = async (ctx, { host, data, goPublic }) =>
  withHostLock(host._id, async () => {
    const settings = await getGuidanceSettings();
    const hostRules = assertHostMayReceive(ctx, host, settings);
    if (!ctx.asAdmin) await assertUnderLimit(hostRules, host._id);

    const session = await prepare(ctx, { host, data, goPublic, settings, hostRules });
    await save(session);
    await audit(ctx, AUDIT.SESSION_CREATED, session, { changes: { status: session.status } });
    await tellHost(ctx, session, "created");
    return session;
  });

/* ---------- create many at once ---------- */

const overlaps = (a, b) => a.startsAt < b.endsAt && b.startsAt < a.endsAt;

/* Two items of one batch cannot be checked against the database, because neither is saved yet. */
const assertNoClashInBatch = (session, earlier) => {
  const other = earlier.find((e) => overlaps(session, e.session));
  if (other) {
    throw fieldError("startsAt", `This time overlaps session number ${other.index + 1} in this list.`, "TIME_CONFLICT", 409);
  }
};

/* Stops a second click (or a retry after a lost response) from creating the same list again. */
const assertNotAlreadyCreated = async (session) => {
  const exists = await CaGuidanceSession.exists({
    host: session.host, deletedAt: null, status: { $ne: S.CANCELLED },
    title: session.title, startsAt: session.startsAt,
  });
  if (exists) {
    throw fieldError("startsAt", "You already have a session with this title at this time.", "DUPLICATE_SESSION", 409);
  }
};

const problem = (index, path, code, message) => ({
  index, // position in the `sessions` list, starting at 0
  path: path ? `sessions.${index}.${path}` : `sessions.${index}`,
  code,
  message,
});

/*
  ALL OR NOTHING. `items` are { data } for entries that passed field validation, or { issues } for
  those that did not. Every entry is checked before anything is saved, so the caller gets every
  problem at once, fixes them and sends the same list again without creating anything twice.
*/
export const createSessionBatch = async (ctx, { host, items, goPublic, dryRun }) =>
  withHostLock(host._id, async () => {
    const settings = await getGuidanceSettings();
    const hostRules = assertHostMayReceive(ctx, host, settings);

    if (!ctx.asAdmin && hostRules.maxOpenSessions !== null) {
      const remaining = Math.max(0, hostRules.maxOpenSessions - (await countOpenSessions(host._id)));
      if (items.length > remaining) {
        throw new CaError(
          403, "LIMIT_REACHED",
          `You can add ${remaining} more open session${remaining === 1 ? "" : "s"}, but this list has ${items.length}.`,
          { remaining }
        );
      }
    }

    const ready = [];
    const problems = [];
    // One by one on purpose: each entry is compared with the ones accepted before it.
    for (const [index, item] of items.entries()) {
      if (item.issues) {
        problems.push(...item.issues.map((i) => problem(index, i.path, "VALIDATION_ERROR", i.message)));
        continue;
      }
      try {
        const session = await prepare(ctx, { host, data: item.data, goPublic, settings, hostRules });
        assertNoClashInBatch(session, ready);
        await assertNotAlreadyCreated(session);
        await session.validate();
        ready.push({ index, session });
      } catch (error) {
        if (!(error instanceof CaError)) throw error;
        problems.push(problem(index, error.extra.issues?.[0]?.path, error.code, error.message));
      }
    }

    if (problems.length) {
      const bad = new Set(problems.map((p) => p.index)).size;
      throw new CaError(
        400, "BATCH_INVALID",
        `${bad} of ${items.length} sessions need fixing. Nothing was created.`,
        { issues: problems }
      );
    }

    const sessions = ready.map((r) => r.session);
    if (dryRun) return sessions; // checked, deliberately not saved

    try {
      for (const session of sessions) await save(session);
    } catch (error) {
      // Undo what was already written, so a failure part-way leaves nothing behind.
      await CaGuidanceSession.deleteMany({ _id: { $in: sessions.map((s) => s._id) } })
        .catch((cleanup) => console.error("[ca] batch cleanup failed:", sessions.map((s) => String(s._id)).join(","), cleanup.message));
      throw error;
    }

    for (const session of sessions) {
      await audit(ctx, AUDIT.SESSION_CREATED, session, { changes: { status: session.status, batchSize: sessions.length } });
    }
    // One summary email, not one per session.
    if (ctx.asAdmin && String(host._id) !== String(ctx.actor._id)) {
      sendCaMail(host.email, guidanceStatusMessage({ name: host.name, count: sessions.length, event: "createdMany" }))
        .catch((error) => console.error("[ca] batch notice email failed:", error.message));
    }
    return sessions;
  }, { seconds: 60 });

export const duplicateSession = async (ctx, source, startsAt) => {
  const host = await loadHost(source.host);
  const data = Object.fromEntries(
    [...REVIEWED_FIELDS, "durationMinutes"].map((key) => [key, source[key]])
  );
  const { url, passcode, instructions } = source.meeting;
  return createSession(ctx, {
    host,
    data: { ...data, startsAt, meeting: url ? { url, passcode, instructions } : undefined },
    goPublic: false,
  });
};

/* ---------- edit ---------- */
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const plain = (value) => (value?.toObject ? value.toObject() : value);

export const updateSession = async (ctx, id, changes) => {
  const owner = ctx.asAdmin ? {} : { host: ctx.actor._id, deletedAt: null };
  const found = await findSession(id, owner);

  return withHostLock(found.host, async () => {
    const session = await findSession(id, owner); // read again, now that we hold the lock
    const { revision, meeting: meetingInput, ...fields } = changes;
    assertRevision(session, revision);
    assertNotDeleted(session);

    const state = effectiveState(session);
    if (state === "completed" || state === S.CANCELLED) throw invalidState(`A ${state} session cannot be edited. Duplicate it instead.`);

    const settings = await getGuidanceSettings();
    let rules = getHostingRules(ctx.actor, settings);
    if (!ctx.asAdmin) {
      if (state === S.REMOVED) throw invalidState("An admin removed this session, so it cannot be edited.");
      assertMayEdit(rules);
      if (state === S.PUBLISHED && hasStarted(session)) throw invalidState("This session has started and can no longer be edited.");
    }

    const wasPublic = [S.PENDING, S.PUBLISHED].includes(session.status);
    const changed = [];
    for (const [key, value] of Object.entries(fields)) {
      const before = plain(session[key]);
      if (!same(before, value)) { changed.push(key); session[key] = value; }
    }

    const timeChanged = changed.includes("startsAt") || changed.includes("durationMinutes");
    if (timeChanged) session.endsAt = endTime(session.startsAt, session.durationMinutes);
    if (changed.includes("startsAt")) {
      assertStartTime(session.startsAt, settings, {
        leadMinutes: wasPublic && !ctx.asAdmin ? settings.minLeadMinutes : 0,
        isAdmin: ctx.asAdmin,
      });
    }
    if (!ctx.asAdmin && changed.includes("priceInr")) assertPriceAllowed(rules, session.priceInr);

    const { meeting, linkChanged } = applyMeeting(plain(session.meeting), meetingInput, settings);
    let instructionsChanged = false;
    let meetingChanged = false;
    const details = (m) => [m.url || "", m.passcode || "", m.instructions || ""];
    if (meetingInput !== undefined && !same(details(session.meeting), details(meeting))) {
      instructionsChanged = (session.meeting.instructions || "") !== meeting.instructions;
      session.meeting = meeting;
      changed.push("meeting");
      meetingChanged = true;
    }

    if (!changed.length) return { session, notifyStudents: null };

    if (wasPublic) {
      if (!session.meeting.url) throw fieldError("meeting.url", "A submitted or published session needs a meeting link. Unpublish it first.", "MEETING_URL_REQUIRED");
      if (timeChanged || linkChanged) await assertNoClash(session);
    }

    const from = found.status;
    const needsNewReview =
      !ctx.asAdmin && rules.requiresReview && session.status === S.PUBLISHED &&
      (linkChanged || instructionsChanged || changed.some((key) => REVIEWED_FIELDS.includes(key)));
    if (needsNewReview) {
      assertStartTime(session.startsAt, settings, { leadMinutes: 0 });
      session.status = S.PENDING;
      session.submittedAt = new Date();
      session.publishedAt = null;
    }

    note(session, ctx, "updated", from, `Changed: ${changed.join(", ")}`);
    await save(session);
    await audit(ctx, AUDIT.SESSION_UPDATED, session, { changes: { fields: changed } });
    if (timeChanged || linkChanged) await tellHost(ctx, session, "updated");
    return { session, notifyStudents: timeChanged || meetingChanged ? { timeChanged } : null };
  }).then(async ({ session, notifyStudents }) => {
    if (notifyStudents) await bookingsSessionChanged(session, notifyStudents);
    return session;
  });
};

/* ---------- host: submit (also the way back from rejected) ---------- */
export const submitSession = async (ctx, id, { revision } = {}) =>
  withHostLock(ctx.actor._id, async () => {
    const session = await findOwnSession(ctx.actor, id);
    assertRevision(session, revision);
    if (![S.DRAFT, S.REJECTED].includes(session.status)) throw invalidState("Only a draft or a rejected session can be submitted.");
    const settings = await getGuidanceSettings();
    const rules = getHostingRules(ctx.actor, settings);
    assertMayOffer(rules);

    const from = session.status;
    await sendForward(session, { settings, rules });
    note(session, ctx, "submitted", from);
    return save(session);
  });

/* ---------- admin: approve a waiting session, or publish a draft ---------- */
export const approveSession = async (ctx, id, { revision } = {}) => {
  const found = await findSession(id);
  return withHostLock(found.host, async () => {
    const session = await findSession(id);
    assertRevision(session, revision);
    assertNotDeleted(session);
    if (![S.PENDING, S.DRAFT, S.REJECTED].includes(session.status)) {
      throw invalidState("Only a waiting, draft or rejected session can be published.");
    }

    const settings = await getGuidanceSettings();
    const host = await loadHost(session.host);
    if (effectiveStatus(host) !== "active" || !getHostingRules(host, settings).hasPermission) {
      throw new CaError(409, "HOST_NOT_ELIGIBLE", "The host's account is not allowed to host right now.");
    }
    if (!hasGuideProfile(host)) {
      throw new CaError(409, "PROFILE_REQUIRED", "This guide's CA record is missing, so students could see nothing about them.");
    }
    const rules = getHostingRules(ctx.actor, settings);
    await assertReadyForPublic(session, { settings, rules, leadMinutes: 0 });

    const from = session.status;
    session.status = S.PUBLISHED;
    session.publishedAt = new Date();
    session.reviewedAt = new Date();
    session.reviewedBy = ctx.actor._id;
    session.statusNote = "";
    const action = from === S.PENDING ? AUDIT.SESSION_APPROVED : AUDIT.SESSION_PUBLISHED;
    note(session, ctx, "published", from);
    await save(session);
    await audit(ctx, action, session);
    await tellHost(ctx, session, "approved");
    return session;
  });
};

/*
  Simple moves: check where it is, set where it goes.
  `to` is the new status; `check` throws when the move is not allowed.
*/
const move = async (ctx, session, { to, check, action, auditAction, mail, reason = "", extra = {} }) => {
  assertNotDeleted(session);
  check(effectiveState(session));
  const from = session.status;
  Object.assign(session, { status: to, ...extra });
  note(session, ctx, action, from, reason);
  await save(session);
  await audit(ctx, auditAction, session, { reason, changes: { status: { from, to } } });
  if (mail) await tellHost(ctx, session, mail, reason);
  return session;
};

const only = (states, message) => (state) => {
  if (!states.includes(state)) throw invalidState(message);
};

/* After a session stops being on, its bookings are cancelled with a full refund. */
const thenCancelBookings = async (moved) => {
  await cancelBookingsForSession(moved._id, STUDENT_REASON);
  return moved;
};

export const rejectSession = async (ctx, session, { reason, revision }) => {
  assertRevision(session, revision);
  return thenCancelBookings(await move(ctx, session, {
    to: S.REJECTED, action: "rejected", auditAction: AUDIT.SESSION_REJECTED, mail: "rejected", reason,
    check: only([S.PENDING, "expired"], "Only a session waiting for review can be rejected."),
    extra: { statusNote: reason, reviewedAt: new Date(), reviewedBy: ctx.actor._id, publishedAt: null },
  }));
};

export const withdrawSession = async (ctx, session) => {
  await assertNoUpcomingBookings(session);
  return move(ctx, session, {
    to: S.DRAFT, action: "withdrawn", auditAction: AUDIT.SESSION_UNPUBLISHED,
    check: only([S.PENDING, "expired"], "Only a session waiting for review can be withdrawn."),
  });
};

/* Hide from the public and make it a draft again. */
export const unpublishSession = async (ctx, session, { reason = "" } = {}) => {
  await assertNoUpcomingBookings(session);
  return move(ctx, session, {
    to: S.DRAFT, action: "unpublished", auditAction: AUDIT.SESSION_UNPUBLISHED, mail: "unpublished", reason,
    check: only([S.PUBLISHED], "Only an upcoming published session can be unpublished."),
    extra: { publishedAt: null, statusNote: ctx.asAdmin ? reason : "" },
  });
};

export const cancelSession = async (ctx, session, { reason }) =>
  thenCancelBookings(await move(ctx, session, {
    to: S.CANCELLED, action: "cancelled", auditAction: AUDIT.SESSION_CANCELLED, mail: "cancelled", reason,
    check: only([S.PUBLISHED, S.PENDING, "expired"], "Only a submitted or upcoming published session can be cancelled. Delete a draft instead."),
    extra: { cancelledAt: new Date(), statusNote: reason },
  }));

/* Admin take-down. The host cannot edit, resubmit or delete it afterwards. */
export const removeSession = async (ctx, session, { reason }) =>
  thenCancelBookings(await move(ctx, session, {
    to: S.REMOVED, action: "removed", auditAction: AUDIT.SESSION_REMOVED, mail: "removed", reason,
    check: (state) => { if (state === S.REMOVED) throw invalidState("This session is already removed."); },
    extra: { statusNote: reason, publishedAt: null },
  }));

/* Gives it back to the host as a draft. It is not public again until submitted or published. */
export const reinstateSession = (ctx, session, { reason = "" } = {}) =>
  move(ctx, session, {
    to: S.DRAFT, action: "reinstated", auditAction: AUDIT.SESSION_REINSTATED, mail: "reinstated", reason,
    check: only([S.REMOVED], "Only a removed session can be reinstated."),
    extra: { statusNote: "" },
  });

export const verifyMeeting = async (ctx, session, { revision }) => {
  assertRevision(session, revision);
  assertNotDeleted(session);
  if (!session.meeting.url) throw invalidState("This session has no meeting link.");
  session.meeting.verifiedAt = new Date();
  session.meeting.verifiedBy = ctx.actor._id;
  note(session, ctx, "meeting_verified", session.status);
  await save(session);
  await audit(ctx, AUDIT.SESSION_MEETING_VERIFIED, session);
  return session;
};

/* ---------- delete / restore / erase ---------- */
export const deleteSession = async (ctx, session, { reason = "" } = {}) => {
  assertNotDeleted(session);
  const state = effectiveState(session);
  if (!ctx.asAdmin) {
    if (state === S.PUBLISHED) throw invalidState("Cancel or unpublish an upcoming session before deleting it.");
    if (state === S.REMOVED) throw invalidState("An admin removed this session, so it cannot be deleted.");
  }
  await assertNoUpcomingBookings(session);
  session.deletedAt = new Date();
  session.deletedBy = ctx.actor._id;
  note(session, ctx, "deleted", session.status, reason);
  await save(session);
  await audit(ctx, AUDIT.SESSION_DELETED, session, { reason });
  if (state === S.PUBLISHED || state === S.PENDING) await tellHost(ctx, session, "deleted", reason);
  return session;
};

/* A restored session never goes straight back to the public. */
export const restoreSession = async (ctx, session) => {
  if (!session.deletedAt) throw invalidState("This session is not deleted.");
  const from = session.status;
  session.deletedAt = null;
  session.deletedBy = null;
  if ([S.PUBLISHED, S.PENDING].includes(from)) {
    session.status = S.DRAFT;
    session.publishedAt = null;
  }
  note(session, ctx, "restored", from);
  await save(session);
  await audit(ctx, AUDIT.SESSION_RESTORED, session);
  return session;
};

export const purgeSession = async (ctx, session, { reason }) => {
  if (!session.deletedAt) throw invalidState("Delete the session first, then erase it.");
  if (await CaBooking.exists({ session: session._id, "payment.paidAt": { $ne: null } })) {
    throw new CaError(409, "HAS_BOOKINGS", "This session has paid bookings, so its record must be kept.");
  }
  const result = await CaGuidanceSession.deleteOne({ _id: session._id, deletedAt: { $ne: null } });
  if (!result.deletedCount) throw staleRevision();
  await audit(ctx, AUDIT.SESSION_PURGED, session, { reason });
};

/*
  Take EVERY session of one host out of public view in one step (and, by default, their drafts too,
  so nothing can be resubmitted).
*/
export const takeDownHostSessions = async (ctx, host, { reason, includeDrafts, notify }) =>
  withHostLock(host._id, async () => {
    const statuses = [S.PUBLISHED, S.PENDING, ...(includeDrafts ? [S.DRAFT, S.REJECTED] : [])];
    const filter = { host: host._id, deletedAt: null, status: { $in: statuses } };
    const targets = await CaGuidanceSession.find(filter).select("_id status endsAt");
    // Finished sessions are history, not public listings: leave them as they are.
    const ids = targets.filter((s) => !(s.status === S.PUBLISHED && s.endsAt <= new Date())).map((s) => s._id);

    let count = 0;
    for (const from of statuses) {
      const result = await CaGuidanceSession.updateMany(
        { _id: { $in: ids }, deletedAt: null, status: from },
        {
          $set: { status: S.REMOVED, statusNote: reason, publishedAt: null },
          $inc: { revision: 1 }, // anyone editing an old copy gets CONFLICT
          $push: {
            history: {
              $each: [{ action: "removed", from, to: S.REMOVED, by: ctx.actor._id, byAdmin: true, note: reason, at: new Date() }],
              $slice: -MAX_HISTORY,
            },
          },
        }
      );
      count += result.modifiedCount;
    }

    for (const id of ids) await cancelBookingsForSession(id, STUDENT_REASON);

    await recordAudit({
      req: ctx.req, action: AUDIT.HOST_SESSIONS_TAKEN_DOWN, target: host, reason,
      changes: { count, includeDrafts },
    });
    if (notify && count && String(host._id) !== String(ctx.actor._id)) {
      sendCaMail(host.email, guidanceStatusMessage({ name: host.name, count, event: "takenDown", reason }))
        .catch((error) => console.error("[ca] take-down email failed:", error.message));
    }
    return count;
  }, { seconds: 120 });
