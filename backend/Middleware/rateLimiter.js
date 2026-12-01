import { Ratelimit } from "@upstash/ratelimit";
import redis from "../utils/redis.js";
import { memoryLimit } from "./memoryLimit.js";
import { isSignedCaAdminRequest } from "../services/ca/adminTraffic.js";

/* =====================================================
   CONFIGURATION
===================================================== */

const createRateLimiter = (
  prefix,
  requests,
  window
) => {
  return new Ratelimit({
    redis,
    limiter: Ratelimit.slidingWindow(
      requests,
      window
    ),
    // Analytics would add extra Redis commands to EVERY limited request;
    // nothing reads them, so it is off to keep Redis cost down.
    analytics: false,
    prefix: `targettrek:ratelimit:${prefix}`,
  });
};

/* =====================================================
   RATE LIMIT DEFINITIONS
===================================================== */

// Existing global limit: 50 requests per minute.
const globalLimiter = createRateLimiter(
  "global",
  50,
  "1 m"
);

// Kids store (shop and its admin): more headroom, counted apart from the rest of the site. An admin screen
// makes several calls, and a team on one office network shares one IP.
const kidsStoreLimiter = createRateLimiter(
  "kids-store",
  150,
  "1 m"
);

// Login: 10 attempts per 15 minutes.
const loginRateLimit = createRateLimiter(
  "login",
  10,
  "15 m"
);

// OTP verification: 10 attempts per 10 minutes.
const otpVerifyRateLimit = createRateLimiter(
  "otp-verify",
  10,
  "10 m"
);

// OTP resend: 3 requests per 10 minutes.
const otpResendRateLimit = createRateLimiter(
  "otp-resend",
  3,
  "10 m"
);

// Refresh: 30 requests per minute.
// Every page load makes one refresh call, so quick reloads (or several people behind one office / mobile
// IP) need headroom. A refresh only works with a valid 256-bit cookie, so a higher cap cannot be abused.
const refreshRateLimit = createRateLimiter(
  "refresh",
  120,
  "1 m"
);

// Password setup/reset: 5 attempts per 15 minutes.
const passwordSetupRateLimit = createRateLimiter(
  "password-setup",
  5,
  "15 m"
);

/* =====================================================
   CLIENT IP RESOLUTION
===================================================== */

const getClientIp = (req) => {
  // Express resolves req.ip using the configured
  // trust proxy setting. Never independently trust
  // an arbitrary X-Forwarded-For header.
  return (
    req.ip ||
    req.socket.remoteAddress ||
    "unknown"
  );
};

/* =====================================================
   REDIS RATE LIMIT MIDDLEWARE
===================================================== */

const createMiddleware = (
  limiter,
  options = {}
) => {
  const {
    skip = () => false,
    failClosed = true,
    getIdentifier = getClientIp,
  } = options;

  return async (req, res, next) => {
    try {
      if (skip(req)) {
        return next();
      }

      const identifier = String(
        getIdentifier(req)
      );

      const {
        success,
        limit,
        remaining,
        reset,
      } = await limiter.limit(identifier);

      /* ===== RESPONSE HEADERS ===== */

      res.setHeader(
        "X-RateLimit-Limit",
        limit
      );

      res.setHeader(
        "X-RateLimit-Remaining",
        remaining
      );

      res.setHeader(
        "X-RateLimit-Reset",
        reset
      );

      if (!success) {
        const retryAfter = Math.max(
          1,
          Math.ceil(
            (reset - Date.now()) / 1000
          )
        );

        res.setHeader(
          "Retry-After",
          retryAfter
        );

        return res.status(429).json({
          success: false,
          message:
            "Too many requests. Please try again later.",
          code: "RATE_LIMIT_EXCEEDED",
          retryAfter,
        });
      }

      return next();

    } catch (error) {
      console.error(
        "Rate limiter error:",
        error
      );

      // Authentication endpoints must not bypass
      // rate limits when Redis is unavailable.
      if (failClosed) {
        return res.status(503).json({
          success: false,
          message:
            "Service temporarily unavailable. Please try again.",
          code: "RATE_LIMIT_UNAVAILABLE",
        });
      }

      // Preserve existing fail-open behavior
      // for ordinary non-authentication APIs.
      return next();
    }
  };
};

/* =====================================================
   GLOBAL RATE LIMITER
===================================================== */

const siteRateLimiter = createMiddleware(
  globalLimiter,
  {
    failClosed: false,

    skip: (req) => {
      const path = req.path;

      // Payment gateway webhook must not be blocked
      // by the IP-based global limiter.
      if (
        path.startsWith(
          "/payment/cashfree/webhook"
        )
      ) {
        return true;
      }

      // Avoid using global IP-based limits on auth
      // endpoints. Dedicated limiters apply below.
      if (
        path === "/api/auth" ||
        path.startsWith("/api/auth/")
      ) {
        return true;
      }

      // CA admin dashboard: signed-in admin calls have their own per-account limit.
      if (isSignedCaAdminRequest(req)) {
        return true;
      }

      // Health checks should remain lightweight.
      if (
        path === "/" ||
        path === "/health"
      ) {
        return true;
      }

      return false;
    },
  }
);

const storeRateLimiter = createMiddleware(
  kidsStoreLimiter,
  {
    failClosed: false,
  }
);

/*
  The kids home page's top cards: public, read-only and answered from memory, and the first thing a visitor
  waits for. Counted in memory, so it doesn't wait for Redis. Roomy, as many phones can share one address.
*/
const homeHeroLimiter = memoryLimit({ limit: 600 });
const isHomeHero = (req) => (req.method === "GET" || req.method === "HEAD") && req.path === "/api/kids/store/hero";

// Every request gets one of these.
export const globalRateLimiter = (req, res, next) => {
  if (isHomeHero(req)) return homeHeroLimiter(req, res, next);
  return (req.path.startsWith("/api/kids/") ? storeRateLimiter : siteRateLimiter)(req, res, next);
};

/* =====================================================
   LOGIN RATE LIMITER
===================================================== */

export const loginLimiter = createMiddleware(
  loginRateLimit,
  {
    failClosed: true,
  }
);

/* =====================================================
   OTP VERIFICATION RATE LIMITER
===================================================== */

export const otpLimiter = createMiddleware(
  otpVerifyRateLimit,
  {
    failClosed: true,
  }
);

/* =====================================================
   OTP RESEND RATE LIMITER
===================================================== */

export const otpResendLimiter = createMiddleware(
  otpResendRateLimit,
  {
    failClosed: true,
  }
);

/* =====================================================
   TOKEN REFRESH RATE LIMITER
===================================================== */

export const refreshLimiter = createMiddleware(
  refreshRateLimit,
  {
    failClosed: true,
  }
);

/* =====================================================
   PASSWORD SETUP / RESET RATE LIMITER
===================================================== */

export const passwordSetupLimiter = createMiddleware(
  passwordSetupRateLimit,
  {
    failClosed: true,
  }
);

/* =====================================================
   ANALYTICS TRACKING RATE LIMITER

   Separate from the global limiter so heartbeats never
   use up a visitor's quota for real API calls. Fails
   open: analytics must not block the website.
===================================================== */

const analyticsTrackRateLimit = createRateLimiter(
  "analytics-track",
  120,
  "1 m"
);

export const analyticsTrackLimiter = createMiddleware(
  analyticsTrackRateLimit,
  {
    failClosed: false,
  }
);

/* =====================================================
   PUBLIC FORM SUBMISSIONS (contact, leads, interview
   experiences, reviews): 5 per 10 minutes per IP.
===================================================== */

const publicFormRateLimit = createRateLimiter(
  "public-form",
  5,
  "10 m"
);

export const publicFormLimiter = createMiddleware(
  publicFormRateLimit,
  {
    failClosed: false,
  }
);

/* =====================================================
   PREP BUDDY ARENA
===================================================== */

// Signup / email-OTP endpoints: strict, per IP, fail closed.
const arenaSignupRateLimit = createRateLimiter(
  "arena-signup",
  12,
  "15 m"
);

export const arenaSignupLimiter = createMiddleware(
  arenaSignupRateLimit,
  {
    failClosed: true,
  }
);

// Authenticated write actions (requests, blocks, reports,
// payments): per user, not per IP, so shared campus
// networks are not punished.
const arenaWriteRateLimit = createRateLimiter(
  "arena-write",
  30,
  "1 m"
);

export const arenaWriteLimiter = createMiddleware(
  arenaWriteRateLimit,
  {
    failClosed: false,
    getIdentifier: (req) =>
      req.user?.id || getClientIp(req),
  }
);

// Forgot-password endpoints (request code + reset): per IP, fail closed.
const arenaPasswordRateLimit = createRateLimiter(
  "arena-password",
  10,
  "15 m"
);

export const arenaPasswordLimiter = createMiddleware(
  arenaPasswordRateLimit,
  {
    failClosed: true,
  }
);

// Signup / resend / forgot-password OTP emails: 5 codes per 24 hours,
// counted separately per IP, per email and per mobile number.
export const arenaOtpRateLimit = createRateLimiter(
  "arena-otp",
  5,
  "24 h"
);
