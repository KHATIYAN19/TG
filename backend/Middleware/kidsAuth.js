import mongoose from "mongoose";

import KidsSession from "../models/kids/KidsSession.js";
import KidsUser from "../models/kids/KidsUser.js";
import { KidsError, sendError } from "../services/kids/errors.js";
import { readAccessToken } from "../services/kids/sessionService.js";

/*
  Kids store sign-in check. MongoDB is the single source of truth, so logout, block and password
  change take effect on the very next request. Sets req.kidsUser (never req.user, so Target Trek's
  guards can't mistake a kids account for one of theirs).
*/
export const kidsAuth = async (req, res, next) => {
  try {
    const match = /^Bearer\s+(\S+)$/i.exec(req.get("Authorization") || "");
    if (!match) throw new KidsError(401, "TOKEN_MISSING", "Please log in.");

    let claims;
    try {
      claims = readAccessToken(match[1]);
    } catch (error) {
      throw error.name === "TokenExpiredError"
        ? new KidsError(401, "TOKEN_EXPIRED", "Your access token has expired.")
        : new KidsError(401, "INVALID_TOKEN", "Please log in again.");
    }

    if (!mongoose.isValidObjectId(claims.sub) || !mongoose.isValidObjectId(claims.sid)) {
      throw new KidsError(401, "INVALID_TOKEN", "Please log in again.");
    }

    const [session, user] = await Promise.all([
      KidsSession.findOne({ _id: claims.sid, user: claims.sub, expiresAt: { $gt: new Date() } }),
      KidsUser.findById(claims.sub),
    ]);

    if (!session || !user || user.status !== "active" || session.authVersion !== user.authVersion) {
      throw new KidsError(401, "SESSION_EXPIRED", "Your session has ended. Please log in again.");
    }

    req.kidsUser = user;
    req.kidsSessionId = String(session._id);
    next();
  } catch (error) {
    sendError(res, error);
  }
};

/* Use after kidsAuth: requireKidsRole(KIDS_ROLES.ADMIN) */
export const requireKidsRole = (...roles) => (req, res, next) =>
  roles.includes(req.kidsUser?.role)
    ? next()
    : sendError(res, new KidsError(403, "FORBIDDEN", "You do not have permission to do this."));

/* For pages that work with or without an account. A sign-in that IS sent must still be valid. */
export const kidsOptionalAuth = (req, res, next) => (req.get("Authorization") ? kidsAuth(req, res, next) : next());
