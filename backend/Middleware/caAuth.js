import mongoose from "mongoose";

import { can } from "../config/ca/roles.js";
import CaSession from "../models/ca/CaSession.js";
import CaUser from "../models/ca/CaUser.js";
import { CaError, sendError } from "../services/ca/errors.js";
import { readAccessToken, canSignIn } from "../services/ca/sessionService.js";

/*
  CA sign-in check. MongoDB is the single source of truth, so logout, block, role and password
  changes take effect on the very next request. Sets req.caUser (never req.user, so other products'
  guards can't mistake a CA account for one of theirs).

  This only proves who someone is. Protect real features with requireCaPermission.
*/
/* The signed-in account for this request, or throws why there is none. */
const authenticate = async (req) => {
  const match = /^Bearer\s+(\S+)$/i.exec(req.get("Authorization") || "");
  if (!match) throw new CaError(401, "TOKEN_MISSING", "Please log in.");

  let claims;
  try {
    claims = readAccessToken(match[1]);
  } catch (error) {
    throw error.name === "TokenExpiredError"
      ? new CaError(401, "TOKEN_EXPIRED", "Your access token has expired.")
      : new CaError(401, "INVALID_TOKEN", "Please log in again.");
  }

  if (!mongoose.isValidObjectId(claims.sub) || !mongoose.isValidObjectId(claims.sid)) {
    throw new CaError(401, "INVALID_TOKEN", "Please log in again.");
  }

  const [session, user] = await Promise.all([
    CaSession.findOne({ _id: claims.sid, user: claims.sub, expiresAt: { $gt: new Date() } }),
    CaUser.findById(claims.sub),
  ]);

  if (!session || !canSignIn(user) || session.authVersion !== user.authVersion) {
    throw new CaError(401, "SESSION_EXPIRED", "Your session has ended. Please log in again.");
  }

  req.caUser = user;
  req.caSessionId = String(session._id);
};

export const caAuth = async (req, res, next) => {
  try {
    await authenticate(req);
    next();
  } catch (error) {
    sendError(res, error);
  }
};

/* For pages that work without login (booking). Anything not a valid login is treated as a guest. */
export const optionalCaAuth = async (req, res, next) => {
  if (!req.get("Authorization")) return next();
  try {
    await authenticate(req);
  } catch (error) {
    if (!(error instanceof CaError)) return sendError(res, error);
  }
  next();
};

/*
  Use after caAuth:  requireCaPermission(CA_PERMISSIONS.SESSIONS_MANAGE_OWN)
  Passes if the account has ANY of the listed permissions.
*/
export const requireCaPermission = (...permissions) => {
  // A misspelled constant is `undefined`: fail at start-up instead of silently refusing everyone.
  if (!permissions.length || permissions.some((p) => !p)) {
    throw new Error("requireCaPermission needs at least one valid permission");
  }

  return (req, res, next) => {
    if (permissions.some((p) => can(req.caUser, p))) return next();
    return sendError(res, new CaError(403, "FORBIDDEN", "You do not have permission to do this."));
  };
};
