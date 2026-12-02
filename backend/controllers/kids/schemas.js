import { z } from "zod";

import { KIDS_STATUSES, KIDS_ROLES } from "../../config/kids.js";
import { DIAL_CODES, buyerMobileProblem } from "../../config/kidsDialCodes.js";
import { DEFAULT_DIAL, digitsOf, isKnownDial } from "../../utils/phone.js";

const email = z.string().trim().toLowerCase().max(120).pipe(z.email("Enter a valid email"));
const name = z.string().trim().min(2, "Enter your name").max(80);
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

/* What every new account gives, however it signs up. The mobile number (any country) is required. */
const profileFields = {
  countryCode: z.string().trim().default(DEFAULT_DIAL).refine((v) => DIAL_CODES.has(v), "Choose a valid country code"),
  mobile: z.string({ error: "Enter your mobile number" }).max(20).transform((v) => digitsOf(v)),
  isAdult: z.literal(true, { error: "You must be a parent or guardian aged 18 or older to create an account" }),
};
const checkMobile = (v, ctx) => {
  const problem = DIAL_CODES.has(v.countryCode) ? buyerMobileProblem(v.countryCode, v.mobile) : "";
  if (problem) ctx.addIssue({ code: "custom", path: ["mobile"], message: problem });
};

/* Adding or changing the number on an account that is already signed in. */
export const mobileSchema = z
  .object({ countryCode: profileFields.countryCode, mobile: profileFields.mobile })
  .superRefine(checkMobile);

export const signupSchema = z
  .object({ name, email, password: passwordRule, confirmPassword: z.string(), ...profileFields })
  .superRefine(checkMobile)
  .refine(...passwordsMatch("password"));

export const googleSchema = z.object({ credential: z.string().min(20).max(4096) });
export const googleCompleteSchema = z.object({ challengeId, name, ...profileFields }).superRefine(checkMobile);

export const loginSchema = z.object({
  email,
  password: z.string().min(1, "Enter your password").max(128),
});

export const challengeSchema = z.object({ challengeId });
export const verifySchema = z.object({ challengeId, otp });
export const verifyLoginSchema = z.object({ challengeId, otp, rememberDevice: z.boolean().default(false) });
export const forgotSchema = z.object({ email });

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

export const listUsersSchema = z.object({
  search: z.string().trim().max(120).optional(),
  role: z.enum(Object.values(KIDS_ROLES)).optional(),
  status: z.enum(Object.values(KIDS_STATUSES)).optional(),
  active: z.enum(["30d", "never"]).optional(), // signed in during the last 30 days, or never
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const userUpdateSchema = z.strictObject({
  name,
  email,
  countryCode: z.string().trim().refine((v) => v === "" || isKnownDial(v), "Choose a valid country code"),
  mobile: z.string().max(20).transform((v) => digitsOf(v) || ""),
  role: z.enum(Object.values(KIDS_ROLES)),
  status: z.enum(Object.values(KIDS_STATUSES)),
  emailVerified: z.boolean(),
}).partial();

export const userStatusSchema = z.object({ status: z.enum(Object.values(KIDS_STATUSES)) });
