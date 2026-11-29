/*
  What each audience receives. publicView is built field by field on purpose: a new private field on
  the model can never leak by accident. The meeting link, passcode and instructions are NEVER public.
*/
import { CA_LEVELS, GUIDANCE_CATEGORIES, GUIDANCE_STATUS as S } from "../../../config/ca/guidance.js";
import { MEETING_PROVIDERS } from "./meetingUrl.js";
import { effectiveState, hasStarted } from "./rules.js";
import { publicGuide } from "../guide.js";

const excerpt = (text, max = 160) => {
  const flat = String(text || "").replace(/\s+/g, " ").trim();
  return flat.length <= max ? flat : `${flat.slice(0, flat.lastIndexOf(" ", max) > 80 ? flat.lastIndexOf(" ", max) : max)}…`;
};

const sessionFields = (s) => ({
  id: String(s._id),
  slug: s.slug,
  title: s.title,
  excerpt: excerpt(s.description),
  description: s.description,
  category: s.category,
  categoryLabel: GUIDANCE_CATEGORIES[s.category] || s.category,
  caLevels: [...s.caLevels],
  caLevelLabels: s.caLevels.map((k) => CA_LEVELS[k] || k),
  priceInr: s.priceInr,
  isFree: s.priceInr === 0,
  startsAt: s.startsAt,
  endsAt: s.endsAt,
  durationMinutes: s.durationMinutes,
  meetingPlatform: MEETING_PROVIDERS[s.meeting?.provider]?.label || (s.meeting?.provider ? "Online" : null),
});

/* What anyone may see: the slot and the guide's CA record. No name, no account id. */
export const publicView = (s, guideProfile) => ({ ...sessionFields(s), guide: publicGuide(guideProfile) });

const meetingView = (m) => ({
  url: m?.url || "",
  provider: m?.provider || "",
  providerLabel: MEETING_PROVIDERS[m?.provider]?.label || (m?.provider ? "Other" : ""),
  passcode: m?.passcode || "",
  instructions: m?.instructions || "",
  verified: Boolean(m?.verifiedAt),
  verifiedAt: m?.verifiedAt || null,
});

/* The buttons the frontend may show. The API checks everything again. */
export const hostActions = (s, rules) => {
  const state = effectiveState(s);
  const canEditAtAll = rules.hasPermission && !rules.disabledByAdmin;
  const canOffer = canEditAtAll && !rules.creationPaused;
  const open = ![ "deleted", "completed", S.CANCELLED, S.REMOVED ].includes(state);
  return {
    edit: canEditAtAll && open && !(state === S.PUBLISHED && hasStarted(s)),
    submit: canOffer && [S.DRAFT, S.REJECTED].includes(state) && !hasStarted(s),
    withdraw: [S.PENDING, "expired"].includes(state),
    unpublish: state === S.PUBLISHED,
    cancel: [S.PUBLISHED, S.PENDING, "expired"].includes(state),
    delete: ![S.PUBLISHED, S.REMOVED, "deleted"].includes(state),
    duplicate: canOffer && state !== "deleted",
  };
};

export const hostView = (s) => ({
  ...sessionFields(s),
  state: effectiveState(s),
  statusNote: s.statusNote,
  meeting: meetingView(s.meeting),
  revision: s.revision,
  submittedAt: s.submittedAt,
  publishedAt: s.publishedAt,
  cancelledAt: s.cancelledAt,
  createdAt: s.createdAt,
  updatedAt: s.updatedAt,
});

/* `s.host` must be populated. Admins see who the guide is. */
export const adminView = (s) => ({
  ...hostView(s),
  host: s.host?.email
    ? { id: String(s.host._id), name: s.host.name, email: s.host.email, role: s.host.role, status: s.host.toSafeObject().status }
    : { id: String(s.host?._id || s.host), name: "", email: "", role: null, status: null },
  guide: publicGuide(s.host?.guideProfile),
  reviewedAt: s.reviewedAt,
  deletedAt: s.deletedAt,
});

/* ---------- batch creation ---------- */
export const batchSummary = (sessions, dryRun) => ({
  dryRun,
  created: dryRun ? 0 : sessions.length,
  count: sessions.length,
  // "draft", "pending_review" or "published": the same for every session in a batch.
  status: sessions[0].status,
});

/* For a dry run: what would be created. */
export const previewOf = (s, index) => ({
  index, title: s.title, startsAt: s.startsAt, endsAt: s.endsAt, priceInr: s.priceInr,
});
