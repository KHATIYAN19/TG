import CaseReview from "../../models/caseFiles/CaseReview.js";
import CaseFileSettings from "../../models/caseFiles/CaseFileSettings.js";

const fail = (res, status, message) => res.status(status).json({ success: false, message });
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const DEFAULT_LIMIT = 6;
export const MAX_PER_EMAIL = 11; // one review for each case
const settingsOf = async () => {
  const s = await CaseFileSettings.findOne({ key: "main" }).select("reviewLimit reviewAutoPublish").lean();
  return { limit: s?.reviewLimit || DEFAULT_LIMIT, autoPublish: s?.reviewAutoPublish === true };
};
const limitOf = async () => (await settingsOf()).limit;

/* ---------------- public ---------------- */

export const WALL_CARDS = 10; // more published reviews than this are summed up in one message

/* Only the name, the stars and the comment leave the server, plus two yes/no flags (never a count). */
export const listPublic = async (req, res) => {
  const cards = Math.min(await limitOf(), WALL_CARDS);
  const rows = await CaseReview.find({ published: true }).sort({ sortOrder: 1, createdAt: -1 }).select("name stars comment").lean();
  const rest = rows.slice(cards);
  res.set("Cache-Control", "public, max-age=60, stale-while-revalidate=300");
  res.json({
    success: true,
    data: rows.slice(0, cards).map((r) => ({ id: String(r._id), name: r.name, stars: r.stars, comment: r.comment })),
    more: { show: rows.length > WALL_CARDS, fiveStar: rows.length > WALL_CARDS && rest.some((r) => r.stars === 5) },
  });
};

export const submit = async (req, res) => {
  const b = req.body || {};
  if (b.website) return res.status(201).json({ success: true }); // a hidden field only bots fill: pretend it worked
  const name = String(b.name || "").trim().replace(/\s+/g, " ");
  const email = String(b.email || "").trim().toLowerCase();
  const comment = String(b.comment || "").trim();
  const stars = Number(b.stars);
  if (name.length < 2 || name.length > 60) return fail(res, 400, "Please enter your name (2 to 60 letters).");
  if (!EMAIL.test(email) || email.length > 120) return fail(res, 400, "Please enter a valid email address.");
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) return fail(res, 400, "Please choose 1 to 5 stars.");
  if (comment.length < 10 || comment.length > 600) return fail(res, 400, "Please write 10 to 600 characters about your experience.");
  if (b.confirmed !== true) return fail(res, 400, "Please tick the box to confirm your information is correct.");
  // the same person sending the same words twice
  if (await CaseReview.exists({ email, comment })) return res.status(201).json({ success: true });
  if ((await CaseReview.countDocuments({ email })) >= MAX_PER_EMAIL) return fail(res, 400, `You've already sent ${MAX_PER_EMAIL} reviews, one for each case. Thank you!`);
  // Auto-publish on: live at once, at the top (newest first). Off: hidden, until the admin publishes it.
  const { autoPublish } = await settingsOf();
  const first = autoPublish ? await CaseReview.findOne({}).sort({ sortOrder: 1 }).select("sortOrder").lean() : null;
  await CaseReview.create({ name, email, stars, comment, confirmed: true, published: autoPublish, sortOrder: autoPublish ? (first?.sortOrder ?? 0) - 1 : 1e6 });
  return res.status(201).json({ success: true });
};

/* ---------------- admin ---------------- */

const view = (r) => ({ id: String(r._id), name: r.name, email: r.email, stars: r.stars, comment: r.comment, published: r.published, sortOrder: r.sortOrder, createdAt: r.createdAt });

export const listAdmin = async (req, res) => {
  const rows = await CaseReview.find({}).sort({ published: -1, sortOrder: 1, createdAt: -1 }).lean();
  res.json({ success: true, data: { reviews: rows.map(view), ...(await settingsOf()) } });
};

export const updateReview = async (req, res) => {
  const patch = {};
  if (typeof req.body.published === "boolean") patch.published = req.body.published;
  if (typeof req.body.comment === "string" && req.body.comment.trim().length >= 10) patch.comment = req.body.comment.trim().slice(0, 600);
  const row = await CaseReview.findByIdAndUpdate(req.params.id, { $set: patch }, { new: true }).lean();
  return row ? res.json({ success: true, data: view(row) }) : fail(res, 404, "That review no longer exists.");
};

export const deleteReview = async (req, res) => {
  const row = await CaseReview.findByIdAndDelete(req.params.id).lean();
  return row ? res.json({ success: true }) : fail(res, 404, "That review no longer exists.");
};

export const reorderReviews = async (req, res) => {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(String).filter((id) => /^[a-f0-9]{24}$/.test(id)) : [];
  if (!ids.length || new Set(ids).size !== ids.length) return fail(res, 400, "Send each review once.");
  await CaseReview.bulkWrite(ids.map((id, i) => ({ updateOne: { filter: { _id: id }, update: { $set: { sortOrder: i } } } })));
  return res.json({ success: true });
};

export const saveSettings = async (req, res) => {
  const set = {};
  if (req.body?.limit !== undefined) {
    const limit = Number(req.body.limit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) return fail(res, 400, "Choose a number from 1 to 50.");
    set.reviewLimit = limit;
  }
  if (typeof req.body?.autoPublish === "boolean") set.reviewAutoPublish = req.body.autoPublish;
  if (!Object.keys(set).length) return fail(res, 400, "Nothing to save.");
  await CaseFileSettings.updateOne({ key: "main" }, { $set: set }, { upsert: true });
  return res.json({ success: true, data: await settingsOf() });
};
