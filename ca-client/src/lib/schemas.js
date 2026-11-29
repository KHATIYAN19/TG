/* Instant feedback in the browser. The server (backend/controllers/ca/schemas.js) has the final say. */
import { z } from "zod";

import { DEFAULT_DIAL, digitsOf, mobileProblem } from "../config/countries.js";

export const PASSWORD_RULES = [
  { label: "8+ characters", test: (v) => v.length >= 8 },
  { label: "Uppercase letter", test: (v) => /[A-Z]/.test(v) },
  { label: "Lowercase letter", test: (v) => /[a-z]/.test(v) },
  { label: "A number", test: (v) => /\d/.test(v) },
  { label: "A symbol", test: (v) => /[^A-Za-z0-9]/.test(v) },
];

const email = z.string().trim().toLowerCase().max(120).pipe(z.email("Enter a valid email"));
const name = z.string().trim().min(2, "Enter your name").max(80, "Name is too long");
const newPassword = z
  .string()
  .refine((v) => new TextEncoder().encode(v).length <= 72, "Password is too long (72 characters at most)")
  .refine((v) => PASSWORD_RULES.every((rule) => rule.test(v)), "Your password does not meet all the rules");
const countryCode = z.string().default(DEFAULT_DIAL);
const mobile = z.string();
const acceptTerms = z.boolean().refine((v) => v === true, "Please accept the terms to continue");

const checkMobile = (v, ctx) => {
  const problem = mobileProblem(v.countryCode, v.mobile);
  if (problem) ctx.addIssue({ code: "custom", path: ["mobile"], message: problem });
};
const passwordsMatch = [
  (v) => v.password === v.confirmPassword,
  // `when` lets this show up even while other fields are still wrong.
  { path: ["confirmPassword"], message: "Passwords do not match", when: () => true },
];

export const loginSchema = z.object({ email, password: z.string().min(1, "Enter your password").max(128) });

export const signupSchema = z
  .object({ name, email, countryCode, mobile, password: newPassword, confirmPassword: z.string().min(1, "Re-enter your password"), acceptTerms })
  .superRefine(checkMobile)
  .refine(...passwordsMatch)
  .transform((v) => ({ ...v, mobile: digitsOf(v.mobile) }));

export const googleProfileSchema = z
  .object({ name, countryCode, mobile, acceptTerms })
  .superRefine(checkMobile)
  .transform((v) => ({ ...v, mobile: digitsOf(v.mobile) }));

export const forgotSchema = z.object({ email });

export const resetSchema = z
  .object({ password: newPassword, confirmPassword: z.string().min(1, "Re-enter your password") })
  .refine(...passwordsMatch);

export const bookingSchema = z
  .object({
    name, email, countryCode, mobile,
    preparingFor: z.string().min(1, "Choose what you are preparing for"),
    stage: z.string().min(1, "Choose where you are right now"),
    questions: z.string().max(2000, "Keep your questions under 2000 characters"),
    acceptTerms,
  })
  .superRefine(checkMobile)
  .transform((v) => ({ ...v, mobile: digitsOf(v.mobile) }));
