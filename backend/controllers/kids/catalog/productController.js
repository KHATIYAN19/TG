/* Admin: physical products. The same draft -> published -> archived and trash steps as books. */
import KidsProduct from "../../../models/kids/KidsProduct.js";
import { KidsError, handle } from "../../../services/kids/errors.js";
import {
  assetsOf, checkVideoRefs, deleteUnusedFiles, publicAsset, resolveBodyAssets, videoProblems, videosView,
} from "../../../services/kids/catalog/media.js";
import { productConsistency, productPublishProblems } from "../../../services/kids/catalog/rules.js";
import {
  applyPatch, assertVersion, baseFilter, changedFields, escapeRegex, findOrFail, invalid, notReady, paginate, record, uniqueSlug,
} from "../../../services/kids/catalog/common.js";
import { createLifecycle } from "./lifecycle.js";
import { createProductSchema, updateProductSchema, listProductsSchema } from "./productSchemas.js";
import { stockSchema } from "./schemas.js";

const stockState = (p) => {
  if (!p.trackStock) return "not_tracked";
  if (p.stock === 0) return p.allowBackorder ? "backorder" : "out_of_stock";
  return p.stock <= p.lowStockAt ? "low_stock" : "in_stock";
};

const summary = async (p) => ({
  id: String(p._id), version: p.__v, title: p.title, slug: p.slug, status: p.status, productType: p.productType, brand: p.brand,
  categories: p.categories, ageMin: p.audience.ageMin ?? null, ageMax: p.audience.ageMax ?? null,
  cover: await publicAsset(p.media.cover), imageCount: p.media.gallery.length, videoCount: p.media.videos.length,
  pricePaise: p.pricePaise, mrpPaise: p.mrpPaise, sku: p.sku || null, stock: p.stock, stockState: stockState(p),
  cancellation: { allowed: p.cancellation.allowed, feeType: p.cancellation.feeType, feeValue: p.cancellation.feeValue },
  isFeatured: p.merchandising.isFeatured, position: p.merchandising.position, unitsSold: p.stats.unitsSold,
  internalLink: p.internalLink || "",
  updatedAt: p.updatedAt, deletedAt: p.deletedAt,
});

const publishIssuesOf = async (p) => [...productPublishProblems(p), ...(await videoProblems(p))];

export const productView = async (product) => {
  const { _id, __v, media, ...rest } = product.toObject();
  return {
    ...rest,
    id: String(_id),
    version: __v,
    stockState: stockState(product),
    media: {
      videoUrl: media.videoUrl,
      cover: await publicAsset(product.media.cover),
      gallery: await Promise.all(product.media.gallery.map(publicAsset)),
      videos: await videosView(product),
    },
    publishIssues: await publishIssuesOf(product),
  };
};

const assertValidChange = async (product) => {
  await product.validate();
  const broken = productConsistency(product);
  if (broken.length) throw invalid(broken);
  if (product.isModified("media.videos")) await checkVideoRefs(product);
  // A live product must stay complete.
  if (product.status === "published") {
    const issues = await publishIssuesOf(product);
    if (issues.length) throw notReady(issues, "This change would leave a published product incomplete. Fix it, or unpublish it first.");
  }
};

export const createProduct = handle(async (req, res) => {
  const body = createProductSchema.parse(req.body);
  await resolveBodyAssets(body);
  const slug = body.slug || (await uniqueSlug(KidsProduct, body.title, "product"));
  const product = new KidsProduct({ title: body.title, slug, createdBy: req.kidsUser._id });
  applyPatch(product, { ...body, slug });
  await assertValidChange(product);
  await product.save();
  await record(req, "product", product._id, "create");
  res.status(201).json({ success: true, message: "Product saved as a draft.", product: await productView(product) });
});

export const listProducts = handle(async (req, res) => {
  const query = listProductsSchema.parse(req.query);
  const filter = baseFilter(query);
  if (query.productType) filter.productType = query.productType;
  if (query.category) filter.categories = query.category;
  if (query.lowStock) Object.assign(filter, { trackStock: true, $expr: { $lte: ["$stock", "$lowStockAt"] } });
  if (query.search) {
    const pattern = new RegExp(escapeRegex(query.search), "i");
    filter.$or = ["title", "slug", "brand", "sku", "tags"].map((f) => ({ [f]: pattern }));
  }
  const { docs, ...meta } = await paginate(KidsProduct, filter, query);
  res.json({ success: true, products: await Promise.all(docs.map(summary)), ...meta });
});

export const getProduct = handle(async (req, res) => {
  const product = await findOrFail(KidsProduct, req.params.id, "Product", { trashed: true });
  res.json({ success: true, product: await productView(product) });
});

export const updateProduct = handle(async (req, res) => {
  const { version, ...changes } = updateProductSchema.parse(req.body);
  const product = await findOrFail(KidsProduct, req.params.id, "Product");
  assertVersion(product, version);
  const before = assetsOf(product).map((a) => a.key);

  await resolveBodyAssets(changes, product);
  if (changes.slug === "") delete changes.slug;
  applyPatch(product, changes);
  await assertValidChange(product);
  const fields = changedFields(product);
  product.updatedBy = req.kidsUser._id;
  await product.save();
  await record(req, "product", product._id, "update", { fields });

  const kept = new Set(assetsOf(product).map((a) => a.key));
  await deleteUnusedFiles(before.filter((key) => !kept.has(key)));
  res.json({ success: true, message: "Product updated.", product: await productView(product) });
});

/* Stock moves in one atomic step, so two changes at once can neither be lost nor go below zero. */
export const updateProductStock = handle(async (req, res) => {
  const { mode, quantity, reason } = stockSchema.parse(req.body);
  await findOrFail(KidsProduct, req.params.id, "Product");
  const filter = { _id: req.params.id, deletedAt: null };
  if (mode === "add" && quantity < 0) filter.stock = { $gte: -quantity };
  const previous = await KidsProduct.findOneAndUpdate(filter, mode === "add" ? { $inc: { stock: quantity } } : { $set: { stock: quantity } }, { new: false });
  if (!previous) throw new KidsError(409, "NOT_ENOUGH_STOCK", "There is not enough stock to remove that many.");
  const from = previous.stock;
  const to = mode === "add" ? from + quantity : quantity;
  await record(req, "product", previous._id, "stock", { from, to, reason });
  res.json({ success: true, message: "Stock updated.", stock: to, previousStock: from });
});

/* A new draft with the same details. Pictures, SKU and stock belong to the original. */
export const duplicateProduct = handle(async (req, res) => {
  const source = await findOrFail(KidsProduct, req.params.id, "Product", { trashed: true });
  const data = source.toObject();
  for (const field of ["_id", "__v", "createdAt", "updatedAt", "stats", "rating", "publishedAt", "deletedAt", "deletedBy", "updatedBy", "sku"]) delete data[field];
  data.stock = 0;
  data.media = { videoUrl: data.media.videoUrl };
  const title = `${source.title.slice(0, 150)} (copy)`;
  const copy = await KidsProduct.create({ ...data, title, slug: await uniqueSlug(KidsProduct, title, "product"), status: "draft", createdBy: req.kidsUser._id });
  await record(req, "product", copy._id, "duplicate", { from: String(source._id) });
  res.status(201).json({ success: true, message: "Copy saved as a draft.", product: await productView(copy) });
});

export const productChecklist = handle(async (req, res) => {
  const product = await findOrFail(KidsProduct, req.params.id, "Product", { trashed: true });
  const issues = await publishIssuesOf(product);
  res.json({ success: true, ready: !issues.length, issues });
});

export const productLifecycle = createLifecycle({
  entity: "product",
  label: "Product",
  Model: KidsProduct,
  publishProblems: async (p) => [...productConsistency(p), ...(await publishIssuesOf(p))],
  view: productView,
});
