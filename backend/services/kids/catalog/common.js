import KidsBook from "../../../models/kids/KidsBook.js";
import KidsBundle from "../../../models/kids/KidsBundle.js";
import KidsCatalogLog from "../../../models/kids/KidsCatalogLog.js";
import { KidsError } from "../errors.js";

export const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const slugify = (value) =>
  value.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80).replace(/-+$/, "");

/* "my-book", then "my-book-2", ... Titles in other scripts fall back to the given word. */
export const uniqueSlug = async (Model, title, fallback) => {
  const base = slugify(title) || fallback;
  for (let n = 1; n <= 200; n += 1) {
    const slug = n === 1 ? base : `${base}-${n}`;
    if (!(await Model.exists({ slug }))) return slug;
  }
  return `${base}-${Date.now()}`;
};

/* Nested groups are updated field by field, so sending one price never wipes its neighbours. */
const GROUPS = new Set([
  "audience", "safety", "compliance", "media", "formats", "formats.physical", "formats.digital",
  "merchandising", "seo", "offer", "cancellation", "returns",
]);

export const applyPatch = (doc, patch, prefix = "") => {
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    const path = prefix + key;
    if (GROUPS.has(path) && value !== null) applyPatch(doc, value, `${path}.`);
    else doc.set(path, value === null ? undefined : value);
  }
};

export const findOrFail = async (Model, id, label, { trashed = false } = {}) => {
  const doc = await Model.findById(id);
  if (!doc) throw new KidsError(404, "NOT_FOUND", `${label} not found.`);
  if (!trashed && doc.deletedAt) throw new KidsError(409, "IN_TRASH", `This ${label.toLowerCase()} is in the trash. Restore it first.`);
  return doc;
};

/* The edit screen sends the version it loaded, so one tab cannot silently overwrite another's change. */
export const assertVersion = (doc, version) => {
  if (doc.__v !== version) {
    throw new KidsError(409, "VERSION_CONFLICT", "This was changed since you opened it. Reload and try again.", { currentVersion: doc.__v });
  }
};

export const notReady = (issues, message = "This is not ready to be live. Fix the listed items.") =>
  new KidsError(422, "NOT_READY", message, { issues });

export const invalid = (issues) => new KidsError(400, "VALIDATION_ERROR", issues[0].message, { issues });

export const bundlesUsing = (bookId, filter = {}) =>
  KidsBundle.find({ books: bookId, deletedAt: null, ...filter }).select("title slug status formats");

export const bookInBundle = (bundles, message) =>
  new KidsError(409, "BOOK_IN_BUNDLE", message, {
    bundles: bundles.map((b) => ({ id: String(b._id), title: b.title, status: b.status })),
  });

/* Books of a bundle, in the bundle's order. */
export const booksOf = async (bundle) => {
  const found = await KidsBook.find({ _id: { $in: bundle.books } });
  const byId = new Map(found.map((b) => [String(b._id), b]));
  return bundle.books.map((id) => byId.get(String(id))).filter(Boolean);
};

export const record = async (req, entity, entityId, action, details) => {
  try {
    await KidsCatalogLog.create({ entity, entityId, action, actor: req.kidsUser._id, details });
  } catch (error) {
    console.error("[kids] catalogue log failed:", error.message);
  }
};

/* The names of the fields an update touched (not their values). */
export const changedFields = (doc) => doc.modifiedPaths().filter((p) => p !== "updatedBy");

const SORTS = {
  newest: { createdAt: -1 },
  oldest: { createdAt: 1 },
  updated: { updatedAt: -1 },
  title: { title: 1 },
  position: { "merchandising.position": 1, createdAt: -1 },
};

export const paginate = async (Model, filter, { sort, page, limit }) => {
  const [docs, total] = await Promise.all([
    Model.find(filter).sort({ ...SORTS[sort], _id: 1 }).collation({ locale: "en" }).skip((page - 1) * limit).limit(limit),
    Model.countDocuments(filter),
  ]);
  return { docs, total, page, pages: Math.ceil(total / limit) };
};

export const baseFilter = ({ status, trash, featured, format }) => ({
  deletedAt: trash ? { $ne: null } : null,
  ...(status && { status }),
  ...(featured !== undefined && { "merchandising.isFeatured": featured }),
  ...(format === "both" && { "formats.physical.enabled": true, "formats.digital.enabled": true }),
  ...(format && format !== "both" && { [`formats.${format}.enabled`]: true }),
});
