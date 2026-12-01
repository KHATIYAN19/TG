/*
  What makes a book or bundle valid. Pure functions: documents in, lists of problems out.
    consistency  must ALWAYS hold, drafts included
    publish      must hold to be live in the store (and for as long as it stays live)
*/
import { LIMITS } from "../../../config/kidsCatalog.js";

const problem = (path, message) => ({ path, message });

export const bookConsistency = (book) => {
  const out = [];
  const { ageMin, ageMax } = book.audience;
  if (ageMin != null && ageMax != null && ageMin > ageMax) out.push(problem("audience.ageMax", "Maximum age is below minimum age"));

  for (const name of ["physical", "digital"]) {
    const f = book.formats[name];
    if (f.mrpPaise > 0 && f.pricePaise > f.mrpPaise) out.push(problem(`formats.${name}.pricePaise`, "Selling price cannot be above MRP"));
  }
  const p = book.formats.physical;
  if (p.returnFeeType === "percent" && p.returnFeeValue > 100) out.push(problem("formats.physical.returnFeeValue", "A percentage can't be more than 100"));
  if (p.returnFeeType === "flat" && p.pricePaise > 0 && p.returnFeeValue > p.pricePaise) out.push(problem("formats.physical.returnFeeValue", "The return fee can't be more than the price"));
  const d = book.formats.digital;
  if (d.returnFeeType === "percent" && d.returnFeeValue > 100) out.push(problem("formats.digital.returnFeeValue", "A percentage can't be more than 100"));
  if (d.returnFeeType === "flat" && d.pricePaise > 0 && d.returnFeeValue > d.pricePaise) out.push(problem("formats.digital.returnFeeValue", "The refund fee can't be more than the price"));
  if (book.formats.digital.isFree && book.formats.digital.pricePaise > 0) {
    out.push(problem("formats.digital.pricePaise", "A free download must have price 0"));
  }
  return out;
};

export const bookPublishProblems = (book) => {
  const out = [];
  const need = (ok, path, message) => { if (!ok) out.push(problem(path, message)); };
  const { physical, digital } = book.formats;

  need(book.description.length >= 30, "description", "Write a description of at least 30 characters");
  need(book.categories.length > 0, "categories", "Add at least one category");
  need(book.audience.ageMin != null && book.audience.ageMax != null, "audience.ageMin", "Set the age range");
  need(book.media.cover?.key, "media.cover", "Upload a cover image");
  need(physical.enabled || digital.enabled, "formats", "Switch on the physical copy, the digital copy, or both");

  if (physical.enabled) {
    need(physical.pricePaise > 0, "formats.physical.pricePaise", "Set the physical copy price");
    need(physical.mrpPaise > 0, "formats.physical.mrpPaise", "Set the MRP printed on the physical copy");
    need(physical.sku, "formats.physical.sku", "Add a SKU for stock keeping");
    need(physical.weightGrams > 0, "formats.physical.weightGrams", "Add the weight (needed for shipping)");
    need((physical.cancellationFeePaise || 0) <= physical.pricePaise, "formats.physical.cancellationFeePaise", "The cancellation fee can't be more than the price");
    need(book.compliance.countryOfOrigin, "compliance.countryOfOrigin", "Add the country of origin");
    need(book.compliance.manufacturer, "compliance.manufacturer", "Add the printer or packer details");
    need(physical.freeShipping === false || physical.shippingChargePaise === 0, "formats.physical.shippingChargePaise", "Free shipping cannot have a shipping charge");
  }
  if (digital.enabled) {
    need(digital.files.length > 0, "formats.digital.files", "Upload at least one digital file");
    need(digital.isFree || digital.pricePaise > 0, "formats.digital.pricePaise", "Set the digital price, or mark it free");
  }
  return out;
};

/* ---------- bundles ---------- */

/* Compares the bundle price with buying the same books one by one, separately for each format. */
export const bundlePricing = (bundle, books) => {
  const priceOf = (name) => {
    const own = bundle.formats[name];
    const parts = books.map((b) => b.formats[name]);
    const available = books.length > 0 && parts.every((p) => p.enabled);
    const sum = (field) => (available ? parts.reduce((total, p) => total + p[field], 0) : 0);

    const separatePaise = sum("pricePaise");
    const mrpPaise = available ? parts.reduce((t, p) => t + Math.max(p.mrpPaise, p.pricePaise), 0) : 0;
    const savingsPaise = own.enabled && available ? Math.max(0, separatePaise - own.pricePaise) : 0;
    return {
      enabled: own.enabled,
      available, // every book in the bundle sells in this format
      pricePaise: own.pricePaise,
      mrpPaise,
      separatePaise,
      savingsPaise,
      savingsPercent: separatePaise ? Math.round((savingsPaise * 100) / separatePaise) : 0,
    };
  };

  const limited = books
    .map((b) => b.formats.physical)
    .filter((p) => p.trackStock && !p.allowBackorder)
    .map((p) => p.stock);

  const physical = priceOf("physical");
  return {
    physical: {
      ...physical,
      stock: physical.available && limited.length ? Math.min(...limited) : null, // null = no limit
      weightGrams: books.reduce((t, b) => t + (b.formats.physical.weightGrams || 0), 0),
    },
    digital: priceOf("digital"),
  };
};

/* A bundle is one kind: a printed set or a printable one. (An old one with both on counts as printed.) */
export const bundleKind = (bundle) => (!bundle.formats.physical.enabled && bundle.formats.digital.enabled ? "digital" : "physical");

const SET_NAME = { physical: "printed", digital: "printable" };

export const bundlePublishProblems = (bundle, books) => {
  const out = [];
  const need = (ok, path, message) => { if (!ok) out.push(problem(path, message)); };
  const { physical, digital } = bundle.formats;
  const pricing = bundlePricing(bundle, books);

  need(bundle.description.length >= 30, "description", "Write a description of at least 30 characters");
  need(bundle.media.cover?.key, "media.cover", "Upload a cover image");
  need(books.length >= LIMITS.minBundleBooks, "books", `Add at least ${LIMITS.minBundleBooks} books`);
  need(books.length === bundle.books.length, "books", "A book in this bundle no longer exists");
  for (const b of books) need(b.status === "published" && !b.deletedAt, "books", `"${b.title}" is not published`);
  need(physical.enabled || digital.enabled, "formats", "Choose a printed set or a printable set");
  need(!(physical.enabled && digital.enabled), "formats", "A bundle is either a printed set or a printable one. Choose one.");

  for (const name of ["physical", "digital"]) {
    const f = bundle.formats[name];
    if (!f.enabled) continue;
    need(pricing[name].available, `formats.${name}.enabled`, `Not every book here is sold as a ${SET_NAME[name]} copy`);
    need(f.pricePaise >= 100, `formats.${name}.pricePaise`, `Set the ${SET_NAME[name]} bundle price (at least ₹1)`);
    if (pricing[name].available) {
      need(f.pricePaise <= pricing[name].separatePaise, `formats.${name}.pricePaise`, "The bundle costs more than buying the books one by one");
    }
  }
  if (physical.enabled) {
    need(physical.sku, "formats.physical.sku", "Add a SKU for the bundle");
    need(physical.freeShipping === false || physical.shippingChargePaise === 0, "formats.physical.shippingChargePaise", "Free shipping cannot have a shipping charge");
  }

  const { startsAt, endsAt } = bundle.offer || {};
  need(!startsAt || !endsAt || startsAt < endsAt, "offer.endsAt", "The offer must end after it starts");
  return out;
};

/* ---------- products (cards, games, toys, kits) ---------- */

export const productConsistency = (product) => {
  const out = [];
  const { ageMin, ageMax, playersMin, playersMax } = product.audience;
  if (ageMin != null && ageMax != null && ageMin > ageMax) out.push(problem("audience.ageMax", "Maximum age is below minimum age"));
  if (playersMin != null && playersMax != null && playersMin > playersMax) out.push(problem("audience.playersMax", "Most players is below fewest players"));
  if (product.mrpPaise > 0 && product.pricePaise > product.mrpPaise) out.push(problem("pricePaise", "Selling price cannot be above MRP"));

  const { feeType, feeValue } = product.cancellation;
  if (feeType === "percent" && feeValue > 100) out.push(problem("cancellation.feeValue", "A percentage can't be more than 100"));
  if (feeType === "flat" && product.pricePaise > 0 && feeValue > product.pricePaise) out.push(problem("cancellation.feeValue", "The cancellation fee can't be more than the price"));
  const r = product.returns;
  if (r.returnFeeType === "percent" && r.returnFeeValue > 100) out.push(problem("returns.returnFeeValue", "A percentage can't be more than 100"));
  if (r.returnFeeType === "flat" && product.pricePaise > 0 && r.returnFeeValue > product.pricePaise) out.push(problem("returns.returnFeeValue", "The return fee can't be more than the price"));
  return out;
};

export const productPublishProblems = (product) => {
  const out = [];
  const need = (ok, path, message) => { if (!ok) out.push(problem(path, message)); };
  need(product.description.length >= 30, "description", "Write a description of at least 30 characters");
  need(product.categories.length > 0, "categories", "Add at least one category");
  need(product.audience.ageMin != null && product.audience.ageMax != null, "audience.ageMin", "Set the age range");
  need(product.media.cover?.key, "media.cover", "Upload a main picture");
  need(product.pricePaise > 0, "pricePaise", "Set the selling price");
  need(product.mrpPaise > 0, "mrpPaise", "Set the MRP printed on the pack");
  need(product.sku, "sku", "Add a SKU for stock keeping");
  need(product.weightGrams > 0, "weightGrams", "Add the weight (needed for shipping)");
  need(product.compliance.countryOfOrigin, "compliance.countryOfOrigin", "Add the country of origin");
  need(product.compliance.manufacturer, "compliance.manufacturer", "Add the maker, packer or importer details");
  return out;
};

/* The store shows no "New" tags, so a badge that only says so is left off. Any other badge is shown as typed. */
export const publicBadge = (badge) => (/^\W*new(\s+(arrival|launch)s?)?\W*$/i.test(badge || "") ? "" : badge || "");
