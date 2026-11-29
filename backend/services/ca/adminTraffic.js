import jwt from "jsonwebtoken";

import { caSecret } from "../../config/ca/auth.js";

/*
  The admin dashboard makes several calls per screen, far more than the site-wide limit of 50 a minute
  per IP allows. Requests to /api/ca/admin that carry a validly SIGNED, unexpired CA token skip that
  limit and get a per-account one instead (routes/ca/caAdminRoutes.js). Everything else, including
  admin requests with no or a forged token, stays under the site-wide limit.
  (The full session and permission checks still run in caAuth.)
*/
export const isSignedCaAdminRequest = (req) => {
  if (!req.path.startsWith("/api/ca/admin/")) return false;
  const match = /^Bearer\s+(\S+)$/i.exec(req.get("Authorization") || "");
  if (!match) return false;
  try {
    jwt.verify(match[1], caSecret, { algorithms: ["HS256"], audience: "ca", issuer: "ca-api" });
    return true;
  } catch {
    return false;
  }
};
