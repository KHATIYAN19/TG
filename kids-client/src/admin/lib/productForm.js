/* The product edit form <-> the API. The form keeps numbers and money as the text being typed. */
import { toPaise, toRupeeText } from "../../lib/money.js";
import { INTERNAL_LINK_ERROR, isInternalLink } from "./internalLink.js";

const s = (v) => (v === undefined || v === null ? "" : String(v));
const list = (v) => [...(v || [])];
const assetState = (a) => (a ? { key: a.key, fileName: a.fileName || "", alt: a.alt || "", title: a.title || "", role: a.role || "", photo: a.photo === true, branded: a.branded === true, size: a.size, url: a.url || null, id: a.id } : null);
const assetPayload = (a) => (a ? { key: a.key, fileName: a.fileName, alt: a.alt, title: a.title, ...(a.role ? { role: a.role } : {}), photo: a.photo === true, branded: a.branded === true } : null);
const numberOrNull = (v) => (String(v).trim() === "" ? null : Number(v));
const numberOr = (v, fallback) => (String(v).trim() === "" ? fallback : Number(v));

export const formFromProduct = (p = {}) => {
  const a = p.audience || {};
  const safety = p.safety || {};
  const c = p.compliance || {};
  const media = p.media || {};
  const cancel = p.cancellation || {};
  const m = p.merchandising || {};
  const back = p.returns || {};
  const d = p.dimensions || {};
  return {
    title: s(p.title), slug: s(p.slug), productType: p.productType || "flash_cards", brand: s(p.brand),
    shortDescription: s(p.shortDescription), description: s(p.description),
    highlights: list(p.highlights), boxContents: list(p.boxContents), howToUse: s(p.howToUse),
    specifications: (p.specifications || []).map(({ name, value }) => ({ name, value })),
    categories: list(p.categories), tags: list(p.tags),
    audience: { ageMin: s(a.ageMin), ageMax: s(a.ageMax), skills: list(a.skills), playersMin: s(a.playersMin), playersMax: s(a.playersMax), playTimeMinutes: s(a.playTimeMinutes) },
    safety: { warnings: s(safety.warnings), hasSmallParts: Boolean(safety.hasSmallParts), batteryRequired: Boolean(safety.batteryRequired), certifications: list(safety.certifications) },
    material: s(p.material),
    compliance: { countryOfOrigin: p.id ? s(c.countryOfOrigin) : "India", hsnCode: s(c.hsnCode), gstPercent: s(c.gstPercent ?? 18), manufacturer: s(c.manufacturer) },
    media: {
      cover: assetState(media.cover), gallery: (media.gallery || []).map(assetState),
      videos: (media.videos || []).map((v) => ({ id: v.id, title: s(v.title) })), videoUrl: s(media.videoUrl),
    },
    sku: s(p.sku), mrp: toRupeeText(p.mrpPaise), price: toRupeeText(p.pricePaise),
    stock: s(p.stock ?? 0), trackStock: p.trackStock ?? true, lowStockAt: s(p.lowStockAt ?? 5), allowBackorder: Boolean(p.allowBackorder),
    maxPerOrder: s(p.maxPerOrder ?? 10), dispatchDays: s(p.dispatchDays ?? 2), weightGrams: s(p.weightGrams),
    lengthMm: s(d.lengthMm), widthMm: s(d.widthMm), heightMm: s(d.heightMm), freeShipping: Boolean(p.freeShipping),
    cancellation: {
      allowed: cancel.allowed ?? true, feeType: cancel.feeType || "default",
      feeValue: cancel.feeType === "flat" ? toRupeeText(cancel.feeValue) : cancel.feeType === "percent" ? s(cancel.feeValue) : "",
    },
    returns: {
      returnDays: s(back.returnDays ?? 0), replacementDays: s(back.replacementDays ?? 0), returnFeeType: back.returnFeeType || "none",
      returnFee: back.returnFeeType === "flat" ? toRupeeText(back.returnFeeValue) : back.returnFeeType === "percent" ? s(back.returnFeeValue) : "",
      replacementFee: toRupeeText(back.replacementFeePaise),
    },
    merchandising: {
      badge: s(m.badge), isFeatured: Boolean(m.isFeatured), isNewArrival: Boolean(m.isNewArrival),
      showReviews: m.showReviews ?? true, reviewsShown: s(m.reviewsShown ?? 10), position: s(m.position ?? 9999),
    },
    seo: { metaTitle: s(p.seo?.metaTitle), metaDescription: s(p.seo?.metaDescription) },
    internalNotes: s(p.internalNotes),
    internalLink: s(p.internalLink),
  };
};

const MONEY = [["mrp", "mrpPaise"], ["price", "pricePaise"]];

/* Mistakes the form can see before asking the server. Keys match the server's field names. */
export const productProblems = (f) => {
  const out = {};
  if (f.title.trim().length < 2) out.title = "Enter a title";
  if (!isInternalLink(f.internalLink)) out.internalLink = INTERNAL_LINK_ERROR;
  for (const [field, path] of MONEY) if (toPaise(f[field]) === null) out[path] = "Enter an amount like 299 or 299.50";
  const whole = (v) => String(v).trim() === "" || /^\d+$/.test(String(v).trim());
  for (const [path, v] of [["stock", f.stock], ["lowStockAt", f.lowStockAt], ["maxPerOrder", f.maxPerOrder], ["dispatchDays", f.dispatchDays], ["weightGrams", f.weightGrams],
    ["audience.ageMin", f.audience.ageMin], ["audience.ageMax", f.audience.ageMax], ["audience.playersMin", f.audience.playersMin], ["audience.playersMax", f.audience.playersMax],
    ["audience.playTimeMinutes", f.audience.playTimeMinutes], ["merchandising.position", f.merchandising.position], ["merchandising.reviewsShown", f.merchandising.reviewsShown]]) {
    if (!whole(v)) out[path] = "Use a whole number";
  }
  const { feeType, feeValue } = f.cancellation;
  if (feeType === "flat" && toPaise(feeValue) === null) out["cancellation.feeValue"] = "Enter an amount";
  if (feeType === "percent" && !(Number(feeValue) >= 0 && Number(feeValue) <= 100 && Number.isInteger(Number(feeValue)))) out["cancellation.feeValue"] = "A whole number from 0 to 100";
  const back = f.returns;
  for (const [path, v] of [["returns.returnDays", back.returnDays], ["returns.replacementDays", back.replacementDays]]) {
    if (!whole(v) || Number(v) > 90) out[path] = "A whole number up to 90";
  }
  if (back.returnFeeType === "flat" && toPaise(back.returnFee) === null) out["returns.returnFeeValue"] = "Enter an amount";
  if (back.returnFeeType === "percent" && !(/^\d+$/.test(back.returnFee) && Number(back.returnFee) <= 100)) out["returns.returnFeeValue"] = "A whole number from 0 to 100";
  if (toPaise(back.replacementFee) === null) out["returns.replacementFeePaise"] = "Enter an amount";
  if (f.specifications.some((r) => Boolean(r.name.trim()) !== Boolean(r.value.trim()))) out.specifications = "Each detail needs both a name and a value";
  const size = [f.lengthMm, f.widthMm, f.heightMm].filter((v) => String(v).trim() !== "").length;
  if (size && size < 3) out.dimensions = "Fill all three sizes, or none";
  return out;
};

export const toProductPayload = (f, { create } = {}) => {
  const sizes = [f.lengthMm, f.widthMm, f.heightMm];
  const { feeType, feeValue } = f.cancellation;
  return {
    title: f.title.trim(), slug: f.slug.trim(), productType: f.productType, brand: f.brand.trim(),
    shortDescription: f.shortDescription.trim(), description: f.description.trim(),
    highlights: f.highlights, boxContents: f.boxContents, howToUse: f.howToUse.trim(),
    specifications: f.specifications.filter((r) => r.name.trim() && r.value.trim()),
    categories: f.categories, tags: f.tags,
    audience: {
      ageMin: numberOrNull(f.audience.ageMin), ageMax: numberOrNull(f.audience.ageMax), skills: f.audience.skills,
      playersMin: numberOrNull(f.audience.playersMin), playersMax: numberOrNull(f.audience.playersMax), playTimeMinutes: numberOrNull(f.audience.playTimeMinutes),
    },
    safety: { ...f.safety },
    material: f.material.trim(),
    compliance: { ...f.compliance, hsnCode: f.compliance.hsnCode.trim(), gstPercent: numberOr(f.compliance.gstPercent, 0) },
    media: {
      cover: assetPayload(f.media.cover), gallery: f.media.gallery.map(assetPayload),
      videos: f.media.videos.map((v) => ({ videoId: v.id, title: v.title.trim() })), videoUrl: f.media.videoUrl.trim(),
    },
    sku: f.sku.trim().toUpperCase() || null, mrpPaise: toPaise(f.mrp) || 0, pricePaise: toPaise(f.price) || 0,
    // Stock is set once here; later only through "Update stock", so a sale in between isn't overwritten.
    ...(create ? { stock: numberOr(f.stock, 0) } : {}),
    trackStock: f.trackStock, lowStockAt: numberOr(f.lowStockAt, 5), allowBackorder: f.allowBackorder,
    maxPerOrder: numberOr(f.maxPerOrder, 10), dispatchDays: numberOr(f.dispatchDays, 2), weightGrams: numberOrNull(f.weightGrams),
    dimensions: sizes.every((v) => String(v).trim() !== "") ? { lengthMm: Number(f.lengthMm), widthMm: Number(f.widthMm), heightMm: Number(f.heightMm) } : null,
    freeShipping: f.freeShipping,
    cancellation: { allowed: f.cancellation.allowed, feeType, feeValue: feeType === "flat" ? toPaise(feeValue) || 0 : feeType === "percent" ? Number(feeValue) || 0 : 0 },
    returns: {
      returnDays: Number(f.returns.returnDays) || 0, replacementDays: Number(f.returns.replacementDays) || 0, returnFeeType: f.returns.returnFeeType,
      returnFeeValue: f.returns.returnFeeType === "flat" ? toPaise(f.returns.returnFee) || 0 : f.returns.returnFeeType === "percent" ? Number(f.returns.returnFee) || 0 : 0,
      replacementFeePaise: toPaise(f.returns.replacementFee) || 0,
    },
    merchandising: {
      badge: f.merchandising.badge.trim(), isFeatured: f.merchandising.isFeatured, isNewArrival: f.merchandising.isNewArrival,
      showReviews: f.merchandising.showReviews, reviewsShown: numberOr(f.merchandising.reviewsShown, 10), position: numberOr(f.merchandising.position, 9999),
    },
    seo: { metaTitle: f.seo.metaTitle.trim(), metaDescription: f.seo.metaDescription.trim() },
    internalNotes: f.internalNotes.trim(),
    internalLink: f.internalLink.trim(),
  };
};
