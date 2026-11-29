import { z } from "zod";

import { DEFAULT_DIAL, digitsOf, isKnownDial, mobileProblem } from "../../utils/phone.js";

export const emailField = z.string().trim().toLowerCase().max(120).pipe(z.email("Enter a valid email"));
export const nameField = z.string().trim().min(2, "Enter your name").max(80);
const otp = z.string().regex(/^\d{6}$/, "Enter the 6-digit code");
const challengeId = z.string().regex(/^[a-f0-9]{48}$/, "Invalid request. Please start again.");

export const passwordRule = z
  .string()
  .min(8, "Password must be at least 8 characters")
  // bcrypt silently ignores everything after 72 bytes.
  .refine((v) => Buffer.byteLength(v, "utf8") <= 72, "Password is too long (72 characters at most)")
  .regex(/[A-Z]/, "Add an uppercase letter")
  .regex(/[a-z]/, "Add a lowercase letter")
  .regex(/\d/, "Add a number")
  .regex(/[^A-Za-z0-9]/, "Add a special character");

const passwordsMatch = (field) => [
  (v) => v[field] === v.confirmPassword,
  { path: ["confirmPassword"], message: "Passwords do not match" },
];

const countryCode = z.string().trim().default(DEFAULT_DIAL).refine(isKnownDial, "Choose a valid country code");
const mobile = z.string({ error: "Enter your mobile number" }).max(20).transform(digitsOf);
const acceptTerms = z.literal(true, { error: "Please accept the terms to continue" });

const checkMobile = (v, ctx) => {
  const problem = v.mobile ? mobileProblem(v.countryCode, v.mobile) : "Enter your mobile number";
  if (problem) ctx.addIssue({ code: "custom", path: ["mobile"], message: problem });
};

/* Everyone signs up the same way. There is no role field: unknown keys are dropped by zod. */
export const signupSchema = z
  .object({ name: nameField, email: emailField, password: passwordRule, confirmPassword: z.string(), countryCode, mobile, acceptTerms })
  .superRefine(checkMobile)
  .refine(...passwordsMatch("password"));

export const googleSchema = z.object({ credential: z.string().min(20).max(4096) });

export const googleCompleteSchema = z
  .object({ signupToken: challengeId, name: nameField, countryCode, mobile, acceptTerms })
  .superRefine(checkMobile);

export const loginSchema = z.object({
  email: emailField,
  password: z.string().min(1, "Enter your password").max(128),
});

export const challengeSchema = z.object({ challengeId });
export const verifySchema = z.object({ challengeId, otp });
export const verifyLoginSchema = z.object({ challengeId, otp, rememberDevice: z.boolean().default(false) });
export const forgotSchema = z.object({ email: emailField });

export const resetSchema = z
  .object({ challengeId, otp, password: passwordRule, confirmPassword: z.string() })
  .refine(...passwordsMatch("password"));

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "Enter your current password").max(128),
    newPassword: passwordRule,
    confirmPassword: z.string(),
  })
  .refine(...passwordsMatch("newPassword"))
  .refine((v) => v.currentPassword !== v.newPassword, {
    path: ["newPassword"],
    message: "Choose a password different from the current one",
  });
