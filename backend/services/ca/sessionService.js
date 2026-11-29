import jwt from "jsonwebtoken";

import { caAuthConfig as cfg, caCookieNames, caSecret } from "../../config/ca/auth.js";
import { CA_PRODUCT } from "../../config/ca/product.js";
import { CA_STATUSES, effectiveStatus, getRole } from "../../config/ca/roles.js";
import CaSession from "../../models/ca/CaSession.js";
import CaUser from "../../models/ca/CaUser.js";
import { authCookieBase, clearAuthCookie, deviceInfo, getIp, hashToken, randomToken } from "../../utils/authUtils.js";
import { CaError } from "./errors.js";

const DAY_MS = 86400000;
const TOKEN_PATTERN = /^[a-f0-9]{64}$/;
const MAX_SESSIONS = 10;
const MAX_OLD_TOKENS = 10;
const MAX_TRUSTED = 5;

const issuer = `${CA_PRODUCT.slug}-api`;
const audience = CA_PRODUCT.slug;

export const signAccessToken = (userId, sessionId) =>
  jwt.sign({ sid: String(sessionId) }, caSecret, {
    algorithm: "HS256",
    subject: String(userId),
    audience,
    issuer,
    expiresIn: cfg.accessTtl,
  });

export const readAccessToken = (token) =>
  jwt.verify(token, caSecret, { algorithms: ["HS256"], audience, issuer });

/* May this account hold a session? Only if it is active now and its role is still in the registry. */
export const canSignIn = (user) =>
  Boolean(user && effectiveStatus(user) === CA_STATUSES.ACTIVE && getRole(user.role));

const refreshLifetimeMs = (role) => (getRole(role)?.refreshDays || 1) * DAY_MS;

const setRefreshCookie = (res, token, role) =>
  res.cookie(caCookieNames.refresh, token, { ...authCookieBase(), maxAge: refreshLifetimeMs(role) });

export const clearRefreshCookie = (res) => clearAuthCookie(res, caCookieNames.refresh);
export const clearDeviceCookie = (res) => clearAuthCookie(res, caCookieNames.device);

const readCookie = (req, name) => {
  const value = req.cookies?.[name];
  return typeof value === "string" && TOKEN_PATTERN.test(value) ? value : null;
};

/* Sign this browser in and build the response body. */
export const startSession = async ({ req, res, user }) => {
  // Logging in again on the same browser replaces its old session.
  const previous = readCookie(req, caCookieNames.refresh);
  if (previous) await CaSession.deleteOne({ refreshHash: hashToken(previous) });

  const refresh = randomToken();
  const info = deviceInfo(req);

  const session = await CaSession.create({
    user: user._id,
    authVersion: user.authVersion,
    refreshHash: hashToken(refresh),
    device: { name: info.name, browser: info.browser, os: info.os, type: info.type, userAgent: info.userAgent },
    ipAddress: getIp(req),
    expiresAt: new Date(Date.now() + refreshLifetimeMs(user.role)),
  });

  const extra = await CaSession.find({ user: user._id }).sort({ lastActiveAt: -1 }).skip(MAX_SESSIONS).select("_id");
  if (extra.length) await CaSession.deleteMany({ _id: { $in: extra.map((s) => s._id) } });

  user.lastLoginAt = new Date();
  await CaUser.updateOne({ _id: user._id }, { $set: { lastLoginAt: user.lastLoginAt } });

  setRefreshCookie(res, refresh, user.role);

  return { token: signAccessToken(user._id, session._id), user: user.toSafeObject() };
};

const noSession = (res) => {
  clearRefreshCookie(res);
  return new CaError(401, "SESSION_EXPIRED", "Your session has ended. Please log in again.");
};

export const refreshSession = async ({ req, res }) => {
  const raw = readCookie(req, caCookieNames.refresh);
  if (!raw) throw new CaError(401, "NO_SESSION", "Please log in.");
  const hash = hashToken(raw);

  const session = await CaSession.findOne({
    $or: [{ refreshHash: hash }, { "oldRefresh.hash": hash }],
    expiresAt: { $gt: new Date() },
  }).select("+refreshHash +oldRefresh");
  if (!session) throw noSession(res);

  const isCurrent = session.refreshHash === hash;
  if (!isCurrent && !session.oldRefresh.some((o) => o.hash === hash && o.validUntil > new Date())) {
    // An old token came back after its grace period: assume it was copied.
    await CaSession.deleteOne({ _id: session._id });
    throw noSession(res);
  }

  const user = await CaUser.findById(session.user);
  if (!canSignIn(user) || user.authVersion !== session.authVersion) {
    await CaSession.deleteOne({ _id: session._id });
    throw noSession(res);
  }

  const now = Date.now();
  const fresh = isCurrent && now - session.rotatedAt.getTime() < cfg.refreshRotateMinSeconds * 1000;

  if (!fresh) {
    const next = randomToken();
    // Conditional on the current hash: of two parallel refreshes only one rotates.
    const result = await CaSession.updateOne(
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
  const raw = readCookie(req, caCookieNames.refresh);
  if (raw) {
    const hash = hashToken(raw);
    await CaSession.deleteOne({ $or: [{ refreshHash: hash }, { "oldRefresh.hash": hash }] });
  }
  clearRefreshCookie(res);
};

export const endAllSessions = (userId) => CaSession.deleteMany({ user: userId });

/* ---------- remembered browsers (only matters for roles that need a login code) ---------- */

export const isTrustedDevice = async (req, userId) => {
  const raw = readCookie(req, caCookieNames.device);
  if (!raw) return false;
  return Boolean(
    await CaUser.exists({
      _id: userId,
      trustedDevices: { $elemMatch: { hash: hashToken(raw), expiresAt: { $gt: new Date() } } },
    })
  );
};

export const trustDevice = async (res, userId) => {
  const raw = randomToken();
  await CaUser.updateOne(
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
  res.cookie(caCookieNames.device, raw, { ...authCookieBase(), maxAge: cfg.trustedDeviceDays * DAY_MS });
};
