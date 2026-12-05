import KidsBook from "../../../models/kids/KidsBook.js";
import { KidsError, handle } from "../../../services/kids/errors.js";
import { createDownloadUrl } from "../../../services/kids/storage/index.js";
import {
  assetsOf, checkVideoRefs, deleteUnusedFiles, privateAsset, publicAsset, resolveBodyAssets, videoProblems, videosView,
} from "../../../services/kids/catalog/media.js";
import { bookConsistency, bookPublishProblems } from "../../../services/kids/catalog/rules.js";
import {
  applyPatch, assertVersion, baseFilter, bookInBundle, bundlesUsing, changedFields, escapeRegex,
  findOrFail, invalid, notReady, paginate, record, uniqueSlug,
} from "../../../services/kids/catalog/common.js";
import { createLifecycle } from "./lifecycle.js";
import { createBookSchema, updateBookSchema, formatParam, toggleFormatSchema, stockSchema, listBooksSchema } from "./schemas.js";

/* ---------- JSON shapes ---------- */

const availability = ({ physical, digital }) =>
  physical.enabled && digital.enabled ? "both" : physical.enabled ? "physical_only" : digital.enabled ? "digital_only" : "none";

const stockState = (p) => {
  if (!p.enabled) return null;
  if (!p.trackStock) return "not_tracked";
  if (p.stock === 0) return p.allowBackorder ? "backorder" : "out_of_stock";
  return p.stock <= p.lowStockAt ? "low_stock" : "in_stock";
};

/* One book as a list row. The bundle editor shows its books with the same details. */
export const summary = async (book) => {
  const { physical, digital } = book.formats;
  return {
    id: String(book._id), version: book.__v, title: book.title, slug: book.slug, status: book.status,
    bookType: book.bookType, authors: book.authors, categories: book.categories,
    ageMin: book.audience.ageMin ?? null, ageMax: book.audience.ageMax ?? null,
    languages: book.languages, pageCount: book.pageCount || null,
    soldIndividually: book.merchandising.soldIndividually !== false,
    cover: await publicAsset(book.media.cover),
    imageCount: book.media.gallery.length,
    videoCount: book.media.videos.length,
    availability: availability(book.formats),
    physical: physical.enabled
      ? { pricePaise: physical.pricePaise, mrpPaise: physical.mrpPaise, sku: physical.sku || null, stock: physical.stock, stockState: stockState(physical) }
      : null,
    digital: digital.enabled
      ? { pricePaise: digital.pricePaise, mrpPaise: digital.mrpPaise, isFree: digital.isFree, fileCount: digital.files.length }
      : null,
    isFeatured: book.merchandising.isFeatured, position: book.merchandising.position,
    internalLink: book.internalLink || "",
    unitsSold: book.stats.unitsSold, updatedAt: book.updatedAt, deletedAt: book.deletedAt,
  };
};

/* Complete AND every attached video plays. */
const publishIssuesOf = async (book) => [...bookPublishProblems(book), ...(await videoProblems(book))];

/* Everything about one book, for the edit screen. */
export const bookView = async (book) => {
  const { _id, __v, media, ...rest } = book.toObject();
  return {
    ...rest,
    id: String(_id),
    version: __v,
    availability: availability(book.formats),
    media: {
      videoUrl: media.videoUrl,
      cover: await publicAsset(book.media.cover),
      backCover: await publicAsset(book.media.backCover),
      preview: await publicAsset(book.media.preview),
      showSample: book.media.showSample,
      gallery: await Promise.all(book.media.gallery.map(publicAsset)),
      videos: await videosView(book),
    },
    formats: {
      physical: { ...rest.formats.physical, stockState: stockState(book.formats.physical) },
      digital: { ...rest.formats.digital, files: book.formats.digital.files.map(privateAsset) },
    },
    publishIssues: await publishIssuesOf(book), // empty = ready
  };
};

/* ---------- rules for any change ---------- */

const checkRelated = async (book) => {
  const ids = book.merchandising.relatedBooks;
  if (!ids.length) return;
  if (ids.some((id) => String(id) === String(book._id))) {
    throw invalid([{ path: "merchandising.relatedBooks", message: "A book cannot be related to itself" }]);
  }
  if ((await KidsBook.countDocuments({ _id: { $in: ids }, deletedAt: null })) !== ids.length) {
    throw invalid([{ path: "merchandising.relatedBooks", message: "A related book does not exist" }]);
  }
};

const assertValidChange = async (book) => {
  await book.validate();
  const broken = bookConsistency(book);
  if (broken.length) throw invalid(broken);
  if (book.isModified("merchandising.relatedBooks")) await checkRelated(book);

  if (book.isModified("media.videos")) await checkVideoRefs(book);

  // A live book must stay complete.
  if (book.status === "published") {
    const issues = await publishIssuesOf(book);
    if (issues.length) throw notReady(issues, "This change would leave a published book incomplete. Fix it, or unpublish the book first.");
  }

  // A live bundle must keep every format it sells.
  const bundles = await bundlesUsing(book._id, { status: "published" });
  const affected = bundles.filter((bundle) =>
    ["physical", "digital"].some((f) => bundle.formats[f].enabled && !book.formats[f].enabled)
  );
  if (affected.length) throw bookInBundle(affected, "A published bundle sells this book in that format. Change the bundle first.");
};

/* Saves a changed book: validate, save, log, then remove files it no longer uses. */
const saveChange = async (req, book, filesBefore, action, details) => {
  await assertValidChange(book);
  const fields = changedFields(book);
  book.updatedBy = req.kidsUser._id;
  await book.save();
  await record(req, "book", book._id, action, details || { fields });

  const kept = new Set(assetsOf(book).map((a) => a.key));
  const dropped = filesBefore.filter((key) => !kept.has(key));
  // Buyers may still need the files of a sold book.
  if (dropped.length && book.stats.unitsSold === 0) await deleteUnusedFiles(dropped);
};

/*
  Two categories that differ only by capital letters ("Early learning" / "Early Learning") would show as two
  filters. A list can't hold both, and a new spelling is refused when the catalogue already uses another one.
*/
const assertCategoriesConsistent = async (categories) => {
  if (!categories?.length) return;
  const fail = (message) => new KidsError(400, "VALIDATION_ERROR", message, { issues: [{ path: "categories", message }] });
  const seen = new Map();
  for (const name of categories) {
    const key = name.toLowerCase();
    if (seen.has(key)) throw fail(`“${name}” and “${seen.get(key)}” are the same category. Keep one.`);
    seen.set(key, name);
  }
  const used = await KidsBook.distinct("categories");
  for (const name of categories) {
    const twin = used.find((u) => u !== name && u.toLowerCase() === name.toLowerCase());
    if (twin) throw fail(`“${name}” is already used as “${twin}”. Use the same spelling.`);
  }
};

/* ---------- endpoints ---------- */

export const createBook = handle(async (req, res) => {
  const body = createBookSchema.parse(req.body);
  await assertCategoriesConsistent(body.categories);
  await resolveBodyAssets(body);

  const slug = body.slug || (await uniqueSlug(KidsBook, body.title, "book"));
  const book = new KidsBook({ title: body.title, slug, createdBy: req.kidsUser._id });
  applyPatch(book, { ...body, slug });
  await assertValidChange(book);
  await book.save();
  await record(req, "book", book._id, "create");

  res.status(201).json({ success: true, message: "Book saved as a draft.", book: await bookView(book) });
});

export const listBooks = handle(async (req, res) => {
  const query = listBooksSchema.parse(req.query);
  const filter = baseFilter(query);

  if (query.bookType) filter.bookType = query.bookType;
  if (query.category) filter.categories = query.category;
  if (query.language) filter.languages = query.language;
  if (query.age !== undefined) {
    filter["audience.ageMin"] = { $lte: query.age };
    filter["audience.ageMax"] = { $gte: query.age };
  }
  if (query.lowStock) {
    Object.assign(filter, {
      "formats.physical.enabled": true,
      "formats.physical.trackStock": true,
      $expr: { $lte: ["$formats.physical.stock", "$formats.physical.lowStockAt"] },
    });
  }
  if (query.search) {
    const pattern = new RegExp(escapeRegex(query.search), "i");
    filter.$or = ["title", "subtitle", "slug", "authors", "isbn13", "formats.physical.sku"].map((f) => ({ [f]: pattern }));
  }

  const { docs, ...meta } = await paginate(KidsBook, filter, query);
  res.json({ success: true, books: await Promise.all(docs.map(summary)), ...meta });
});

export const getBook = handle(async (req, res) => {
  const book = await findOrFail(KidsBook, req.params.id, "Book", { trashed: true });
  const bundles = await bundlesUsing(book._id);
  res.json({
    success: true,
    book: await bookView(book),
    bundles: bundles.map((b) => ({ id: String(b._id), title: b.title, status: b.status })),
  });
});

export const updateBook = handle(async (req, res) => {
  const { version, ...changes } = updateBookSchema.parse(req.body);
  const book = await findOrFail(KidsBook, req.params.id, "Book");
  assertVersion(book, version);
  const before = assetsOf(book).map((a) => a.key);

  await assertCategoriesConsistent(changes.categories);
  await resolveBodyAssets(changes, book);
  if (changes.slug === "") delete changes.slug;
  applyPatch(book, changes);
  await saveChange(req, book, before, "update");

  res.json({ success: true, message: "Book updated.", book: await bookView(book) });
});

/* The "sell physical copy" / "sell digital copy" switches. */
export const toggleFormat = handle(async (req, res) => {
  const format = formatParam.parse(req.params.format);
  const { enabled } = toggleFormatSchema.parse(req.body);
  const book = await findOrFail(KidsBook, req.params.id, "Book");

  book.formats[format].enabled = enabled;
  await saveChange(req, book, [], `${format}_${enabled ? "on" : "off"}`);

  res.json({ success: true, message: `${format === "physical" ? "Physical" : "Digital"} copy switched ${enabled ? "on" : "off"}.`, book: await bookView(book) });
});

/* Stock moves in one atomic step, so two changes at once can neither be lost nor go below zero. */
export const updateStock = handle(async (req, res) => {
  const { mode, quantity, reason } = stockSchema.parse(req.body);
  await findOrFail(KidsBook, req.params.id, "Book");

  const filter = { _id: req.params.id, deletedAt: null };
  if (mode === "add" && quantity < 0) filter["formats.physical.stock"] = { $gte: -quantity };
  const change = mode === "add" ? { $inc: { "formats.physical.stock": quantity } } : { $set: { "formats.physical.stock": quantity } };

  const previous = await KidsBook.findOneAndUpdate(filter, change, { new: false });
  if (!previous) throw new KidsError(409, "NOT_ENOUGH_STOCK", "There is not enough stock to remove that many.");

  const from = previous.formats.physical.stock;
  const to = mode === "add" ? from + quantity : quantity;
  await record(req, "book", previous._id, "stock", { from, to, reason });

  res.json({ success: true, message: "Stock updated.", stock: to, previousStock: from });
});

/* A new draft with the same details. Files, ISBNs, SKU and stock belong to the original. */
export const duplicateBook = handle(async (req, res) => {
  const source = await findOrFail(KidsBook, req.params.id, "Book", { trashed: true });
  const data = source.toObject();
  for (const field of ["_id", "__v", "createdAt", "updatedAt", "isbn13", "isbn10", "stats", "rating", "publishedAt", "deletedAt", "deletedBy", "updatedBy"]) {
    delete data[field];
  }
  delete data.formats.physical.sku;
  data.formats.physical.stock = 0;
  data.formats.digital.files = [];
  data.media = { videoUrl: data.media.videoUrl, showSample: data.media.showSample };

  const title = `${source.title.slice(0, 150)} (copy)`;
  const copy = await KidsBook.create({
    ...data, title, slug: await uniqueSlug(KidsBook, title, "book"), status: "draft", createdBy: req.kidsUser._id,
  });
  await record(req, "book", copy._id, "duplicate", { from: String(source._id) });
  res.status(201).json({ success: true, message: "Copy saved as a draft.", book: await bookView(copy) });
});

export const checklist = handle(async (req, res) => {
  const book = await findOrFail(KidsBook, req.params.id, "Book", { trashed: true });
  const issues = await publishIssuesOf(book);
  res.json({ success: true, ready: !issues.length, issues });
});

/* A short-lived download link so the admin can check a paid file. */
export const downloadFile = handle(async (req, res) => {
  const book = await findOrFail(KidsBook, req.params.id, "Book", { trashed: true });
  const file = book.formats.digital.files.find((f) => String(f._id) === req.params.fileId);
  if (!file) throw new KidsError(404, "NOT_FOUND", "File not found.");
  const link = await createDownloadUrl(file.key, { filename: file.fileName || "book", ttl: 300, sensitive: true });
  await record(req, "book", book._id, "download_file", { fileName: file.fileName });
  res.json({ success: true, ...link });
});

export const bookLifecycle = createLifecycle({
  entity: "book",
  label: "Book",
  Model: KidsBook,
  publishProblems: async (book) => [...bookConsistency(book), ...(await publishIssuesOf(book))],
  view: bookView,
  afterDelete: (book) => KidsBook.updateMany({ "merchandising.relatedBooks": book._id }, { $pull: { "merchandising.relatedBooks": book._id } }),
  /* Live bundles need their books live. A bundle of any kind keeps its books out of the trash. */
  guardRemoval: async (book, action) => {
    const removing = action === "trash" || action === "delete";
    const bundles = await bundlesUsing(book._id, removing ? {} : { status: "published" });
    if (bundles.length) {
      throw bookInBundle(bundles, removing ? "Remove this book from these bundles first." : "Unpublish these bundles first.");
    }
  },
});
