import KidsBook from "../../../models/kids/KidsBook.js";
import KidsBundle from "../../../models/kids/KidsBundle.js";
import { summary as bookLine } from "./bookController.js";
import { handle } from "../../../services/kids/errors.js";
import {
  assetsOf, checkVideoRefs, deleteUnusedFiles, publicAsset, resolveBodyAssets, videoProblems, videosView,
} from "../../../services/kids/catalog/media.js";
import { bundleKind, bundlePricing, bundlePublishProblems } from "../../../services/kids/catalog/rules.js";
import {
  applyPatch, assertVersion, baseFilter, booksOf, changedFields, escapeRegex, findOrFail, invalid,
  notReady, paginate, record, uniqueSlug,
} from "../../../services/kids/catalog/common.js";
import { createLifecycle } from "./lifecycle.js";
import { createBundleSchema, updateBundleSchema, listBundlesSchema, formatParam, toggleFormatSchema } from "./schemas.js";

const publishIssuesOf = async (bundle, books) => [
  ...bundlePublishProblems(bundle, books || (await booksOf(bundle))),
  ...(await videoProblems(bundle)),
];

export const bundleView = async (bundle) => {
  const books = await booksOf(bundle);
  const { _id, __v, media, books: ids, ...rest } = bundle.toObject();
  const issues = await publishIssuesOf(bundle, books);
  return {
    ...rest,
    id: String(_id),
    version: __v,
    books: await Promise.all(books.map(bookLine)),
    pricing: bundlePricing(bundle, books), // MRP, "bought separately", savings, stock
    media: {
      cover: await publicAsset(bundle.media.cover),
      gallery: await Promise.all(bundle.media.gallery.map(publicAsset)),
      videos: await videosView(bundle),
    },
    // For a live bundle, anything here needs attention (e.g. a book's price dropped below the bundle's saving).
    publishIssues: issues,
  };
};

const assertValidChange = async (bundle) => {
  await bundle.validate();

  if (bundle.isModified("books")) {
    const count = await KidsBook.countDocuments({ _id: { $in: bundle.books }, deletedAt: null });
    if (count !== bundle.books.length) throw invalid([{ path: "books", message: "A selected book does not exist or is in the trash" }]);
  }
  const { startsAt, endsAt } = bundle.offer || {};
  if (startsAt && endsAt && startsAt >= endsAt) throw invalid([{ path: "offer.endsAt", message: "The offer must end after it starts" }]);

  if (bundle.isModified("media.videos")) await checkVideoRefs(bundle);

  if (bundle.status === "published") {
    const issues = await publishIssuesOf(bundle);
    if (issues.length) throw notReady(issues, "This change would leave a published bundle incomplete. Fix it, or unpublish the bundle first.");
  }
};

const saveChange = async (req, bundle, filesBefore, action) => {
  await assertValidChange(bundle);
  const fields = changedFields(bundle);
  bundle.updatedBy = req.kidsUser._id;
  await bundle.save();
  await record(req, "bundle", bundle._id, action, { fields });

  const kept = new Set(assetsOf(bundle).map((a) => a.key));
  const dropped = filesBefore.filter((key) => !kept.has(key));
  if (dropped.length) await deleteUnusedFiles(dropped);
};

export const createBundle = handle(async (req, res) => {
  const body = createBundleSchema.parse(req.body);
  await resolveBodyAssets(body);

  const slug = body.slug || (await uniqueSlug(KidsBundle, body.title, "bundle"));
  const bundle = new KidsBundle({ title: body.title, slug, createdBy: req.kidsUser._id });
  applyPatch(bundle, { ...body, slug });
  await assertValidChange(bundle);
  await bundle.save();
  await record(req, "bundle", bundle._id, "create");

  res.status(201).json({ success: true, message: "Bundle saved as a draft.", bundle: await bundleView(bundle) });
});

/* Price and savings preview while the admin is still choosing books. Saves nothing. */
export const previewBundle = handle(async (req, res) => {
  const body = createBundleSchema.partial().parse(req.body);
  delete body.media;
  const draft = new KidsBundle({ title: body.title || "Preview", slug: "preview", createdBy: req.kidsUser._id });
  applyPatch(draft, { ...body, title: draft.title, slug: draft.slug });
  const books = await booksOf(draft);
  res.json({ success: true, pricing: bundlePricing(draft, books), books: await Promise.all(books.map(bookLine)) });
});

export const listBundles = handle(async (req, res) => {
  const query = listBundlesSchema.parse(req.query);
  const filter = baseFilter(query);
  if (query.bookId) filter.books = query.bookId;
  if (query.search) {
    const pattern = new RegExp(escapeRegex(query.search), "i");
    filter.$or = ["title", "slug", "formats.physical.sku"].map((f) => ({ [f]: pattern }));
  }

  const { docs, ...meta } = await paginate(KidsBundle, filter, query);
  const bundles = await Promise.all(
    docs.map(async (bundle) => {
      const books = await booksOf(bundle);
      return {
        id: String(bundle._id), version: bundle.__v, title: bundle.title, slug: bundle.slug, status: bundle.status,
        kind: bundleKind(bundle), offer: bundle.offer, unitsSold: bundle.stats.unitsSold,
        cover: await publicAsset(bundle.media.cover), bookCount: books.length, bookTitles: books.map((b) => b.title),
        bookCovers: await Promise.all(books.slice(0, 5).map(async (b) => ({ id: String(b._id), title: b.title, cover: await publicAsset(b.media.cover) }))),
        pricing: bundlePricing(bundle, books),
        needsAttention: bundle.status === "published" && (await publishIssuesOf(bundle, books)).length > 0,
        isFeatured: bundle.merchandising.isFeatured, position: bundle.merchandising.position,
        updatedAt: bundle.updatedAt, deletedAt: bundle.deletedAt,
      };
    })
  );
  res.json({ success: true, bundles, ...meta });
});

export const getBundle = handle(async (req, res) => {
  const bundle = await findOrFail(KidsBundle, req.params.id, "Bundle", { trashed: true });
  res.json({ success: true, bundle: await bundleView(bundle) });
});

export const updateBundle = handle(async (req, res) => {
  const { version, ...changes } = updateBundleSchema.parse(req.body);
  const bundle = await findOrFail(KidsBundle, req.params.id, "Bundle");
  assertVersion(bundle, version);
  const before = assetsOf(bundle).map((a) => a.key);

  await resolveBodyAssets(changes, bundle);
  if (changes.slug === "") delete changes.slug;
  applyPatch(bundle, changes);
  await saveChange(req, bundle, before, "update");

  res.json({ success: true, message: "Bundle updated.", bundle: await bundleView(bundle) });
});

export const toggleBundleFormat = handle(async (req, res) => {
  const format = formatParam.parse(req.params.format);
  const { enabled } = toggleFormatSchema.parse(req.body);
  const bundle = await findOrFail(KidsBundle, req.params.id, "Bundle");

  bundle.formats[format].enabled = enabled;
  await saveChange(req, bundle, [], `${format}_${enabled ? "on" : "off"}`);

  res.json({ success: true, message: `${format === "physical" ? "Physical" : "Digital"} bundle switched ${enabled ? "on" : "off"}.`, bundle: await bundleView(bundle) });
});

/* A draft with the same books, words and price. The SKU must be its own, and offer dates start afresh. */
export const duplicateBundle = handle(async (req, res) => {
  const source = await findOrFail(KidsBundle, req.params.id, "Bundle", { trashed: true });
  const data = source.toObject();
  for (const field of ["_id", "__v", "createdAt", "updatedAt", "stats", "publishedAt", "deletedAt", "deletedBy", "updatedBy", "offer"]) {
    delete data[field];
  }
  delete data.formats.physical.sku;

  const title = `${source.title.slice(0, 150)} (copy)`;
  const copy = await KidsBundle.create({
    ...data, title, slug: await uniqueSlug(KidsBundle, title, "bundle"), status: "draft", createdBy: req.kidsUser._id,
  });
  await record(req, "bundle", copy._id, "duplicate", { from: String(source._id) });
  res.status(201).json({ success: true, message: "Copy saved as a draft.", bundle: await bundleView(copy) });
});

export const bundleChecklist = handle(async (req, res) => {
  const bundle = await findOrFail(KidsBundle, req.params.id, "Bundle", { trashed: true });
  const issues = await publishIssuesOf(bundle);
  res.json({ success: true, ready: !issues.length, issues });
});

export const bundleLifecycle = createLifecycle({
  entity: "bundle",
  label: "Bundle",
  Model: KidsBundle,
  publishProblems: (bundle) => publishIssuesOf(bundle),
  view: bundleView,
});
