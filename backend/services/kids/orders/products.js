/* What can be sold: one book's digital copy, or a bundle of them. Prices come only from the database. */
import KidsBook from "../../../models/kids/KidsBook.js";
import KidsBundle from "../../../models/kids/KidsBundle.js";
import { booksOf } from "../catalog/common.js";
import { bundleKind } from "../catalog/rules.js";

export const MIN_PAISE = 100; // gateways refuse less than Rs 1

/* Can this book's digital copy be bought right now? (the same answer the store page shows) */
export const isBuyable = (book, settings) => {
  const d = book.formats.digital;
  return Boolean(settings.digitalSalesEnabled && d.enabled && d.files.length && (d.isFree || d.pricePaise >= MIN_PAISE));
};

export const bookPrice = (book) => (book.formats.digital.isFree ? 0 : book.formats.digital.pricePaise);

/* Money back on a printable book, as its seller set it. Free downloads have nothing to give back. */
export const printablePolicy = (book, settings) => {
  const d = book.formats.digital;
  const offered = settings.returns.enabled && !d.isFree && d.returnDays > 0;
  return {
    returnDays: offered ? d.returnDays : 0, replacementDays: 0,
    returnFeeType: offered ? d.returnFeeType || "none" : "none", returnFeeValue: offered ? d.returnFeeValue || 0 : 0,
    replacementFeePaise: 0,
  };
};

/* Printed copies. Stock is only checked here; it is taken when the order is paid. */
export const hasStock = (p, quantity = 1) => !p.trackStock || p.allowBackorder || p.stock >= quantity;

/* How many one order can have right now: the per-order limit, or what is left if that is less. */
export const buyableLimit = (p, maxPerOrder) =>
  !p.trackStock || p.allowBackorder ? maxPerOrder : Math.max(0, Math.min(maxPerOrder, p.stock || 0));

export const isPhysicalListed = (book, settings) => {
  const p = book.formats.physical;
  return Boolean(settings.physicalSalesEnabled && p.enabled && p.pricePaise >= MIN_PAISE);
};

export const isPhysicalBuyable = (book, settings) => isPhysicalListed(book, settings) && hasStock(book.formats.physical);

/* One delivery charge per order, however many copies. */
export const shippingFor = (book) => (book.formats.physical.freeShipping ? 0 : book.formats.physical.shippingChargePaise || 0);

/* The fee is per copy, and never more than was paid. */
export const cancellationFeeFor = (perCopyPaise, quantity, paidPaise) => Math.min((perCopyPaise || 0) * quantity, paidPaise);

/* A bundle shows in the shop while it is published and inside its offer dates. */
export const liveBundleFilter = (now = new Date(), format = "digital") => ({
  status: "published",
  deletedAt: null,
  // "any" = printed or printable.
  ...(format === "any" ? {} : { [`formats.${format}.enabled`]: true }),
  $and: [
    ...(format === "any" ? [{ $or: [{ "formats.physical.enabled": true }, { "formats.digital.enabled": true }] }] : []),
    { $or: [{ "offer.startsAt": null }, { "offer.startsAt": { $lte: now } }] },
    { $or: [{ "offer.endsAt": null }, { "offer.endsAt": { $gt: now } }] },
  ],
});

/* Every book must be published and have its files, or the buyer would get less than they paid for. */
export const bundleBooks = async (bundle, format = "digital") => {
  const books = await booksOf(bundle);
  const sells = (b) => (format === "physical" ? b.formats.physical.enabled : b.formats.digital.enabled && b.formats.digital.files.length);
  const complete =
    books.length >= 2 &&
    books.length === bundle.books.length &&
    books.every((b) => b.status === "published" && !b.deletedAt && sells(b));
  return { books, complete };
};

export const isBundleBuyable = (bundle, complete, settings) =>
  Boolean(settings.digitalSalesEnabled && complete && bundle.formats.digital.pricePaise >= MIN_PAISE);

export const liveBundle = async (slug, format = "digital") => {
  const bundle = await KidsBundle.findOne({ ...liveBundleFilter(new Date(), format), slug });
  if (!bundle) return null;
  const kind = format === "any" ? bundleKind(bundle) : format;
  return { bundle, format: kind, ...(await bundleBooks(bundle, kind)) };
};

export const liveBook = (slug) =>
  KidsBook.findOne({ slug, status: "published", deletedAt: null, "merchandising.soldIndividually": { $ne: false } });

/* Splits `total` over the books in proportion to their own prices; the parts always add up exactly. */
export const shares = (total, weights) => {
  const sum = weights.reduce((a, b) => a + b, 0);
  let left = total;
  return weights.map((w, i) => {
    const part = i === weights.length - 1 ? left : sum ? Math.floor((total * w) / sum) : Math.floor(total / weights.length);
    left -= part;
    return part;
  });
};
