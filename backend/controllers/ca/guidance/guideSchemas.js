import { z } from "zod";

import {
  ARTICLESHIP_STATUS, CURRENT_STATUS, EXAM_MONTHS, FIRM_TYPES, FOUNDATION_RESULTS, GUIDE_LANGUAGES, GUIDE_LIMITS as L,
} from "../../../config/ca/guide.js";

const keys = (o) => Object.keys(o);
const clean = (v) => v.replace(/[\u0000-\u001f\u007f‪-‮⁦-⁩]/g, " ").trim();
const line = (min, max, label) =>
  z.string({ error: `Enter ${label}` }).transform(clean)
    .pipe(z.string().min(min, `${label}: write at least ${min} characters`).max(max, `${label}: use at most ${max} characters`));

/*
  Students must not learn who the guide is from this text, and contact details here would let them
  book around the platform: emails, links, handles and phone numbers are refused.
*/
const CONTACT = /(@|https?:|www\.|\b(?:\+?\d[\s-]?){8,}\b|\b(?:linkedin|instagram|telegram|whatsapp|youtube)\b)/i;
const anonymous = (schema) => schema.refine((v) => !CONTACT.test(v), "Remove contact details, links and social media names");

const attempts = z.number({ error: "Enter the number of attempts" }).int("Enter a whole number")
  .min(1, "At least 1 attempt").max(L.maxAttempts, `At most ${L.maxAttempts}`);
const year = z.number().int().min(L.firstExamYear, `Year must be ${L.firstExamYear} or later`)
  .refine((v) => v <= new Date().getFullYear(), "The year cannot be in the future");
const passed = { attempts: attempts.optional(), month: z.enum(keys(EXAM_MONTHS)).optional(), year: year.optional() };

const group = z.strictObject({ cleared: z.boolean(), ...passed });
const grouped = z.strictObject({ group1: group, group2: group });

export const guideProfileSchema = z
  .strictObject({
    headline: anonymous(line(...L.headline, "Headline")),
    about: anonymous(line(...L.about, "About you")),
    currentStatus: z.enum(keys(CURRENT_STATUS), { error: "Choose where you are today" }),
    foundation: z.strictObject({ result: z.enum(keys(FOUNDATION_RESULTS), { error: "Choose your Foundation result" }), ...passed }),
    intermediate: grouped,
    final: grouped,
    articleship: z.strictObject({
      status: z.enum(keys(ARTICLESHIP_STATUS), { error: "Choose your articleship status" }),
      firmType: z.enum(keys(FIRM_TYPES)).optional(),
    }),
    achievements: z.array(anonymous(line(...L.achievement, "Achievement"))).max(L.maxAchievements, `At most ${L.maxAchievements}`).default([]),
    languages: z.array(z.enum(keys(GUIDE_LANGUAGES))).min(1, "Choose at least one language").transform((v) => [...new Set(v)]),
  })
  .superRefine((v, ctx) => {
    const need = (path) => ctx.addIssue({ code: "custom", path, message: "Enter the number of attempts" });
    if (v.foundation.result === "cleared" && !v.foundation.attempts) need(["foundation", "attempts"]);
    for (const level of ["intermediate", "final"]) {
      for (const g of ["group1", "group2"]) if (v[level][g].cleared && !v[level][g].attempts) need([level, g, "attempts"]);
    }
    const cleared = v.foundation.result === "cleared" ||
      ["intermediate", "final"].some((l) => v[l].group1.cleared || v[l].group2.cleared);
    if (!cleared) ctx.addIssue({ code: "custom", path: ["foundation", "result"], message: "You need at least Foundation or one group cleared to guide others" });
  })
  // Numbers left over from a result that was un-ticked are not stored.
  .transform((v) => {
    const only = (block, keep) => (keep ? block : Object.fromEntries(Object.entries(block).filter(([k]) => !["attempts", "month", "year"].includes(k))));
    const levels = (l) => ({ group1: only(v[l].group1, v[l].group1.cleared), group2: only(v[l].group2, v[l].group2.cleared) });
    return {
      ...v,
      foundation: only(v.foundation, v.foundation.result === "cleared"),
      intermediate: levels("intermediate"),
      final: levels("final"),
      articleship: v.articleship.status === "not_started" ? { status: "not_started" } : v.articleship,
    };
  });

export const verifySchema = z.object({ verified: z.boolean() });
