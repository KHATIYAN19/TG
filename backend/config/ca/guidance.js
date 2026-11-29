/*
  GUIDANCE SESSIONS are NOT classes. ONE student books ONE time slot with a guide to ask THEIR OWN
  questions: doubts, study plans, exam nerves, articleship, career.

  The choices and limits. Add a category or level here and the validation, filters and
  GET /api/ca/guidance-sessions/options all pick it up. Never rename a key once sessions use it.
  What describes the GUIDE (results, attempts, languages) is in config/ca/guide.js.
*/
const options = (entries) => Object.freeze(Object.fromEntries(entries));

/* What the student wants guidance ON. Keys are stored; change only the labels. */
export const GUIDANCE_CATEGORIES = options([
  ["study_planning", "Study planning"],
  ["subject_guidance", "Subject doubts and difficulties"],
  ["exam_strategy", "Exam strategy and attempt planning"],
  ["revision", "Revision plan"],
  ["articleship", "Articleship"],
  ["career", "Career and placements"],
  ["motivation", "Stress and motivation"],
  ["other", "Something else"],
]);

export const CA_LEVELS = options([
  ["foundation", "Foundation"],
  ["intermediate", "Intermediate"],
  ["articleship", "Articleship"],
  ["final", "Final"],
]);

/*
  Stored states.
    draft           private, being prepared
    pending_review  waiting for an admin
    published       visible to everyone while it has not ended
    rejected        an admin asked for changes
    cancelled       will not happen (final)
    removed         taken down by an admin; only an admin can bring it back
  Shown but never stored: "completed" (published and over), "expired" (start passed while waiting
  for review), "deleted".
*/
export const GUIDANCE_STATUS = Object.freeze({
  DRAFT: "draft",
  PENDING: "pending_review",
  PUBLISHED: "published",
  REJECTED: "rejected",
  CANCELLED: "cancelled",
  REMOVED: "removed",
});

export const FIELD_LIMITS = Object.freeze({
  minDurationMinutes: 15,
  maxDurationMinutes: 480,
  maxPriceInr: 100000,
  maxBatchSize: 60, // slots created in one request
});

/* Starting values. Admins change them with PUT /api/ca/admin/guidance-settings. */
export const DEFAULT_GUIDANCE_SETTINGS = Object.freeze({
  creationEnabled: true, // master switch for everyone except session admins
  requireReview: true, // a host's session goes public only after an admin approves it
  allowPaid: false, // hosts may set a price above 0
  maxPriceInr: 5000,
  maxOpenSessions: 100, // per host: drafts, waiting and upcoming sessions
  minLeadMinutes: 60, // a session must be published at least this long before it starts
  maxAdvanceDays: 180,
  allowedProviders: Object.freeze(["google_meet", "zoom", "teams"]),
  extraMeetingDomains: Object.freeze([]), // exact host names, e.g. "meet.mycompany.com"
});
