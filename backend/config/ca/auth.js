import crypto from "node:crypto";

import { authConfig } from "../auth.js";
import { envInt } from "../../utils/limits.js";
import { CA_PRODUCT } from "./product.js";

const { slug } = CA_PRODUCT;

export const caAuthConfig = Object.freeze({
  accessTtl: process.env.CA_ACCESS_TTL || "15m",
  // How long a just-replaced refresh token still works (lost responses, parallel tabs).
  refreshRotateMinSeconds: envInt("CA_REFRESH_ROTATE_MIN_SECONDS", 60),
  refreshGraceSeconds: envInt("CA_REFRESH_GRACE_SECONDS", 60),
  trustedDeviceDays: envInt("CA_TRUSTED_DEVICE_DAYS", 30),

  otpMinutes: envInt("CA_OTP_MINUTES", 10),
  otpMaxAttempts: envInt("CA_OTP_MAX_ATTEMPTS", 5),
  otpMaxSends: 4, // first email + 3 resends
  otpResendCooldownSeconds: envInt("CA_OTP_COOLDOWN_SECONDS", 60),
  otpPerEmailHour: envInt("CA_OTP_PER_EMAIL_HOUR", 5),
  otpPerEmailDay: envInt("CA_OTP_PER_EMAIL_DAY", 15),

  maxLoginAttempts: envInt("CA_MAX_LOGIN_ATTEMPTS", 5),
  loginLockMinutes: envInt("CA_LOGIN_LOCK_MINUTES", 15),
});

/* Roles that need an emailed code when they log in from a browser that is not remembered.
   CA_LOGIN_OTP_ROLES=admin  ("*" = every role, empty = nobody). Same rule as LOGIN_OTP_ROLES. */
export const caNeedsLoginOtp = (role) => {
  const roles = String(process.env.CA_LOGIN_OTP_ROLES || "")
    .split(",")
    .map((r) => r.trim().toLowerCase())
    .filter(Boolean);
  return roles.includes("*") || roles.includes(String(role).toLowerCase());
};

/* A signing key of its own, so tokens from other products can never be used here (or the reverse).
   CA_JWT_SECRET if set (32+ chars), otherwise derived one-way from JWT_SECRET. */
export const caSecret = (() => {
  const own = process.env.CA_JWT_SECRET;
  if (own) {
    if (own.length < 32) throw new Error("CA_JWT_SECRET must have at least 32 characters");
    return own;
  }
  return crypto.createHmac("sha256", authConfig.jwtSecret).update(`${slug}:auth:v1`).digest("hex");
})();

export const caCookieNames = Object.freeze({
  refresh: `${authConfig.secureCookies ? "__Host-" : ""}${slug}_refresh`,
  device: `${authConfig.secureCookies ? "__Host-" : ""}${slug}_device`,
});
