import crypto from "node:crypto";

import { authConfig } from "./auth.js";
import { envInt } from "../utils/limits.js";

/*
  KIDS STORE: product configuration (books, e-commerce and more).

  name   what people SEE (emails, API messages): the brand, thedoodle. KIDS_PRODUCT_NAME overrides it.
  slug   what the CODE uses (collections, cookies, Redis keys, /api/kids, token audience).
         Never change it after launch: it would orphan data and sign everyone out.
*/
const SLUG = "kids";

export const KIDS_ROLES = Object.freeze({ ADMIN: "admin", NORMAL: "normal" });
export const KIDS_STATUSES = Object.freeze({ ACTIVE: "active", BLOCKED: "blocked" });

export const KIDS_DOMAIN = "thedoodle.in";

export const KIDS = Object.freeze({
  slug: SLUG,
  get name() {
    return String(process.env.KIDS_PRODUCT_NAME || "").trim() || "thedoodle";
  },
});

export const kidsAuthConfig = Object.freeze({
  accessTtl: process.env.KIDS_ACCESS_TTL || "15m",
  // Sliding: every refresh pushes the expiry forward.
  refreshDays: envInt("KIDS_REFRESH_DAYS", 30),
  adminRefreshDays: envInt("KIDS_ADMIN_REFRESH_DAYS", 7),
  refreshRotateMinSeconds: envInt("KIDS_REFRESH_ROTATE_MIN_SECONDS", 60),
  refreshGraceSeconds: envInt("KIDS_REFRESH_GRACE_SECONDS", 60),
  trustedDeviceDays: envInt("KIDS_TRUSTED_DEVICE_DAYS", 30),

  otpMinutes: envInt("KIDS_OTP_MINUTES", 10),
  otpMaxAttempts: envInt("KIDS_OTP_MAX_ATTEMPTS", 5),
  otpMaxSends: 4, // first email + 3 resends
  otpResendCooldownSeconds: envInt("KIDS_OTP_COOLDOWN_SECONDS", 60),
  otpPerEmailHour: envInt("KIDS_OTP_PER_EMAIL_HOUR", 5),
  otpPerEmailDay: envInt("KIDS_OTP_PER_EMAIL_DAY", 15),

  maxLoginAttempts: envInt("KIDS_MAX_LOGIN_ATTEMPTS", 5),
  loginLockMinutes: envInt("KIDS_LOGIN_LOCK_MINUTES", 15),
});

/* Roles that need an emailed code when they log in from a browser that is not remembered.
   KIDS_LOGIN_OTP_ROLES=admin  ("*" = every role, empty = nobody). Same rule as LOGIN_OTP_ROLES. */
export const kidsNeedsLoginOtp = (role) => {
  const roles = String(process.env.KIDS_LOGIN_OTP_ROLES || "")
    .split(",")
    .map((r) => r.trim().toLowerCase())
    .filter(Boolean);
  return roles.includes("*") || roles.includes(String(role).toLowerCase());
};

/* A signing key of its own, so Target Trek tokens and kids tokens can never stand in for each other.
   KIDS_JWT_SECRET if set (32+ chars), otherwise derived one-way from JWT_SECRET. */
export const kidsSecret = (() => {
  const own = process.env.KIDS_JWT_SECRET;
  if (own) {
    if (own.length < 32) throw new Error("KIDS_JWT_SECRET must have at least 32 characters");
    return own;
  }
  return crypto.createHmac("sha256", authConfig.jwtSecret).update(`${SLUG}:auth:v1`).digest("hex");
})();

/* Google Sign-In "Web client ID". Same one as the rest of the platform unless the kids site gets its own. */
export const kidsGoogleClientId = () => String(process.env.KIDS_GOOGLE_CLIENT_ID || process.env.GOOGLE_CLIENT_ID || "").trim();

/* Online payment gateways the kids store accepts (both handled by services/payments). */
export const KIDS_GATEWAYS = Object.freeze(["razorpay", "cashfree"]);

/*
  Who the store's emails are from: always the brand, on the store's own domain, never the platform's default
  sender. The mail provider must have this domain verified. KIDS_MAIL_FROM changes the address.
*/
export const kidsMailFrom = () => ({ name: KIDS.name, address: String(process.env.KIDS_MAIL_FROM || "").trim() || `no-reply@${KIDS_DOMAIN}` });

/*
  The one service that sends every kids store email: Amazon SES. The platform's own mail setting
  (/admin/mail) and its failover don't apply, so a store email never goes out some other way.
  To change it later set KIDS_MAIL_PROVIDER = ses | resend | mailtrap, or "platform" to follow /admin/mail.
*/
export const kidsMailProvider = () => {
  const chosen = String(process.env.KIDS_MAIL_PROVIDER || "").trim().toLowerCase() || "ses";
  return chosen === "platform" ? null : chosen;
};

/*
  Order and download emails come from the purchases address, so a parent can find them again.
  The same verified domain as above. KIDS_PURCHASE_MAIL_FROM changes it. Account emails and codes stay on no-reply.
*/
export const kidsPurchaseMailFrom = () => ({ name: KIDS.name, address: String(process.env.KIDS_PURCHASE_MAIL_FROM || "").trim() || `purchases@${KIDS_DOMAIN}` });

/*
  The logo at the top of every email. Always the live public file: an inbox can't open a localhost or
  preview address, and would show a broken-picture box. KIDS_EMAIL_LOGO_URL changes it.
*/
export const kidsEmailLogoUrl = () => String(process.env.KIDS_EMAIL_LOGO_URL || "").trim() || `https://${KIDS_DOMAIN}/email-logo.png`;

/* Where buyers can write. KIDS_SUPPORT_EMAIL changes it (website: VITE_SUPPORT_EMAIL). */
export const kidsSupportEmail = () => String(process.env.KIDS_SUPPORT_EMAIL || "").trim() || `help@${KIDS_DOMAIN}`;

/* The kids website: where buyers return after paying, and where email links point. */
export const kidsFrontendUrl = () => {
  const url = String(process.env.KIDS_FRONTEND_URL || "").trim().replace(/\/+$/, "");
  if (url) return url;
  return process.env.NODE_ENV === "production" ? `https://${KIDS_DOMAIN}` : "http://localhost:5174";
};

export const kidsCookieNames = Object.freeze({
  refresh: `${authConfig.secureCookies ? "__Host-" : ""}${SLUG}_refresh`,
  device: `${authConfig.secureCookies ? "__Host-" : ""}${SLUG}_device`,
});
