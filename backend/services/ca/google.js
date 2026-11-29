import { OAuth2Client } from "google-auth-library";

import { CA_PRODUCT } from "../../config/ca/product.js";
import redis from "../../utils/redis.js";
import { hashToken, randomToken } from "../../utils/authUtils.js";
import { CaError } from "./errors.js";

/*
  Google Identity Services: the browser gets an ID token from Google and sends it here. Its
  signature, audience and expiry are verified with Google's public keys, and nothing about the
  person is trusted except what is inside that verified token.
*/

/* Read at call time. CA_GOOGLE_CLIENT_ID lets the CA website use its own OAuth client. */
export const googleClientId = () =>
  String(process.env.CA_GOOGLE_CLIENT_ID || process.env.GOOGLE_CLIENT_ID || "").trim();

let client = null;

export const verifyGoogleCredential = async (credential) => {
  const audience = googleClientId();
  if (!audience) throw new CaError(503, "GOOGLE_DISABLED", "Google sign-in is not available right now.");
  client ||= new OAuth2Client();

  let payload;
  try {
    payload = (await client.verifyIdToken({ idToken: credential, audience })).getPayload();
  } catch {
    throw new CaError(401, "GOOGLE_TOKEN_INVALID", "Google sign-in failed. Please try again.");
  }

  if (!payload?.sub || !payload.email || payload.email_verified !== true) {
    throw new CaError(401, "GOOGLE_EMAIL_UNVERIFIED", "Your Google email address is not verified.");
  }

  const email = payload.email.trim().toLowerCase();
  const name = String(payload.name || "").trim().slice(0, 80);

  return {
    sub: payload.sub,
    email,
    name: name.length >= 2 ? name : "",
    /* Google only controls the mailbox for Gmail and Google Workspace addresses. For any other
       address "verified" can be old news, so it is not enough to open an EXISTING account. */
    ownsMailbox: email.endsWith("@gmail.com") || Boolean(payload.hd),
  };
};

/* ---------- a new person, between "Google said yes" and "profile completed" ---------- */

export const PENDING_SECONDS = 15 * 60;
const pendingKey = (token) => `tt:${CA_PRODUCT.slug}:google:${hashToken(token)}`;

const guard = async (fn) => {
  try {
    return await fn();
  } catch (error) {
    console.error("[ca] google pending:", error.message);
    throw new CaError(503, "SERVICE_UNAVAILABLE", "Service temporarily unavailable. Please try again.");
  }
};

export const savePendingSignup = async ({ sub, email, name }) => {
  const token = randomToken(24);
  await guard(() => redis.set(pendingKey(token), { sub, email, name }, { ex: PENDING_SECONDS }));
  return token;
};

export const readPendingSignup = (token) => guard(() => redis.get(pendingKey(token)));

/* True for exactly one caller, so a replayed request cannot create two accounts. */
export const claimPendingSignup = async (token) => (await guard(() => redis.del(pendingKey(token)))) === 1;
