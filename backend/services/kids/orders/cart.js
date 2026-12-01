/*
  THE CART: several printed books and products in one order, one parcel, one delivery charge.
  The browser says only WHAT and HOW MANY. Every price, the delivery charge, the coupon and the
  cancellation rules are worked out here from the database.
*/
import KidsBook from "../../../models/kids/KidsBook.js";
import KidsBundle from "../../../models/kids/KidsBundle.js";
import KidsCoupon from "../../../models/kids/KidsCoupon.js";
import KidsProduct from "../../../models/kids/KidsProduct.js";
import { getStoreSettings } from "../../../models/kids/KidsSettings.js";
import { KidsError } from "../errors.js";
import { applyCoupon, discountFor, findCoupon } from "./coupons.js";
import { MIN_PAISE, bookPrice, buyableLimit, bundleBooks, isBuyable, liveBundleFilter, PRINTABLE_POLICY, shares } from "./products.js";

const rupees = (paise) => `Rs ${(paise / 100).toLocaleString("en-IN")}`;

/* ---------- delivery ---------- */

export const deliveryFor = (subtotalPaise, allShipFree, delivery) => {
  const free = delivery.freeAbovePaise > 0 && subtotalPaise >= delivery.freeAbovePaise;
  return allShipFree || free || !subtotalPaise ? 0 : delivery.chargePaise;
};

/* ---------- cancellation rules ---------- */

export const plainRules = (settings) => {
  const c = settings.cancellation;
  const d = settings.delivery;
  return {
    buyerCanCancel: c.buyerCanCancel, allowPartial: c.allowPartial, allowAfterShipping: c.allowAfterShipping,
    feeType: c.feeType, feeValue: c.feeValue, shippedFeePaise: c.shippedFeePaise,
    refundDeliveryOnFullCancel: c.refundDeliveryOnFullCancel, recoverDeliveryBelowFree: c.recoverDeliveryBelowFree,
    reclaimCouponBelowMinimum: c.reclaimCouponBelowMinimum,
    allowAfterPacking: c.allowAfterPacking, freeCancelHours: c.freeCancelHours, maxCancellations: c.maxCancellations,
    feeCapPaise: c.feeCapPaise, requireReason: c.requireReason, restoreCouponOnFullCancel: c.restoreCouponOnFullCancel,
    deliveryChargePaise: d.chargePaise, freeAbovePaise: d.freeAbovePaise,
  };
};

const storeRule = ({ feeType, feeValue }) => ({ type: feeType, value: feeType === "none" ? 0 : feeValue });

/* A product may set its own fee. A printed book keeps its per-copy fee; without one the store rule applies. */
export const productFeeRule = (product, cancellation) => {
  const own = product.cancellation;
  if (own.feeType === "default") return storeRule(cancellation);
  return { type: own.feeType, value: own.feeType === "none" ? 0 : own.feeValue };
};
export const bookFeeRule = (book, cancellation) => {
  const p = book.formats.physical;
  if (p.cancellationFeeType === "none") return { type: "none", value: 0 };
  if (p.cancellationFeeType === "percent") return { type: "percent", value: p.cancellationFeePercent || 0 };
  const own = p.cancellationFeePaise || 0;
  if (p.cancellationFeeType === "flat") return { type: "flat", value: own };
  return own > 0 ? { type: "flat", value: own } : storeRule(cancellation);
};

/* ---------- refunds and replacements ---------- */

const policyFrom = (source) => ({
  returnDays: source?.returnDays || 0, replacementDays: source?.replacementDays || 0,
  returnFeeType: source?.returnFeeType || "none", returnFeeValue: source?.returnFeeValue || 0,
  replacementFeePaise: source?.replacementFeePaise || 0,
});
/* What a product or a printed book offers right now. With returns switched off for the store, nothing. */
export const returnPolicyOf = (kind, doc, settings) =>
  settings.returns.enabled ? policyFrom(kind === "product" ? doc.returns : doc.formats.physical) : policyFrom(null);

/* The store's return rules, copied onto each order. */
export const returnRulesFor = (settings, coupon) => {
  const r = settings.returns;
  return {
    enabled: r.enabled, faultReportDays: r.faultReportDays, waiveFeeForFault: r.waiveFeeForFault,
    reclaimCouponBelowMinimum: r.reclaimCouponBelowMinimum, refundDeliveryOnFaultReturn: r.refundDeliveryOnFaultReturn,
    ...(coupon ? { coupon: couponRule(coupon) } : {}),
  };
};
export const couponRule = (c) => ({ code: c.code, minOrderPaise: c.minOrderPaise, onPartialCancel: c.onPartialCancel || "store" });

/* ---------- printed bundles ---------- */

/*
  A set has no figures of its own beyond price: the rest follows from its books. Stock = the scarcest book.
  It can be cancelled or returned only if every book in it can, within the shortest of their windows.
  Fees are the books' own, worked on each book's share of the bundle price, added up.
*/
export const bundleSale = (bundle, books, complete, settings) => {
  const p = bundle.formats.physical;
  const printed = books.map((b) => b.formats.physical);
  const separate = printed.reduce((t, f) => t + f.pricePaise, 0);
  const parts = shares(p.pricePaise, printed.map((f) => f.pricePaise));
  const feeOn = (rule, share) => (rule.type === "flat" ? Math.min(rule.value, share) : rule.type === "percent" ? Math.floor((share * rule.value) / 100) : 0);
  const asRule = (total) => ({ type: total ? "flat" : "none", value: total });

  const policies = books.map((b) => returnPolicyOf("book", b, settings));
  const least = (key) => (policies.length ? Math.min(...policies.map((x) => x[key])) : 0);
  const returnFee = policies.reduce((t, x, i) => t + feeOn({ type: x.returnFeeType, value: x.returnFeeValue }, parts[i]), 0);

  const counted = printed.filter((f) => f.trackStock !== false && !f.allowBackorder);
  return {
    listed: Boolean(settings.physicalSalesEnabled && complete && p.enabled && p.pricePaise >= MIN_PAISE),
    stock: { trackStock: counted.length > 0, stock: counted.length ? Math.min(...counted.map((f) => f.stock)) : 0, allowBackorder: false },
    pricePaise: p.pricePaise,
    mrpPaise: printed.reduce((t, f) => t + Math.max(f.mrpPaise || 0, f.pricePaise), 0),
    separatePaise: separate,
    sku: p.sku,
    maxPerOrder: p.maxPerOrder,
    freeShipping: p.freeShipping,
    cancellable: printed.every((f) => f.cancellable !== false),
    dispatchDays: Math.max(0, ...printed.map((f) => f.dispatchDays || 0)),
    feeRule: asRule(books.reduce((t, b, i) => t + feeOn(bookFeeRule(b, settings.cancellation), parts[i]), 0)),
    returnPolicy: {
      returnDays: least("returnDays"), replacementDays: least("replacementDays"),
      returnFeeType: returnFee ? "flat" : "none", returnFeeValue: returnFee,
      replacementFeePaise: policies.reduce((t, x) => t + x.replacementFeePaise, 0),
    },
    books,
  };
};

/* ---------- one line ---------- */

const KINDS = {
  book: {
    Model: KidsBook,
    // Books sold only inside bundles can't be put in the cart.
    filter: (slug) => ({ slug, status: "published", deletedAt: null, "merchandising.soldIndividually": { $ne: false } }),
    sale: (book, settings) => {
      const p = book.formats.physical;
      return {
        listed: Boolean(settings.physicalSalesEnabled && p.enabled && p.pricePaise >= MIN_PAISE),
        stock: p, pricePaise: p.pricePaise, mrpPaise: p.mrpPaise, sku: p.sku, maxPerOrder: p.maxPerOrder,
        freeShipping: p.freeShipping, cancellable: p.cancellable !== false, dispatchDays: p.dispatchDays,
        feeRule: bookFeeRule(book, settings.cancellation), returnPolicy: returnPolicyOf("book", book, settings),
      };
    },
    path: (slug) => `/books/${slug}`,
  },
  printable: {
    Model: KidsBook,
    filter: (slug) => ({ slug, status: "published", deletedAt: null, "merchandising.soldIndividually": { $ne: false } }),
    sale: (book, settings) => ({
      listed: isBuyable(book, settings),
      // One copy is all a family needs: there is no stock to count.
      stock: { trackStock: false }, pricePaise: bookPrice(book), mrpPaise: book.formats.digital.mrpPaise, sku: undefined, maxPerOrder: 1,
      freeShipping: true, cancellable: false, dispatchDays: 0,
      feeRule: { type: "none", value: 0 }, returnPolicy: PRINTABLE_POLICY,
    }),
    path: (slug) => `/books/${slug}?format=printable`,
  },
  product: {
    Model: KidsProduct,
    filter: (slug) => ({ slug, status: "published", deletedAt: null }),
    sale: (product, settings) => ({
      listed: Boolean(settings.physicalSalesEnabled && product.pricePaise >= MIN_PAISE),
      stock: product, pricePaise: product.pricePaise, mrpPaise: product.mrpPaise, sku: product.sku, maxPerOrder: product.maxPerOrder,
      freeShipping: product.freeShipping, cancellable: product.cancellation.allowed, dispatchDays: product.dispatchDays,
      feeRule: productFeeRule(product, settings.cancellation), returnPolicy: returnPolicyOf("product", product, settings),
    }),
    path: (slug) => `/shop/${slug}`,
  },
  bundle: {
    Model: KidsBundle,
    filter: (slug) => ({ ...liveBundleFilter(new Date(), "physical"), slug }),
    sale: async (bundle, settings) => {
      const { books, complete } = await bundleBooks(bundle, "physical");
      return bundleSale(bundle, books, complete, settings);
    },
    path: (slug) => `/bundles/${slug}`,
  },
};

const readLine = async ({ kind, slug, quantity }, settings) => {
  const type = KINDS[kind];
  const doc = await type.Model.findOne(type.filter(slug));
  const sale = doc && (await type.sale(doc, settings));
  const gone = (message) => ({ kind, slug, quantity, doc: null, maxQuantity: 0, problem: { code: "NOT_FOR_SALE", message, maxQuantity: 0 } });
  if (!doc) return gone("This item is no longer in the shop.");
  if (!sale.listed) return { ...gone("This item can't be ordered right now."), doc, title: doc.title };

  return { kind, slug, quantity, doc, title: doc.title, path: type.path(slug), problem: null, ...sale, stock: undefined, maxQuantity: buyableLimit(sale.stock, sale.maxPerOrder) };
};

/* What is wrong with asking for this many, when only `line.maxQuantity` can be had. */
const quantityProblem = (line, sharedTitle) => {
  const { quantity, maxQuantity, maxPerOrder } = line;
  if (!maxQuantity) {
    return { code: "OUT_OF_STOCK", message: sharedTitle ? `The copies of "${sharedTitle}" left are already in your cart.` : "Sold out.", maxQuantity: 0 };
  }
  if (quantity <= maxQuantity) return null;
  if (maxQuantity === maxPerOrder) return { code: "QUANTITY_LIMIT", message: `You can order up to ${maxPerOrder} of this.`, maxQuantity };
  return { code: "OUT_OF_STOCK", message: `Only ${maxQuantity} available right now.`, maxQuantity };
};

/*
  Sets each line's `maxQuantity` and problem. A book bought on its own and again inside a set shares one
  stock: books bought alone are served first, then sets, in cart order.
*/
const limitLines = (lines) => {
  const taken = new Map(); // copies of each book already given to earlier lines
  const booksIn = (l) => (l.kind === "bundle" ? l.books : l.kind === "book" ? [l.doc] : []);
  const counted = (l) => booksIn(l).filter((b) => b.formats.physical.trackStock && !b.formats.physical.allowBackorder);
  const open = lines.filter((l) => !l.problem);
  const given = new Map(); // what each line gets of what it asked for
  for (const line of [...open.filter((l) => l.kind !== "bundle"), ...open.filter((l) => l.kind === "bundle")]) {
    let shared = null;
    for (const book of counted(line)) {
      const left = Math.max(0, book.formats.physical.stock - (taken.get(String(book._id)) || 0));
      if (left < line.maxQuantity) {
        line.maxQuantity = left;
        shared = taken.has(String(book._id)) ? book.title : null;
      }
    }
    line.problem = quantityProblem(line, shared);
    given.set(line, Math.min(line.quantity, line.maxQuantity));
    for (const book of counted(line)) taken.set(String(book._id), (taken.get(String(book._id)) || 0) + given.get(line));
  }
  // Adding more of one line must not take copies another line is holding.
  for (const line of open) {
    for (const book of counted(line)) {
      const others = taken.get(String(book._id)) - given.get(line);
      line.maxQuantity = Math.min(line.maxQuantity, Math.max(0, book.formats.physical.stock - others));
    }
  }
};

/* The same thing listed twice counts once, with the quantities added. */
const merge = (items) => {
  const seen = new Map();
  for (const item of items) {
    const key = `${item.kind}:${item.slug}`;
    seen.set(key, { ...item, quantity: (seen.get(key)?.quantity || 0) + item.quantity });
  }
  return [...seen.values()];
};

/* ---------- coupons shown in the cart ---------- */

export const couponText = (c) =>
  c.description
  || `${c.type === "percent" ? `${c.value}% off` : `${rupees(c.value)} off`}${c.minOrderPaise ? ` on orders above ${rupees(c.minOrderPaise)}` : ""}${c.type === "percent" && c.maxDiscountPaise ? `, up to ${rupees(c.maxDiscountPaise)}` : ""}`;

const advertisedCoupons = () => {
  const now = new Date();
  return KidsCoupon.find({
    active: true, showInCart: true,
    $and: [
      { $or: [{ startsAt: null }, { startsAt: { $lte: now } }] },
      { $or: [{ endsAt: null }, { endsAt: { $gt: now } }] },
    ],
  }).sort({ minOrderPaise: 1, code: 1 }).limit(20);
};

const offersFrom = (coupons, subtotalPaise) =>
  coupons
    .filter((c) => !c.usageLimit || c.usedCount < c.usageLimit)
    .map((c) => {
      const eligible = subtotalPaise > 0 && subtotalPaise >= c.minOrderPaise;
      return {
        code: c.code, text: couponText(c), minOrderPaise: c.minOrderPaise, endsAt: c.endsAt,
        eligible, shortPaise: Math.max(0, c.minOrderPaise - subtotalPaise),
        savesPaise: eligible ? discountFor(c, subtotalPaise) : 0,
        // What it is worth on the smallest cart that can use it, to show before it is unlocked.
        unlockSavesPaise: discountFor(c, Math.max(subtotalPaise, c.minOrderPaise)),
      };
    });

export const offersFor = async (subtotalPaise) => offersFrom(await advertisedCoupons(), subtotalPaise);

/* ---------- the whole cart ---------- */

/*
  Never throws for a problem with one item or the coupon: the cart page shows those next to the thing
  that is wrong. `ready` says whether it can be ordered as it is.
*/
export const priceCart = async ({ items, couponCode, email, settings }) => {
  const config = settings || (await getStoreSettings());
  // Asked together: the buyer is waiting, and none of these needs another's answer.
  const [lines, advertised, found] = await Promise.all([
    Promise.all(merge(items).map((i) => readLine(i, config))),
    advertisedCoupons(),
    couponCode ? findCoupon({ code: couponCode, email }) : null,
  ]);
  limitLines(lines);
  const good = lines.filter((l) => !l.problem);
  const subtotalPaise = good.reduce((t, l) => t + l.pricePaise * l.quantity, 0);
  const mrpPaise = good.reduce((t, l) => t + Math.max(l.mrpPaise || 0, l.pricePaise) * l.quantity, 0);

  let coupon = null;
  let discountPaise = 0;
  let couponError = null;
  if (couponCode && subtotalPaise) {
    try {
      ({ coupon, discountPaise } = await applyCoupon({ code: couponCode, subtotalPaise, email, found }));
    } catch (error) {
      if (!(error instanceof KidsError)) throw error;
      couponError = error.message;
    }
  }

  // Only things that go in the parcel count towards delivery.
  const shipped = good.filter((l) => l.kind !== "printable");
  const shippedPaise = shipped.reduce((t, l) => t + l.pricePaise * l.quantity, 0);
  const allShipFree = shipped.length > 0 && shipped.every((l) => l.freeShipping);
  // Free delivery is judged on the items, before the coupon, so using a coupon never adds a delivery charge.
  const shippingPaise = deliveryFor(shippedPaise, allShipFree, config.delivery);
  const printableOnly = lines.length > 0 && lines.every((l) => l.kind === "printable");
  const parts = shares(discountPaise, good.map((l) => l.pricePaise * l.quantity));
  good.forEach((l, i) => { l.discountPaise = parts[i]; });

  const belowMinimum = config.shop.minOrderPaise > subtotalPaise;
  const blocked = !config.shop.cartEnabled ? "The cart is switched off right now."
    : !lines.length ? "Your cart is empty."
      : lines.some((l) => l.problem) ? "Fix the items marked above to continue."
        : belowMinimum ? `Orders start at ${rupees(config.shop.minOrderPaise)}.` : null;

  const threshold = config.delivery.freeAbovePaise;
  return {
    settings: config,
    lines,
    coupon,
    couponError,
    subtotalPaise,
    mrpSavingPaise: mrpPaise - subtotalPaise,
    discountPaise,
    shippingPaise,
    shippedPaise,
    printableOnly,
    totalPaise: subtotalPaise - discountPaise + shippingPaise,
    freeDelivery: {
      abovePaise: threshold,
      chargePaise: shipped.length ? config.delivery.chargePaise : 0,
      shortPaise: shippingPaise && threshold ? Math.max(0, threshold - shippedPaise) : 0,
      unlocked: !shippingPaise && shippedPaise > 0,
    },
    offers: offersFrom(advertised, subtotalPaise),
    ready: !blocked,
    blocked,
  };
};

/* The files a buyer of this book gets, with its limits. */
export const downloadOf = (book) => {
  const d = book.formats.digital;
  return {
    files: d.files.map((x) => ({ fileId: String(x._id), key: x.key, fileName: x.fileName, title: x.title, contentType: x.contentType, size: x.size })),
    accessDays: d.accessDays,
    maxDownloads: d.maxDownloads,
  };
};

const printableItem = (l, index) => ({
  lineId: `L${index + 1}`, book: l.doc._id, format: "digital", title: l.title, slug: l.slug, quantity: 1, cancelledQuantity: 0,
  pricePaise: l.pricePaise, mrpPaise: l.mrpPaise, discountPaise: l.discountPaise || 0, freeShipping: true, cancellable: false,
  feeRule: l.feeRule, returnPolicy: l.returnPolicy, returnedQuantity: 0, cancellationFeePaise: 0, ...downloadOf(l.doc),
});

/* What is copied onto the order for each line. */
export const cartItems = (lines) =>
  lines.map((l, index) => (l.kind === "printable" ? printableItem(l, index) : {
    lineId: `L${index + 1}`,
    ...(l.kind === "product" ? { product: l.doc._id }
      : l.kind === "bundle" ? { bundle: l.doc._id, parts: l.books.map((b) => ({ book: b._id, title: b.title, stockTaken: 0 })) }
        : { book: l.doc._id }),
    format: "physical",
    title: l.title,
    slug: l.slug,
    quantity: l.quantity,
    cancelledQuantity: 0,
    sku: l.sku,
    pricePaise: l.pricePaise,
    mrpPaise: l.mrpPaise,
    discountPaise: l.discountPaise || 0,
    freeShipping: Boolean(l.freeShipping),
    cancellable: l.cancellable,
    feeRule: l.feeRule,
    returnPolicy: l.returnPolicy,
    returnedQuantity: 0,
    cancellationFeePaise: l.feeRule.type === "flat" ? l.feeRule.value : 0,
    files: [],
  }));
