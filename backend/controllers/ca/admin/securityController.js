/* Logins, passwords, Google and admin notes for one account. */
import mongoose from "mongoose";

import CaUser from "../../../models/ca/CaUser.js";
import CaSession from "../../../models/ca/CaSession.js";
import { hashPassword, randomToken } from "../../../utils/authUtils.js";
import { CaError, handle } from "../../../services/ca/errors.js";
import { sendCaMail, passwordResetRequiredMessage } from "../../../services/ca/mail.js";
import { clearAttempts } from "../../../services/ca/loginAttempts.js";
import { AUDIT, recordAudit } from "../../../services/ca/admin/audit.js";
import { toAdminView } from "../../../services/ca/admin/userQuery.js";
import {
  findUser, findManageableUser, assertNotDeleted, applyIfUnchanged, logoutUser,
} from "../../../services/ca/admin/accountActions.js";
import { optionalReasonSchema, noteSchema } from "./schemas.js";
import { toNoteView } from "./userController.js";

const MAX_NOTES = 100;

export const listSessions = handle(async (req, res) => {
  const user = await findUser(req.params.id);
  const sessions = await CaSession.find({ user: user._id, expiresAt: { $gt: new Date() } }).sort({ lastActiveAt: -1 });

  res.json({
    success: true,
    sessions: sessions.map((s) => ({
      id: String(s._id),
      device: { name: s.device?.name, browser: s.device?.browser, os: s.device?.os, type: s.device?.type },
      ipAddress: s.ipAddress,
      createdAt: s.createdAt,
      lastActiveAt: s.lastActiveAt,
      expiresAt: s.expiresAt,
    })),
  });
});

/* Sign out one device. */
export const revokeSession = handle(async (req, res) => {
  const user = await findManageableUser(req);
  const { sessionId } = req.params;
  const session = mongoose.isValidObjectId(sessionId)
    ? await CaSession.findOneAndDelete({ _id: sessionId, user: user._id })
    : null;
  if (!session) throw new CaError(404, "SESSION_NOT_FOUND", "Session not found.");

  await recordAudit({ req, action: AUDIT.SESSIONS_REVOKED, target: user, changes: { device: session.device?.name || null } });
  res.json({ success: true, message: "That device has been logged out." });
});

/* Sign out every device. */
export const revokeAllSessions = handle(async (req, res) => {
  await logoutUser(req, req.params.id, optionalReasonSchema.parse(req.body || {}));
  res.json({ success: true, message: "Logged out from all devices." });
});

/* For a suspected stolen password: the old one stops working at once and the person must set a new one. */
export const forcePasswordReset = handle(async (req, res) => {
  const before = await findManageableUser(req);
  assertNotDeleted(before);
  const { reason } = optionalReasonSchema.parse(req.body || {});

  const user = await applyIfUnchanged(before, { passwordHash: await hashPassword(randomToken()) }, { signOut: true });
  await clearAttempts(user.email);
  await recordAudit({ req, action: AUDIT.PASSWORD_RESET_FORCED, target: user, reason });

  let emailSent = true;
  try {
    await sendCaMail(user.email, passwordResetRequiredMessage({ name: user.name }));
  } catch (error) {
    console.error("[ca] reset notice email failed:", error.message);
    emailSent = false;
  }

  res.json({ success: true, user: toAdminView(user), emailSent });
});

/* Lift the temporary lock caused by too many wrong passwords. */
export const unlockLogin = handle(async (req, res) => {
  const user = await findManageableUser(req);
  await clearAttempts(user.email);
  await recordAudit({ req, action: AUDIT.LOGIN_UNLOCKED, target: user });
  res.json({ success: true, message: "Login unlocked." });
});

/*
  For a wrong or lost Google account. Their sessions end. Note: signing in with a Gmail / Workspace
  account for the SAME email links it again, which is the intended way to connect the new one.
*/
export const unlinkGoogle = handle(async (req, res) => {
  const before = await findManageableUser(req);
  assertNotDeleted(before);
  if (!before.googleId) throw new CaError(409, "INVALID_STATE", "No Google account is linked.");

  const user = await applyIfUnchanged(before, { googleId: null, googleLinkedAt: null }, { signOut: true });
  await recordAudit({ req, action: AUDIT.GOOGLE_UNLINKED, target: user });
  res.json({ success: true, user: toAdminView(user) });
});

/* ---------- private notes ---------- */
export const addNote = handle(async (req, res) => {
  const user = await findManageableUser(req);
  const { text } = noteSchema.parse(req.body || {});
  const note = { _id: new mongoose.Types.ObjectId(), text, by: req.caUser._id, byName: req.caUser.name, at: new Date() };

  await CaUser.updateOne({ _id: user._id }, { $push: { adminNotes: { $each: [note], $slice: -MAX_NOTES } } });
  await recordAudit({ req, action: AUDIT.NOTE_ADDED, target: user }); // the text stays out of the log
  res.status(201).json({ success: true, note: toNoteView(note) });
});

export const deleteNote = handle(async (req, res) => {
  const user = await findManageableUser(req);
  const { noteId } = req.params;
  const result = mongoose.isValidObjectId(noteId)
    ? await CaUser.updateOne({ _id: user._id, "adminNotes._id": noteId }, { $pull: { adminNotes: { _id: noteId } } })
    : { modifiedCount: 0 };
  if (!result.modifiedCount) throw new CaError(404, "NOTE_NOT_FOUND", "Note not found.");

  await recordAudit({ req, action: AUDIT.NOTE_DELETED, target: user });
  res.json({ success: true, message: "Note deleted." });
});
