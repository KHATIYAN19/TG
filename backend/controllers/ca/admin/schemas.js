import { z } from "zod";

import { CA_ROLE_KEYS, CA_STATUSES } from "../../../config/ca/roles.js";
import { DEFAULT_DIAL, digitsOf, isKnownDial, mobileProblem } from "../../../utils/phone.js";
import { AUDIT } from "../../../services/ca/admin/audit.js";
import { SORTS } from "../../../services/ca/admin/userQuery.js";
import { emailField, nameField } from "../schemas.js";

const DAY_MS = 86400000;
export const MAX_SUSPEND_DAYS = 365;
export const MAX_BULK = 50;

const objectId = z.string().regex(/^[a-f0-9]{24}$/i, "Invalid identifier");
const role = z.enum(CA_ROLE_KEYS, { error: "Choose a valid role" });
const note = z.string().trim().max(300);
const reasonRequired = z.string({ error: "Give a reason" }).trim().min(3, "Give a reason (at least 3 characters)").max(300);
const notify = z.boolean().default(true);
const flag = z.enum(["true", "false"]).transform((v) => v === "true");
const dateParam = z
  .string()
  .max(40)
  .refine((v) => !Number.isNaN(Date.parse(v)), "Use a date like 2026-11-28")
  .transform((v) => ({ date: new Date(v), dayOnly: /^\d{4}-\d{2}-\d{2}$/.test(v) }));
const page = z.coerce.number().int().min(1).max(100000).default(1);
const limit = z.coerce.number().int().min(1).max(100).default(20);

const filterShape = {
  search: z.string().trim().max(120).optional(),
  role: role.optional(),
  status: z.enum(Object.values(CA_STATUSES)).optional(),
  signupMethod: z.enum(["email", "google", "invite", "cli"]).optional(),
  googleLinked: flag.optional(),
  neverLoggedIn: flag.optional(),
  createdFrom: dateParam.optional(),
  createdTo: dateParam.optional(),
  sort: z.enum(Object.keys(SORTS)).default("newest"),
};

export const listUsersSchema = z.object({ ...filterShape, page, limit });
export const exportUsersSchema = z.object(filterShape);

export const createUserSchema = z
  .object({
    name: nameField,
    email: emailField,
    role: role.optional(),
    countryCode: z.string().trim().default(DEFAULT_DIAL).refine(isKnownDial, "Choose a valid country code"),
    mobile: z.string().max(20).optional().transform((v) => digitsOf(v) || undefined),
  })
  .superRefine((v, ctx) => {
    const problem = v.mobile ? mobileProblem(v.countryCode, v.mobile) : "";
    if (problem) ctx.addIssue({ code: "custom", path: ["mobile"], message: problem });
  });

/* Email is not editable: it is the login identity. */
export const updateUserSchema = z
  .strictObject({
    name: nameField.optional(),
    countryCode: z.string().trim().refine(isKnownDial, "Choose a valid country code").optional(),
    mobile: z.string().max(20).transform(digitsOf).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "Nothing to change");

/* Send `days` (1-365) OR `until` (a future date and time). */
export const suspendSchema = z
  .object({
    days: z.number().int().min(1).max(MAX_SUSPEND_DAYS).optional(),
    until: z.iso.datetime({ offset: true, error: "Use a date and time like 2026-12-31T18:30:00Z" }).optional(),
    reason: reasonRequired,
    notify,
  })
  .refine((v) => Boolean(v.days) !== Boolean(v.until), { path: ["days"], message: "Send either days or until" })
  .transform(({ days, until, ...rest }) => ({
    ...rest,
    until: days ? new Date(Date.now() + days * DAY_MS) : new Date(until),
  }))
  .refine((v) => v.until.getTime() > Date.now() && v.until.getTime() <= Date.now() + MAX_SUSPEND_DAYS * DAY_MS + 60000, {
    path: ["until"],
    message: `The end must be in the future, within ${MAX_SUSPEND_DAYS} days`,
  });

export const reasonedActionSchema = z.object({ reason: reasonRequired, notify });
export const liftSchema = z.object({ reason: note.default(""), notify });
export const optionalReasonSchema = z.object({ reason: note.default("") });
export const roleSchema = z.object({ role, reason: note.default("") });

export const purgeSchema = z.object({
  confirmEmail: z.string().trim().toLowerCase().max(120),
  reason: reasonRequired,
});

export const bulkSchema = z
  .object({
    action: z.enum(["suspend", "block", "reactivate", "logout"]),
    userIds: z.array(objectId).min(1, "Choose at least one user").max(MAX_BULK, `Choose at most ${MAX_BULK} users`)
      .transform((ids) => [...new Set(ids.map((id) => id.toLowerCase()))]),
    days: z.number().int().min(1).max(MAX_SUSPEND_DAYS).optional(),
    reason: note.default(""),
    notify,
  })
  .refine((v) => v.action !== "suspend" || v.days, { path: ["days"], message: "Send the number of days" })
  .refine((v) => !["suspend", "block"].includes(v.action) || v.reason.length >= 3, {
    path: ["reason"],
    message: "Give a reason (at least 3 characters)",
  });

export const noteSchema = z.object({ text: z.string().trim().min(1, "Write a note").max(1000) });

export const auditQuerySchema = z.object({
  action: z.enum(Object.values(AUDIT)).optional(),
  actorId: objectId.optional(),
  targetId: objectId.optional(),
  sessionId: objectId.optional(),
  from: dateParam.optional(),
  to: dateParam.optional(),
  page,
  limit,
});
