/* A guide's own record, and the admin's view of anyone's. */
import {
  ARTICLESHIP_STATUS, CURRENT_STATUS, EXAM_MONTHS, FIRM_TYPES, FOUNDATION_RESULTS, GUIDE_LANGUAGES, GUIDE_LIMITS,
} from "../../../config/ca/guide.js";
import CaUser from "../../../models/ca/CaUser.js";
import { CaError, handle } from "../../../services/ca/errors.js";
import { editableGuide, hasGuideProfile, publicGuide } from "../../../services/ca/guide.js";
import { AUDIT, recordAudit } from "../../../services/ca/admin/audit.js";
import { findUser, findManageableUser } from "../../../services/ca/admin/accountActions.js";
import { guideProfileSchema, verifySchema } from "./guideSchemas.js";

const asList = (object) => Object.entries(object).map(([key, label]) => ({ key, label }));
const options = () => ({
  currentStatus: asList(CURRENT_STATUS),
  foundationResults: asList(FOUNDATION_RESULTS),
  articleshipStatus: asList(ARTICLESHIP_STATUS),
  firmTypes: asList(FIRM_TYPES),
  examMonths: asList(EXAM_MONTHS),
  languages: asList(GUIDE_LANGUAGES),
  limits: GUIDE_LIMITS,
});

const answer = (user) => ({
  success: true,
  complete: hasGuideProfile(user),
  profile: editableGuide(user),
  preview: publicGuide(user.guideProfile), // exactly what students see
  verified: Boolean(user.guideProfile?.verifiedAt),
  options: options(),
});

/* Saving replaces the whole record and removes the "verified" mark. */
const save = async (userId, data) => {
  await CaUser.updateOne(
    { _id: userId },
    { $set: { guideProfile: { ...data, completedAt: new Date(), updatedAt: new Date(), verifiedAt: null, verifiedBy: null } } }
  );
  return CaUser.findById(userId);
};

export const getMine = handle(async (req, res) => res.json(answer(req.caUser)));

export const saveMine = handle(async (req, res) => {
  const data = guideProfileSchema.parse(req.body || {});
  res.json(answer(await save(req.caUser._id, data)));
});

/* ---------- admin ---------- */
const target = (req) =>
  String(req.params.userId) === String(req.caUser._id) ? findUser(req.params.userId) : findManageableUser(req, req.params.userId);

export const adminGet = handle(async (req, res) => {
  const user = await findUser(req.params.userId);
  res.json({ ...answer(user), user: { id: String(user._id), name: user.name, email: user.email } });
});

export const adminSave = handle(async (req, res) => {
  const user = await target(req);
  const data = guideProfileSchema.parse(req.body || {});
  const saved = await save(user._id, data);
  await recordAudit({ req, action: AUDIT.GUIDE_PROFILE_UPDATED, target: saved });
  res.json({ ...answer(saved), user: { id: String(saved._id), name: saved.name, email: saved.email } });
});

export const adminVerify = handle(async (req, res) => {
  const { verified } = verifySchema.parse(req.body || {});
  const user = await findUser(req.params.userId);
  if (String(user._id) === String(req.caUser._id)) throw new CaError(400, "SELF_CHANGE", "You cannot verify your own record.");
  if (!hasGuideProfile(user)) throw new CaError(409, "INVALID_STATE", "This account has not added its CA record yet.");
  await CaUser.updateOne(
    { _id: user._id },
    { $set: { "guideProfile.verifiedAt": verified ? new Date() : null, "guideProfile.verifiedBy": verified ? req.caUser._id : null } }
  );
  const saved = await CaUser.findById(user._id);
  await recordAudit({ req, action: AUDIT.GUIDE_PROFILE_VERIFIED, target: saved, changes: { verified } });
  res.json({ ...answer(saved), user: { id: String(saved._id), name: saved.name, email: saved.email } });
});
