/*
  The public product shop (no sign-in). The same two rules as the book store: only published products,
  and every answer is built field by field, so SKUs and notes can never leak.
  A stock count only shows once fewer are left than one order may have.
*/
import { z } from "zod";

import { PRODUCT_TYPES } from "../../config/kidsCatalog.js";
import KidsProduct from "../../models/kids/KidsProduct.js";
import KidsVideo from "../../models/kids/KidsVideo.js";
import { getStoreSettings } from "../../models/kids/KidsSettings.js";
import { escapeRegex } from "../../services/kids/catalog/common.js";
import { publicBadge } from "../../services/kids/catalog/rules.js";
import { publicAsset } from "../../services/kids/catalog/media.js";
import { cached, sendList } from "../../services/kids/catalog/storeCache.js";
import { KidsError, handle } from "../../services/kids/errors.js";
import { offersFor, productFeeRule, returnPolicyOf } from "../../services/kids/orders/cart.js";
import { MIN_PAISE, buyableLimit, hasStock } from "../../services/kids/orders/products.js";
import { ratingView } from "../../services/kids/reviews.js";
import { videoView } from "../../services/kids/video/playback.js";

const VISIBLE = Object.freeze({ status: "published", deletedAt: null });

const listSchema = z.strictObject({
  search: z.string().trim().max(80).optional(),
  type: z.enum(PRODUCT_TYPES).optional(),
  category: z.string().trim().max(60).optional(),
  ages: z.string().regex(/^(\d{1,2})-(\d{1,2})$/, "Use an age band like 3-5").optional(),
  sort: z.enum(["recommended", "newest", "price_low", "price_high", "rating"]).default("recommended"),
  page: z.coerce.number().int().min(1).max(1000).default(1),
  limit: z.coerce.number().int().min(1).max(48).default(24),
});

const SORTS = {
  recommended: { "merchandising.isFeatured": -1, "merchandising.position": 1, publishedAt: -1, _id: 1 },
  newest: { publishedAt: -1, _id: 1 },
  price_low: { pricePaise: 1, _id: 1 },
  price_high: { pricePaise: -1, _id: 1 },
  rating: { average: -1, "rating.count": -1, _id: 1 },
};

const image = async (asset, fallbackAlt) => {
  const a = await publicAsset(asset);
  if (!a?.url) return null;
  return { url: a.url, srcset: a.srcset, width: a.width, height: a.height, placeholder: a.placeholder, alt: a.alt || fallbackAlt, photo: a.photo === true };
};

/* Pictures the shop may show, in order: the cover, then the gallery, without any marked as carrying thedoodle branding on a resold product. */
const shownAssets = (p) => [p.media.cover, ...p.media.gallery].filter((a) => a?.key && a.branded !== true);

const availability = (p) => {
  if (!p.trackStock) return "in_stock";
  if (p.stock <= 0) return p.allowBackorder ? "backorder" : "out_of_stock";
  return p.stock <= p.lowStockAt ? "few_left" : "in_stock";
};

const card = async (p, settings) => ({
  slug: p.slug, title: p.title, productType: p.productType, brand: p.brand, shortDescription: p.shortDescription,
  categories: p.categories, ageMin: p.audience.ageMin ?? null, ageMax: p.audience.ageMax ?? null,
  badge: publicBadge(p.merchandising.badge), isNewArrival: p.merchandising.isNewArrival,
  rating: ratingView(p.rating),
  cover: await image(shownAssets(p)[0], p.title),
  // Every picture the product has, so a card can show them all; and what is in the box, as the admin wrote it.
  pictures: (await Promise.all(shownAssets(p).map((a, i) => image(a, i === 0 ? p.title : `${p.title}, picture ${i + 1}`)))).filter(Boolean),
  boxContents: (p.boxContents || []).slice(0, 4),
  pricePaise: p.pricePaise, mrpPaise: p.mrpPaise,
  discountPercent: p.mrpPaise > p.pricePaise ? Math.round(((p.mrpPaise - p.pricePaise) * 100) / p.mrpPaise) : 0,
  availability: availability(p),
  canBuy: Boolean(settings.shop.cartEnabled && settings.physicalSalesEnabled && p.pricePaise >= MIN_PAISE && hasStock(p)),
  maxPerOrder: buyableLimit(p, p.maxPerOrder), // never more than can be had
  freeShipping: p.freeShipping,
});

const detail = async (p, settings) => {
  const ids = p.media.videos.map((v) => v.video);
  const found = ids.length ? await KidsVideo.find({ _id: { $in: ids }, status: "ready" }) : [];
  const byId = new Map(found.map((v) => [String(v._id), v]));
  const videos = await Promise.all(
    p.media.videos.filter((ref) => byId.has(String(ref.video))).map(async (ref) => {
      const v = await videoView(byId.get(String(ref.video)));
      return { id: v.id, title: ref.title || v.title || "Video", duration: v.duration, poster: v.poster, hlsUrl: v.hlsUrl };
    })
  );
  const images = (await Promise.all(shownAssets(p).map((a, i) => image(a, i === 0 ? p.title : `${p.title}, picture ${i + 1}`)))).filter(Boolean);
  return {
    ...(await card(p, settings)),
    showReviews: p.merchandising.showReviews, reviewsShown: p.merchandising.reviewsShown,
    description: p.description, highlights: p.highlights, boxContents: p.boxContents, howToUse: p.howToUse,
    specifications: p.specifications.map((s) => ({ name: s.name, value: s.value })),
    audience: {
      skills: p.audience.skills, playersMin: p.audience.playersMin ?? null, playersMax: p.audience.playersMax ?? null,
      playTimeMinutes: p.audience.playTimeMinutes ?? null,
    },
    safety: { warnings: p.safety.warnings, hasSmallParts: p.safety.hasSmallParts, batteryRequired: p.safety.batteryRequired, certifications: p.safety.certifications },
    material: p.material, countryOfOrigin: p.compliance.countryOfOrigin, manufacturer: p.compliance.manufacturer,
    weightGrams: p.weightGrams || null,
    dimensions: p.dimensions ? { lengthMm: p.dimensions.lengthMm, widthMm: p.dimensions.widthMm, heightMm: p.dimensions.heightMm } : null,
    dispatchDays: p.dispatchDays,
    cancellation: { allowed: p.cancellation.allowed && settings.cancellation.buyerCanCancel, feeRule: productFeeRule(p, settings.cancellation) },
    returnPolicy: returnPolicyOf("product", p, settings),
    images, videos, videoUrl: p.media.videoUrl || "",
    seo: { metaTitle: p.seo.metaTitle, metaDescription: p.seo.metaDescription },
  };
};

const cards = async (docs, settings) => Promise.all(docs.map((d) => card(d, settings)));

const productList = async (query) => {
  const match = { ...VISIBLE };
  if (query.type) match.productType = query.type;
  if (query.category) match.categories = query.category;
  if (query.ages) {
    const [low, high] = query.ages.split("-").map(Number);
    match["audience.ageMin"] = { $lte: high };
    match["audience.ageMax"] = { $gte: low };
  }
  if (query.search) {
    const pattern = new RegExp(escapeRegex(query.search), "i");
    match.$or = ["title", "brand", "categories", "tags", "audience.skills"].map((f) => ({ [f]: pattern }));
  }
  const [rows, total, settings, types, categories] = await Promise.all([
    KidsProduct.aggregate([
      { $match: match },
      { $addFields: { average: { $cond: [{ $gt: ["$rating.count", 0] }, { $divide: ["$rating.sum", "$rating.count"] }, 0] } } },
      { $sort: SORTS[query.sort] },
      { $skip: (query.page - 1) * query.limit },
      { $limit: query.limit },
      { $project: { _id: 1 } },
    ]),
    KidsProduct.countDocuments(match),
    getStoreSettings(),
    // Only choices that would actually find something.
    KidsProduct.distinct("productType", VISIBLE),
    KidsProduct.distinct("categories", VISIBLE),
  ]);
  const docs = await KidsProduct.find({ _id: { $in: rows.map((r) => r._id) } });
  const byId = new Map(docs.map((d) => [String(d._id), d]));
  return {
    products: await cards(rows.map((r) => byId.get(String(r._id))).filter(Boolean), settings),
    total, page: query.page, pages: Math.ceil(total / query.limit),
    filters: { types: types.sort(), categories: categories.sort() },
  };
};

export const storeProducts = handle(async (req, res) => {
  const query = listSchema.parse(req.query);
  sendList(res, await cached(`products ${JSON.stringify(query)}`, () => productList(query)));
});

export const storeProduct = handle(async (req, res) => {
  const product = await KidsProduct.findOne({ ...VISIBLE, slug: String(req.params.slug).toLowerCase() });
  if (!product) throw new KidsError(404, "NOT_FOUND", "We couldn't find that product.");
  const settings = await getStoreSettings();
  const related = await KidsProduct.find({ ...VISIBLE, _id: { $ne: product._id }, $or: [{ productType: product.productType }, { categories: { $in: product.categories } }] })
    .sort(SORTS.recommended).limit(4);
  // Too few like it: the shop's own picks fill the row.
  if (related.length < 4) {
    const seen = [product._id, ...related.map((r) => r._id)];
    related.push(...(await KidsProduct.find({ ...VISIBLE, _id: { $nin: seen } }).sort(SORTS.recommended).limit(4 - related.length)));
  }
  res.json({ success: true, product: await detail(product, settings), related: await cards(related, settings) });
});

/* What the whole shop needs to say: delivery, the free-delivery line and the offers on show. */
const shopDetails = async () => {
  const settings = await getStoreSettings();
  const offers = await offersFor(0);
  return {
    cartEnabled: settings.shop.cartEnabled && settings.physicalSalesEnabled,
    minOrderPaise: settings.shop.minOrderPaise,
    delivery: { chargePaise: settings.delivery.chargePaise, freeAbovePaise: settings.delivery.freeAbovePaise },
    offers: offers.map(({ code, text, minOrderPaise }) => ({ code, text, minOrderPaise })),
  };
};

export const shopInfo = handle(async (req, res) => sendList(res, await cached("shop", shopDetails)));
