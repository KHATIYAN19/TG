import jwt from "jsonwebtoken";

import { KIDS, KIDS_ROLES, kidsAuthConfig as cfg, kidsCookieNames, kidsSecret } from "../../config/kids.js";
import KidsSession from "../../models/kids/KidsSession.js";
import KidsUser from "../../models/kids/KidsUser.js";
import { authCookieBase, clearAuthCookie, deviceInfo, getIp, hashToken, randomToken } from "../../utils/authUtils.js";
import { KidsError } from "./errors.js";

const DAY_MS = 86400000;
const TOKEN_PATTERN = /^[a-f0-9]{64}$/;
const MAX_SESSIONS = 10;
const MAX_OLD_TOKENS = 10;
const MAX_TRUSTED = 5;

const issuer = `${KIDS.slug}-api`;

export const signAccessToken = (userId, sessionId) =>
  jwt.sign({ sid: String(sessionId) }, kidsSecret, {
    algorithm: "HS256",
    subject: String(userId),
    audience: KIDS.slug,
    issuer,
    expiresIn: cfg.accessTtl,
  });

export const readAccessToken = (token) =>
  jwt.verify(token, kidsSecret, { algorithms: ["HS256"], audience: KIDS.slug, issuer });

const refreshLifetimeMs = (role) => (role === KIDS_ROLES.ADMIN ? cfg.adminRefreshDays : cfg.refreshDays) * DAY_MS;

const setRefreshCookie = (res, token, role) =>
  res.cookie(kidsCookieNames.refresh, token, { ...authCookieBase(), maxAge: refreshLifetimeMs(role) });

export const clearRefreshCookie = (res) => clearAuthCookie(res, kidsCookieNames.refresh);
export const clearDeviceCookie = (res) => clearAuthCookie(res, kidsCookieNames.device);

const readCookie = (req, name) => {
  const value = req.cookies?.[name];
  return typeof value === "string" && TOKEN_PATTERN.test(value) ? value : null;
};

/* Sign this browser in and build the response body. */
export const startSession = async ({ req, res, user }) => {
  // Logging in again on the same browser replaces its old session.
  const previous = readCookie(req, kidsCookieNames.refresh);
  if (previous) await KidsSession.deleteOne({ refreshHash: hashToken(previous) });

  const refresh = randomToken();
  const info = deviceInfo(req);

  const session = await KidsSession.create({
    user: user._id,
    authVersion: user.authVersion,
    refreshHash: hashToken(refresh),
    device: { name: info.name, browser: info.browser, os: info.os, type: info.type, userAgent: info.userAgent },
    ipAddress: getIp(req),
    expiresAt: new Date(Date.now() + refreshLifetimeMs(user.role)),
  });

  const extra = await KidsSession.find({ user: user._id }).sort({ lastActiveAt: -1 }).skip(MAX_SESSIONS).select("_id");
  if (extra.length) await KidsSession.deleteMany({ _id: { $in: extra.map((s) => s._id) } });

  user.lastLoginAt = new Date();
  await KidsUser.updateOne({ _id: user._id }, { $set: { lastLoginAt: user.lastLoginAt } });

  setRefreshCookie(res, refresh, user.role);

  return { token: signAccessToken(user._id, session._id), user: user.toSafeObject() };
};

const noSession = (res) => {
  clearRefreshCookie(res);
  return new KidsError(401, "SESSION_EXPIRED", "Your session has ended. Please log in again.");
};

export const refreshSession = async ({ req, res }) => {
  const raw = readCookie(req, kidsCookieNames.refresh);
  if (!raw) throw new KidsError(401, "NO_SESSION", "Please log in.");
  const hash = hashToken(raw);

  const session = await KidsSession.findOne({
    $or: [{ refreshHash: hash }, { "oldRefresh.hash": hash }],
    expiresAt: { $gt: new Date() },
  }).select("+refreshHash +oldRefresh");
  if (!session) throw noSession(res);

  const isCurrent = session.refreshHash === hash;
  if (!isCurrent && !session.oldRefresh.some((o) => o.hash === hash && o.validUntil > new Date())) {
    // An old token came back after its grace period: assume it was copied.
    await KidsSession.deleteOne({ _id: session._id });
    throw noSession(res);
  }

  const user = await KidsUser.findById(session.user);
  if (!user || user.status !== "active" || user.authVersion !== session.authVersion) {
    await KidsSession.deleteOne({ _id: session._id });
    throw noSession(res);
  }

  const now = Date.now();
  const fresh = isCurrent && now - session.rotatedAt.getTime() < cfg.refreshRotateMinSeconds * 1000;

  if (!fresh) {
    const next = randomToken();
    // Conditional on the current hash: of two parallel refreshes only one rotates.
    const result = await KidsSession.updateOne(
      { _id: session._id, refreshHash: session.refreshHash },
      {
        $set: {
          refreshHash: hashToken(next),
          rotatedAt: new Date(now),
          lastActiveAt: new Date(now),
          ipAddress: getIp(req),
          expiresAt: new Date(now + refreshLifetimeMs(user.role)),
        },
        $push: {
          oldRefresh: {
            $each: [{ hash: session.refreshHash, validUntil: new Date(now + cfg.refreshGraceSeconds * 1000) }],
            $slice: -MAX_OLD_TOKENS,
          },
        },
      }
    );
    if (result.modifiedCount) setRefreshCookie(res, next, user.role);
  }

  return { token: signAccessToken(user._id, session._id), user: user.toSafeObject() };
};

/* Sign out the browser that sent this request. Works even if its access token has expired. */
export const endCurrentSession = async ({ req, res }) => {
  const raw = readCookie(req, kidsCookieNames.refresh);
  if (raw) {
    const hash = hashToken(raw);
    await KidsSession.deleteOne({ $or: [{ refreshHash: hash }, { "oldRefresh.hash": hash }] });
  }
  clearRefreshCookie(res);
};

export const endAllSessions = (userId) => KidsSession.deleteMany({ user: userId });

/* ---------- remembered browsers (only matters for roles that need a login code) ---------- */

export const isTrustedDevice = async (req, userId) => {
  const raw = readCookie(req, kidsCookieNames.device);
  if (!raw) return false;
  return Boolean(
    await KidsUser.exists({
      _id: userId,
      trustedDevices: { $elemMatch: { hash: hashToken(raw), expiresAt: { $gt: new Date() } } },
    })
  );
};

export const trustDevice = async (res, userId) => {
  const raw = randomToken();
  await KidsUser.updateOne(
    { _id: userId },
    {
      $push: {
        trustedDevices: {
          $each: [{ hash: hashToken(raw), expiresAt: new Date(Date.now() + cfg.trustedDeviceDays * DAY_MS) }],
          $slice: -MAX_TRUSTED,
        },
      },
    }
  );
  res.cookie(kidsCookieNames.device, raw, { ...authCookieBase(), maxAge: cfg.trustedDeviceDays * DAY_MS });
};
