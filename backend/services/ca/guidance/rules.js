/* Checks on a session's content, time and link, and what state it is really in. */
import { GUIDANCE_STATUS as S } from "../../../config/ca/guidance.js";
import CaGuidanceSession from "../../../models/ca/CaGuidanceSession.js";
import { CaError } from "../errors.js";
import { whenIst } from "../mail.js";
import { checkMeetingUrl } from "./meetingUrl.js";
import { assertPriceAllowed } from "./access.js";

const MINUTE_MS = 60000;
const DAY_MS = 86400000;

export const fieldError = (path, message, code = "VALIDATION_ERROR", status = 400) =>
  new CaError(status, code, message, { issues: [{ path, message }] });

export const effectiveState = (s, now = Date.now()) => {
  if (s.deletedAt) return "deleted";
  if (s.status === S.PUBLISHED && s.endsAt.getTime() <= now) return "completed";
  if (s.status === S.PENDING && s.startsAt.getTime() <= now) return "expired";
  return s.status;
};

export const hasStarted = (s, now = Date.now()) => s.startsAt.getTime() <= now;

export const endTime = (startsAt, minutes) => new Date(startsAt.getTime() + minutes * MINUTE_MS);

/* leadMinutes = how far ahead the start must be (0 = just in the future). */
export const assertStartTime = (startsAt, settings, { leadMinutes = 0, isAdmin = false } = {}) => {
  const ahead = startsAt.getTime() - Date.now();
  if (ahead <= leadMinutes * MINUTE_MS) {
    throw fieldError(
      "startsAt",
      leadMinutes ? `The session must start at least ${leadMinutes} minutes from now` : "The start time must be in the future",
      "INVALID_TIME"
    );
  }
  const maxDays = isAdmin ? Math.max(settings.maxAdvanceDays, 365) : settings.maxAdvanceDays;
  if (ahead > maxDays * DAY_MS) {
    throw fieldError("startsAt", `Choose a date within the next ${maxDays} days`, "INVALID_TIME");
  }
};

export const assertMeetingUrl = (url, settings) => {
  const result = checkMeetingUrl(url, settings);
  if (!result.valid) throw fieldError("meeting.url", result.message, "INVALID_MEETING_URL");
  return result;
};

/*
  The meeting block after applying `input` (undefined = keep, null = clear).
  A changed link is checked and loses its "verified" mark.
*/
export const applyMeeting = (current, input, settings) => {
  if (input === undefined) return { meeting: current, linkChanged: false };
  const base = current || {};
  const next = {
    url: base.url || "", provider: base.provider || "", passcode: base.passcode || "",
    instructions: base.instructions || "", verifiedAt: base.verifiedAt || null, verifiedBy: base.verifiedBy || null,
  };
  if (input === null) return { meeting: { ...next, url: "", provider: "", passcode: "", instructions: "", verifiedAt: null, verifiedBy: null }, linkChanged: Boolean(base.url) };

  let linkChanged = false;
  if (input.url !== undefined) {
    const checked = input.url ? assertMeetingUrl(input.url, settings) : { url: "", provider: "" };
    linkChanged = checked.url !== next.url;
    next.url = checked.url;
    next.provider = checked.provider;
    if (linkChanged) { next.verifiedAt = null; next.verifiedBy = null; }
  }
  if (input.passcode !== undefined) next.passcode = input.passcode;
  if (input.instructions !== undefined) next.instructions = input.instructions;
  return { meeting: next, linkChanged };
};

/* Sessions waiting for review or published hold their time slot and their meeting link. */
export const assertNoClash = async (session) => {
  const overlapping = {
    _id: { $ne: session._id },
    deletedAt: null,
    status: { $in: [S.PENDING, S.PUBLISHED] },
    startsAt: { $lt: session.endsAt },
    endsAt: { $gt: session.startsAt },
  };

  const own = await CaGuidanceSession.findOne({ ...overlapping, host: session.host }).select("title startsAt");
  if (own) {
    throw fieldError(
      "startsAt",
      `This time overlaps "${own.title}" (${whenIst(own.startsAt)}).`,
      "TIME_CONFLICT", 409
    );
  }

  // Two different hosts in one room at one time is a mistake or a copied link. Their title is not revealed.
  if (session.meeting.url && (await CaGuidanceSession.exists({ ...overlapping, "meeting.url": session.meeting.url }))) {
    throw fieldError("meeting.url", "Another session uses this meeting link at the same time. Create a separate link.", "MEETING_URL_IN_USE", 409);
  }
};

/* Everything that must be true to be reviewed or shown to the public. */
export const assertReadyForPublic = async (session, { settings, rules, leadMinutes }) => {
  if (!session.meeting?.url) throw fieldError("meeting.url", "Add the meeting link before publishing", "MEETING_URL_REQUIRED");
  assertMeetingUrl(session.meeting.url, settings); // the allowed services may have changed since it was saved
  assertPriceAllowed(rules, session.priceInr);
  assertStartTime(session.startsAt, settings, { leadMinutes, isAdmin: rules.isSessionAdmin });
  await assertNoClash(session);
};
