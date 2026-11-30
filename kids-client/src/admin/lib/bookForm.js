/*
  The edit form <-> the API. Pure functions.
  The form keeps numbers and money as the text being typed; toPayload() converts them.
  An edit sends ONLY what changed (changesBetween), so it can't wipe or overwrite anything else.
*/
import { toPaise, toRupeeText } from "../../lib/money.js";
import { INTERNAL_LINK_ERROR, isInternalLink } from "./internalLink.js";

const s = (v) => (v === undefined || v === null ? "" : String(v));
const list = (v) => [...(v || [])];

const assetState = (a) =>
  a ? { key: a.key, fileName: a.fileName || "", alt: a.alt || "", title: a.title || "", size: a.size, url: a.url || null, id: a.id } : null;

export const formFromBook = (book = {}) => {
  const a = book.audience || {};
  const safety = book.safety || {};
  const c = book.compliance || {};
  const media = book.media || {};
  const p = book.formats?.physical || {};
  const d = book.formats?.digital || {};
  const m = book.merchandising || {};
  const dim = p.dimensions || {};
  const isNew = !book.id;

  return {
    title: s(book.title), slug: s(book.slug), subtitle: s(book.subtitle),
    shortDescription: s(book.shortDescription), description: s(book.description),
    bookType: book.bookType || "story",
    authors: list(book.authors), illustrators: list(book.illustrators), translators: list(book.translators),
    publisher: s(book.publisher), imprint: s(book.imprint), edition: s(book.edition),
    publicationDate: book.publicationDate ? String(book.publicationDate).slice(0, 10) : "",
    isbn13: s(book.isbn13), isbn10: s(book.isbn10), languages: list(book.languages), pageCount: s(book.pageCount),
    audience: {
      ageMin: s(a.ageMin), ageMax: s(a.ageMax), readingLevel: a.readingLevel || "not_applicable",
      gradeLevels: list(a.gradeLevels), readingTimeMinutes: s(a.readingTimeMinutes), skills: list(a.skills), themes: list(a.themes),
    },
    categories: list(book.categories), tags: list(book.tags),
    highlights: list(book.highlights), tableOfContents: list(book.tableOfContents),
    safety: { warnings: s(safety.warnings), hasSmallParts: Boolean(safety.hasSmallParts), contentNotes: s(safety.contentNotes) },
    compliance: { countryOfOrigin: isNew ? "India" : s(c.countryOfOrigin), hsnCode: s(c.hsnCode), gstPercent: s(c.gstPercent ?? 0), manufacturer: s(c.manufacturer) },
    media: {
      cover: assetState(media.cover), backCover: assetState(media.backCover), preview: assetState(media.preview), showSample: media.showSample ?? true,
      gallery: (media.gallery || []).map(assetState),
      videos: (media.videos || []).map((v) => ({ id: v.id, title: s(v.title) })),
      videoUrl: s(media.videoUrl),
    },
    formats: {
      physical: {
        enabled: Boolean(p.enabled), mrp: toRupeeText(p.mrpPaise), price: toRupeeText(p.pricePaise), sku: s(p.sku),
        binding: p.binding || "paperback", paperType: s(p.paperType), isColorPrint: p.isColorPrint ?? true,
        weightGrams: s(p.weightGrams), lengthMm: s(dim.lengthMm), widthMm: s(dim.widthMm), heightMm: s(dim.heightMm),
        trackStock: p.trackStock ?? true, stock: s(p.stock ?? 0), lowStockAt: s(p.lowStockAt ?? 5),
        allowBackorder: Boolean(p.allowBackorder), maxPerOrder: s(p.maxPerOrder ?? 5), dispatchDays: s(p.dispatchDays ?? 2),
        freeShipping: Boolean(p.freeShipping), shippingCharge: toRupeeText(p.shippingChargePaise), cancellationFee: toRupeeText(p.cancellationFeePaise),
        codAllowed: Boolean(p.codAllowed), returnDays: s(p.returnDays ?? 7),
        cancellable: p.cancellable ?? true, cancellationFeeType: p.cancellationFeeType || "default", cancellationFeePercent: s(p.cancellationFeePercent || ""),
        replacementDays: s(p.replacementDays ?? 0), returnFeeType: p.returnFeeType || "none",
        returnFee: p.returnFeeType === "flat" ? toRupeeText(p.returnFeeValue) : p.returnFeeType === "percent" ? s(p.returnFeeValue) : "",
        replacementFee: toRupeeText(p.replacementFeePaise),
      },
      digital: {
        enabled: Boolean(d.enabled), mrp: toRupeeText(d.mrpPaise), price: toRupeeText(d.pricePaise), isFree: Boolean(d.isFree),
        files: (d.files || []).map(assetState), accessDays: s(d.accessDays ?? 0), maxDownloads: s(d.maxDownloads ?? 5),
        allowOnlineReading: d.allowOnlineReading ?? true,
        returnDays: s(d.returnDays ?? 0), returnFeeType: d.returnFeeType || "none",
        returnFee: d.returnFeeType === "flat" ? toRupeeText(d.returnFeeValue) : d.returnFeeType === "percent" ? s(d.returnFeeValue) : "",
      },
    },
    merchandising: {
      badge: s(m.badge), isFeatured: Boolean(m.isFeatured), isNewArrival: Boolean(m.isNewArrival),
      soldIndividually: m.soldIndividually ?? true, showReviews: Boolean(m.showReviews), reviewsShown: s(m.reviewsShown ?? 5), position: s(m.position ?? 9999), relatedBooks: (m.relatedBooks || []).map(String),
    },
    seo: { metaTitle: s(book.seo?.metaTitle), metaDescription: s(book.seo?.metaDescription) },
    internalNotes: s(book.internalNotes),
    internalLink: s(book.internalLink),
  };
};

const optionalNumber = (v) => (String(v).trim() === "" ? null : Number(v));
const numberOr = (v, fallback) => (String(v).trim() === "" ? fallback : Number(v));
const assetPayload = (a) => (a ? { key: a.key, fileName: a.fileName, alt: a.alt, title: a.title } : null);

const dimensions = (p) => {
  const values = [p.lengthMm, p.widthMm, p.heightMm];
  return values.every((v) => String(v).trim() !== "")
    ? { lengthMm: Number(p.lengthMm), widthMm: Number(p.widthMm), heightMm: Number(p.heightMm) }
    : null;
};

export const toPayload = (f) => {
  const p = f.formats.physical;
  const d = f.formats.digital;
  const trimmed = (v) => v.trim();

  return {
    title: trimmed(f.title), slug: trimmed(f.slug), subtitle: trimmed(f.subtitle),
    shortDescription: trimmed(f.shortDescription), description: trimmed(f.description), bookType: f.bookType,
    authors: f.authors, illustrators: f.illustrators, translators: f.translators,
    publisher: trimmed(f.publisher), imprint: trimmed(f.imprint), edition: trimmed(f.edition),
    publicationDate: f.publicationDate || null,
    isbn13: trimmed(f.isbn13) || null, isbn10: trimmed(f.isbn10) || null,
    languages: f.languages, pageCount: optionalNumber(f.pageCount),
    audience: {
      ageMin: optionalNumber(f.audience.ageMin), ageMax: optionalNumber(f.audience.ageMax),
      readingLevel: f.audience.readingLevel, gradeLevels: f.audience.gradeLevels,
      readingTimeMinutes: optionalNumber(f.audience.readingTimeMinutes), skills: f.audience.skills, themes: f.audience.themes,
    },
    categories: f.categories, tags: f.tags, highlights: f.highlights, tableOfContents: f.tableOfContents,
    safety: { ...f.safety },
    compliance: { ...f.compliance, hsnCode: trimmed(f.compliance.hsnCode), gstPercent: numberOr(f.compliance.gstPercent, 0) },
    media: {
      cover: assetPayload(f.media.cover), backCover: assetPayload(f.media.backCover), preview: assetPayload(f.media.preview), showSample: f.media.showSample,
      gallery: f.media.gallery.map(assetPayload),
      videos: f.media.videos.map((v) => ({ videoId: v.id, title: v.title.trim() })),
      videoUrl: trimmed(f.media.videoUrl),
    },
    formats: {
      physical: {
        enabled: p.enabled, mrpPaise: toPaise(p.mrp), pricePaise: toPaise(p.price), sku: trimmed(p.sku).toUpperCase() || null,
        binding: p.binding, paperType: trimmed(p.paperType), isColorPrint: p.isColorPrint,
        weightGrams: optionalNumber(p.weightGrams), dimensions: dimensions(p),
        trackStock: p.trackStock, stock: numberOr(p.stock, 0), lowStockAt: numberOr(p.lowStockAt, 5),
        allowBackorder: p.allowBackorder, maxPerOrder: numberOr(p.maxPerOrder, 5), dispatchDays: numberOr(p.dispatchDays, 2),
        freeShipping: p.freeShipping, shippingChargePaise: p.freeShipping ? 0 : toPaise(p.shippingCharge),
        cancellationFeePaise: toPaise(p.cancellationFee),
        codAllowed: p.codAllowed, returnDays: numberOr(p.returnDays, 0),
        cancellable: p.cancellable, cancellationFeeType: p.cancellationFeeType, cancellationFeePercent: numberOr(p.cancellationFeePercent, 0),
        replacementDays: numberOr(p.replacementDays, 0), returnFeeType: p.returnFeeType,
        returnFeeValue: p.returnFeeType === "flat" ? toPaise(p.returnFee) || 0 : p.returnFeeType === "percent" ? Number(p.returnFee) || 0 : 0,
        replacementFeePaise: toPaise(p.replacementFee) || 0,
      },
      digital: {
        enabled: d.enabled, mrpPaise: toPaise(d.mrp), pricePaise: d.isFree ? 0 : toPaise(d.price), isFree: d.isFree,
        files: d.files.map(assetPayload), accessDays: numberOr(d.accessDays, 0), maxDownloads: numberOr(d.maxDownloads, 5),
        allowOnlineReading: d.allowOnlineReading,
        returnDays: d.isFree ? 0 : numberOr(d.returnDays, 0), returnFeeType: d.returnFeeType,
        returnFeeValue: d.returnFeeType === "flat" ? toPaise(d.returnFee) || 0 : d.returnFeeType === "percent" ? Number(d.returnFee) || 0 : 0,
      },
    },
    merchandising: { ...f.merchandising, badge: trimmed(f.merchandising.badge), position: numberOr(f.merchandising.position, 9999), reviewsShown: numberOr(f.merchandising.reviewsShown, 5) },
    seo: { ...f.seo },
    internalNotes: trimmed(f.internalNotes),
    internalLink: trimmed(f.internalLink),
  };
};

/* A new book: everything filled in; empty slug is left for the server to make from the title. */
export const createPayload = (form) => {
  const body = toPayload(form);
  if (!body.slug) delete body.slug;
  return body;
};

const GROUPS = new Set(["audience", "safety", "compliance", "media", "formats", "formats.physical", "formats.digital", "merchandising", "seo"]);

/* Only the fields that differ. Opening stock is never part of an edit (it has its own screen). */
export const changesBetween = (before, after, prefix = "") => {
  const out = {};
  for (const [key, value] of Object.entries(after)) {
    const path = prefix + key;
    if (path === "formats.physical.stock" || (path === "slug" && !value)) continue;
    if (GROUPS.has(path)) {
      const inner = changesBetween(before[key], value, `${path}.`);
      if (Object.keys(inner).length) out[key] = inner;
    } else if (JSON.stringify(before[key]) !== JSON.stringify(value)) {
      out[key] = value;
    }
  }
  return out;
};

/* Things the server could not explain well because they never reach it as numbers. Keys match API paths. */
export const formProblems = (f) => {
  const out = {};
  const money = (path, v) => { if (toPaise(v) === null) out[path] = "Enter an amount like 299 or 299.50"; };
  const whole = (path, v) => { if (String(v).trim() !== "" && !/^\d+$/.test(String(v).trim())) out[path] = "Enter a whole number"; };
  const p = f.formats.physical;
  const d = f.formats.digital;

  if (f.title.trim().length < 2) out.title = "Enter a title";
  if (!isInternalLink(f.internalLink)) out.internalLink = INTERNAL_LINK_ERROR;
  money("formats.physical.mrpPaise", p.mrp);
  money("formats.physical.pricePaise", p.price);
  money("formats.physical.shippingChargePaise", p.shippingCharge);
  money("formats.physical.cancellationFeePaise", p.cancellationFee);
  money("formats.physical.replacementFeePaise", p.replacementFee);
  if (p.returnFeeType === "flat") money("formats.physical.returnFeeValue", p.returnFee);
  if (p.returnFeeType === "percent" && !(Number(p.returnFee || 0) >= 0 && Number(p.returnFee || 0) <= 100)) out["formats.physical.returnFeeValue"] = "A whole number from 0 to 100";
  if (Number(p.cancellationFeePercent || 0) > 100) out["formats.physical.cancellationFeePercent"] = "100 at most";
  money("formats.digital.mrpPaise", d.mrp);
  money("formats.digital.pricePaise", d.price);
  whole("pageCount", f.pageCount);
  for (const k of ["ageMin", "ageMax", "readingTimeMinutes"]) whole(`audience.${k}`, f.audience[k]);
  for (const k of ["weightGrams", "stock", "lowStockAt", "maxPerOrder", "dispatchDays", "returnDays", "replacementDays", "cancellationFeePercent"]) whole(`formats.physical.${k}`, p[k]);
  if (d.returnFeeType === "flat") money("formats.digital.returnFeeValue", d.returnFee);
  if (d.returnFeeType === "percent" && !(Number(d.returnFee || 0) >= 0 && Number(d.returnFee || 0) <= 100)) out["formats.digital.returnFeeValue"] = "A whole number from 0 to 100";
  for (const k of ["accessDays", "maxDownloads", "returnDays"]) whole(`formats.digital.${k}`, d[k]);
  whole("merchandising.position", f.merchandising.position);
  const sizes = [p.lengthMm, p.widthMm, p.heightMm].map((v) => String(v).trim());
  sizes.forEach((v, i) => whole(`formats.physical.dimensions.${["lengthMm", "widthMm", "heightMm"][i]}`, v));
  if (sizes.some(Boolean) && !sizes.every(Boolean)) out["formats.physical.dimensions"] = "Fill in length, width and height, or leave all three empty";
  return out;
};

/*
  What the server needs before a book can be published (backend/services/kids/catalog/rules.js),
  so the form can show it while you type. Videos must also have finished preparing: the server checks that.
*/
export const requirements = (f) => {
  const p = f.formats.physical;
  const d = f.formats.digital;
  const has = (v) => String(v).trim() !== "";
  const paid = (v) => toPaise(v) > 0;
  const rows = [
    ["title", "Title", f.title.trim().length >= 2],
    ["description", "Description (30+ characters)", f.description.trim().length >= 30],
    ["categories", "Category", f.categories.length > 0],
    ["audience.ageMin", "Age range", has(f.audience.ageMin) && has(f.audience.ageMax)],
    ["media.cover", "Cover image", Boolean(f.media.cover)],
    ["formats", "A format to sell", p.enabled || d.enabled],
  ];
  if (p.enabled) {
    rows.push(
      ["formats.physical.mrpPaise", "Printed MRP", paid(p.mrp)],
      ["formats.physical.pricePaise", "Printed price", paid(p.price)],
      ["formats.physical.sku", "SKU", has(p.sku)],
      ["formats.physical.weightGrams", "Weight", Number(p.weightGrams) > 0],
      ["compliance.countryOfOrigin", "Country of origin", has(f.compliance.countryOfOrigin)],
      ["compliance.manufacturer", "Printer or packer", has(f.compliance.manufacturer)],
    );
  }
  if (d.enabled) {
    rows.push(["formats.digital.files", "Printable file", d.files.length > 0]);
    if (!d.isFree) rows.push(["formats.digital.pricePaise", "Printable price", paid(d.price)]);
  }
  return rows.map(([path, label, ok]) => ({ path, label, ok, section: sectionOf(path) }));
};

/* Wrong values, shown while typing (empty fields are highlighted separately). */
export const liveProblems = (f) => {
  const out = formProblems(f);
  delete out.title;
  for (const name of ["physical", "digital"]) {
    const x = f.formats[name];
    const mrp = toPaise(x.mrp);
    const price = toPaise(x.price);
    if (x.enabled && mrp > 0 && price > mrp && !(name === "digital" && x.isFree)) out[`formats.${name}.pricePaise`] = "Selling price cannot be above MRP";
  }
  const p = f.formats.physical;
  if (p.enabled && toPaise(p.price) > 0 && toPaise(p.cancellationFee) > toPaise(p.price)) out["formats.physical.cancellationFeePaise"] = "The cancellation fee can't be more than the price";
  const { ageMin, ageMax } = f.audience;
  if (ageMin !== "" && ageMax !== "" && Number(ageMin) > Number(ageMax)) out["audience.ageMax"] = "Maximum age is below minimum age";
  return out;
};

/* Which part of the form an error path belongs to (for the section tabs and "jump to"). */
export const SECTIONS = [
  { id: "basics", label: "Basics" },
  { id: "audience", label: "Audience" },
  { id: "media", label: "Photos & videos" },
  { id: "formats", label: "Price & formats" },
  { id: "legal", label: "Tax & safety" },
  { id: "store", label: "Store & search" },
];

export const sectionOf = (path) => {
  if (path.startsWith("audience")) return "audience";
  if (path.startsWith("media")) return "media";
  if (path.startsWith("formats")) return "formats";
  if (path.startsWith("compliance") || path.startsWith("safety")) return "legal";
  if (path.startsWith("merchandising") || path.startsWith("seo") || path === "internalNotes" || path === "internalLink" || path === "slug") return "store";
  return "basics";
};
