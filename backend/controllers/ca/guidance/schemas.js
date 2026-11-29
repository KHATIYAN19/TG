import { z } from "zod";

import {
  CA_LEVELS, FIELD_LIMITS as L, GUIDANCE_CATEGORIES, GUIDANCE_STATUS,
} from "../../../config/ca/guidance.js";
import { PROVIDER_KEYS } from "../../../services/ca/guidance/meetingUrl.js";
import { PUBLIC_SORTS } from "../../../services/ca/guidance/queries.js";

const keys = (object) => Object.keys(object);
const objectId = z.string().regex(/^[a-f0-9]{24}$/i, "Invalid identifier");
const revision = z.number().int().min(0);

/* Plain text only: invisible control characters are dropped (new lines and tabs stay).
   Frontends must show it as text, never as HTML. */
const clean = (v) => v.replace(/[\u0000-\u0008\u000b-\u001f\u007f‪-‮⁦-⁩]/g, "").trim();
const text = (min, max, label) =>
  z.string({ error: `Enter ${label}` }).transform(clean).pipe(
    z.string().min(min, `${label}: write at least ${min} characters`).max(max, `${label}: use at most ${max} characters`)
  );
const optionalText = (max) => z.string().max(max * 2).transform(clean).pipe(z.string().max(max, `Use at most ${max} characters`));
const unique = (list) => [...new Set(list)];

const meeting = z
  .strictObject({
    url: z.string().max(1000).optional(),
    passcode: optionalText(60).optional(),
    instructions: optionalText(1000).optional(),
  })
  .nullable();

/* No defaults here: an edit must only touch what was sent. */
const fields = {
  title: text(5, 120, "Title"),
  description: text(30, 3000, "Description"),
  category: z.enum(keys(GUIDANCE_CATEGORIES), { error: "Choose a topic" }),
  caLevels: z.array(z.enum(keys(CA_LEVELS)), { error: "Choose at least one CA level" })
    .min(1, "Choose at least one CA level").max(keys(CA_LEVELS).length).transform(unique),
  priceInr: z.number({ error: "Enter the price in whole rupees" }).int("Use whole rupees").min(0).max(L.maxPriceInr),
  startsAt: z.iso
    .datetime({ offset: true, error: "Use a date and time with a time zone, like 2026-12-05T18:30:00+05:30" })
    .transform((v) => new Date(v)),
  durationMinutes: z.number({ error: "Enter the length in minutes" }).int()
    .min(L.minDurationMinutes, `At least ${L.minDurationMinutes} minutes`)
    .max(L.maxDurationMinutes, `At most ${L.maxDurationMinutes} minutes`),
  meeting,
};

const createShape = { ...fields, priceInr: fields.priceInr.default(0), meeting: meeting.optional() };

// strictObject: sending "status", "host" or any other extra field is an error, never silently used.
export const createSchema = z.strictObject({ ...createShape, submit: z.boolean().default(false) });
export const adminCreateSchema = z.strictObject({ ...createShape, hostId: objectId.optional(), publish: z.boolean().default(false) });

/* ---------- create many at once ---------- */
const sessionSchema = z.strictObject(createShape);
const partialInput = z.record(z.string(), z.unknown(), { error: "Send an object" });
const batchShape = {
  common: partialInput.default({}), // details shared by every session
  sessions: z.array(partialInput, { error: "Send a list of sessions" })
    .min(1, "Add at least one session")
    .max(L.maxBatchSize, `Add at most ${L.maxBatchSize} sessions at once`),
  dryRun: z.boolean().default(false), // check everything, save nothing
};
export const batchSchema = z.strictObject({ ...batchShape, submit: z.boolean().default(false) });
export const adminBatchSchema = z.strictObject({ ...batchShape, hostId: objectId.optional(), publish: z.boolean().default(false) });

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

/*
  Each entry = `common` with its own fields on top, then validated exactly like a single session.
  `meeting` is merged field by field, so an entry can change only the passcode and keep the shared
  link. Every other field in the entry replaces the shared one.
*/
export const expandBatch = ({ common, sessions }) =>
  sessions.map((entry) => {
    const merged = { ...common, ...entry };
    if (isObject(common.meeting) && isObject(entry.meeting)) merged.meeting = { ...common.meeting, ...entry.meeting };
    const result = sessionSchema.safeParse(merged);
    if (result.success) return { data: result.data };
    return {
      issues: result.error.issues.map((i) => ({
        path: (i.path.length ? i.path : i.keys?.slice(0, 1) || []).join("."),
        message: i.message,
      })),
    };
  });

export const updateSchema = z
  .strictObject({
    ...Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, v.optional()])),
    revision: revision.optional(),
  })
  .refine((v) => Object.keys(v).some((k) => k !== "revision"), "Nothing to change");

const reasonText = z.string({ error: "Give a reason" }).trim().min(3, "Give a reason (at least 3 characters)").max(500);
export const reasonSchema = z.object({ reason: reasonText, revision: revision.optional() });
export const optionalReasonSchema = z.object({ reason: z.string().trim().max(500).default(""), revision: revision.optional() });
export const submitSchema = z.object({ revision: revision.optional() });
/* Approving and verifying need the revision the admin actually looked at. */
export const reviewedSchema = z.object({ revision: z.number({ error: "Send the revision you reviewed" }).int().min(0) });
export const duplicateSchema = z.strictObject({ startsAt: fields.startsAt });
export const meetingCheckSchema = z.object({ url: z.string({ error: "Enter the meeting link" }).max(2000) });

export const bulkSchema = z
  .object({
    action: z.enum(["remove", "unpublish", "delete", "restore"]),
    ids: z.array(objectId).min(1, "Choose at least one session").max(50, "Choose at most 50 sessions").transform(unique),
    reason: z.string().trim().max(500).default(""),
  })
  .refine((v) => v.action !== "remove" || v.reason.length >= 3, { path: ["reason"], message: "Give a reason (at least 3 characters)" });

/* ---------- lists ---------- */
const flag = z.enum(["true", "false"]).transform((v) => v === "true");
const dateParam = z.string().max(40)
  .refine((v) => !Number.isNaN(Date.parse(v)), "Use a date like 2026-11-28")
  .transform((v) => ({ date: new Date(v), dayOnly: /^\d{4}-\d{2}-\d{2}$/.test(v) }));
const page = z.coerce.number().int().min(1).max(10000).default(1);

const filters = {
  search: z.string().trim().max(120).optional(),
  category: z.enum(keys(GUIDANCE_CATEGORIES)).optional(),
  level: z.enum(keys(CA_LEVELS)).optional(),
  free: flag.optional(),
  from: dateParam.optional(),
  to: dateParam.optional(),
  page,
};
const STATES = [...Object.values(GUIDANCE_STATUS), "completed", "expired", "deleted"];

export const publicListSchema = z.object({
  ...filters,
  sort: z.enum(keys(PUBLIC_SORTS)).default("soonest"),
  limit: z.coerce.number().int().min(1).max(50).default(12),
});

export const MANAGE_SORTS = Object.freeze({
  updated: { updatedAt: -1, _id: -1 },
  startsSoon: { startsAt: 1, _id: 1 },
  startsLate: { startsAt: -1, _id: -1 },
  submitted: { submittedAt: 1, _id: 1 }, // oldest waiting first: the review queue
});
const manage = {
  ...filters,
  state: z.enum(STATES).optional(),
  sort: z.enum(keys(MANAGE_SORTS)).default("updated"),
  limit: z.coerce.number().int().min(1).max(100).default(20),
};
export const hostListSchema = z.object(manage);
export const adminListSchema = z.object({ ...manage, hostId: objectId.optional(), meetingVerified: flag.optional() });
export const hostsListSchema = z.object({
  search: z.string().trim().max(120).optional(),
  page,
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

/* ---------- admin controls ---------- */
const domain = z.string().trim().toLowerCase().max(253).regex(
  /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/,
  "Enter a host name only, like meet.mycompany.com"
);
const count = (max) => z.number().int().min(0).max(max);

export const settingsSchema = z
  .strictObject({
    creationEnabled: z.boolean(),
    requireReview: z.boolean(),
    allowPaid: z.boolean(),
    maxPriceInr: count(L.maxPriceInr),
    maxOpenSessions: count(500),
    minLeadMinutes: count(10080),
    maxAdvanceDays: z.number().int().min(1).max(730),
    allowedProviders: z.array(z.enum(PROVIDER_KEYS)).transform(unique),
    extraMeetingDomains: z.array(domain).max(20).transform(unique),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, "Nothing to change");

/* For each: true / false (or a number) sets a rule for this account; null follows the platform setting. */
export const hostAccessSchema = z
  .strictObject({
    canCreate: z.boolean().nullable().optional(),
    requiresReview: z.boolean().nullable().optional(),
    allowPaid: z.boolean().nullable().optional(),
    maxOpenSessions: count(500).nullable().optional(),
    reason: z.string().trim().max(300).default(""),
  })
  .refine((v) => Object.keys(v).some((k) => k !== "reason"), "Nothing to change");

export const takeDownSchema = z.object({
  reason: reasonText,
  includeDrafts: z.boolean().default(true),
  disableHosting: z.boolean().default(false),
  notify: z.boolean().default(true),
});
