/*
  THE PUBLIC STORE (no sign-in). Two rules:
    1. Only books that are published, not in the trash and sold on their own.
    2. Every answer is built field by field below. Nothing is passed through, so new or private
       fields (paid files, stock counts, SKUs, notes, who edited what) can never leak by accident.
*/
import { z } from "zod";

import { BOOK_TYPES, FORMATS } from "../../config/kidsCatalog.js";
import KidsBook from "../../models/kids/KidsBook.js";
import KidsVideo from "../../models/kids/KidsVideo.js";
import { KidsError, handle } from "../../services/kids/errors.js";
import { homeHero } from "../../services/kids/catalog/homeHero.js";
import { publicAsset } from "../../services/kids/catalog/media.js";
import { frontCover, roledImages } from "../../services/kids/catalog/imageRoles.js";
import { cached, sendList } from "../../services/kids/catalog/storeCache.js";
import { bundleKind, publicBadge } from "../../services/kids/catalog/rules.js";
import { escapeRegex } from "../../services/kids/catalog/common.js";
import { videoView } from "../../services/kids/video/playback.js";
import { bookPrice, buyableLimit, bundleBooks, hasStock, isBundleBuyable, isBuyable, isPhysicalBuyable, liveBundle, liveBundleFilter, PRINTABLE_POLICY } from "../../services/kids/orders/products.js";
import { ratingView } from "../../services/kids/reviews.js";
import { bookFeeRule, bundleSale, returnPolicyOf } from "../../services/kids/orders/cart.js";
import KidsBundle from "../../models/kids/KidsBundle.js";
import { getStoreSettings } from "../../models/kids/KidsSettings.js";

const VISIBLE = Object.freeze({
  status: "published", deletedAt: null, "merchandising.soldIndividually": { $ne: false },
  // A book the admin is holding back until a real photo exists is not shown (off by default for every book).
  $nor: [{ "media.hideUntilPhotos": true, "media.cover.photo": { $ne: true }, "media.gallery.photo": { $ne: true } }],
});

const listSchema = z.strictObject({
  search: z.string().trim().max(80).optional(),
  category: z.string().trim().max(60).optional(),
  language: z.string().trim().max(40).optional(),
  bookType: z.enum(BOOK_TYPES).optional(),
  format: z.enum(FORMATS).optional(),
  // an age band such as 3-5: books whose range overlaps it
  ages: z.string().regex(/^(\d{1,2})-(\d{1,2})$/, "Use an age band like 3-5").optional(),
  sort: z.enum(["recommended", "newest", "price_low", "price_high"]).default("recommended"),
  page: z.coerce.number().int().min(1).max(1000).default(1),
  limit: z.coerce.number().int().min(1).max(48).default(24),
});

/* ---------- shapes ---------- */

const image = async (asset, fallbackAlt) => {
  const a = await publicAsset(asset);
  if (!a?.url) return null;
  return { url: a.url, srcset: a.srcset, width: a.width, height: a.height, placeholder: a.placeholder, alt: a.alt || fallbackAlt, role: a.role || null };
};

/*
  The pictures a book row shows, picked by role: the front cover, then up to three more (inside pages first).
  A printed book shows real photographs only: illustrations of it are left out, so a parent never sees a
  picture that is not the product.
*/
const showcase = async (book) => {
  const printedOnly = !book.formats.digital.enabled;
  const photos = roledImages(book).filter((x) => x.asset.photo === true);
  // A printed book with no real photo yet shows its illustrations, plainly marked as such, until photos are uploaded.
  const illustration = printedOnly && photos.length === 0;
  const all = printedOnly && !illustration ? photos : roledImages(book);
  const front = all.find((x) => x.role === "cover") || (printedOnly ? all[0] : null);
  const more = (printedOnly ? all.filter((x) => x !== front && x.role !== "back") : all.filter((x) => x.role === "inside")).slice(0, 3);
  const sample = book.media.showSample ? await publicAsset(book.media.preview) : null;
  const pictures = await Promise.all([front, ...more].filter(Boolean).map(async (x, i) =>
    image(x.asset, i === 0 ? `Front cover of ${book.title}` : `${x.role === "inside" ? "Inside page" : "Picture"} ${i} of ${book.title}`).then((img) => img && { ...img, role: x.role })));
  return {
    pageCount: book.pageCount || null,
    topics: (book.tableOfContents.length ? book.tableOfContents : book.audience.skills).slice(0, 6),
    highlights: book.highlights.slice(0, 3),
    sampleUrl: sample?.url || null,
    pictures: pictures.filter(Boolean),
    needsPhotos: printedOnly && pictures.filter(Boolean).length === 0,
    illustration,
  };
};

/* A shopper learns the exact number only when fewer are left than one order may have (maxPerOrder). */
const availability = (p) => {
  if (!p.trackStock) return "in_stock";
  if (p.stock <= 0) return p.allowBackorder ? "backorder" : "out_of_stock";
  return p.stock <= p.lowStockAt ? "few_left" : "in_stock";
};

const prices = (f, free = false) => ({
  pricePaise: free ? 0 : f.pricePaise,
  mrpPaise: f.mrpPaise,
  discountPercent: !free && f.mrpPaise > f.pricePaise ? Math.round(((f.mrpPaise - f.pricePaise) * 100) / f.mrpPaise) : 0,
});

const FILE_KINDS = { "application/pdf": "PDF", "application/epub+zip": "EPUB", "audio/mpeg": "MP3 audio", "audio/mp4": "M4A audio", "audio/x-m4a": "M4A audio" };

const card = async (book, settings, { rich = false } = {}) => {
  const { physical, digital } = book.formats;
  return {
    rating: ratingView(book.rating),
    canBuy: isBuyable(book, settings), // the digital copy can be ordered now
    slug: book.slug,
    title: book.title,
    shortDescription: book.shortDescription,
    authors: book.authors,
    bookType: book.bookType,
    categories: book.categories,
    languages: book.languages,
    ageMin: book.audience.ageMin ?? null,
    ageMax: book.audience.ageMax ?? null,
    badge: publicBadge(book.merchandising.badge),
    isNewArrival: book.merchandising.isNewArrival,
    cover: await image(frontCover(book) || book.media.cover, `Cover of ${book.title}`),
    ...(rich ? { showcase: await showcase(book) } : {}),
    physical: physical.enabled ? { ...prices(physical), availability: availability(physical), canBuy: isPhysicalBuyable(book, settings), maxPerOrder: buyableLimit(physical, physical.maxPerOrder) } : null,
    digital: digital.enabled ? { ...prices(digital, digital.isFree), isFree: digital.isFree, canBuy: isBuyable(book, settings) } : null,
  };
};

const detail = async (book) => {
  const { physical, digital } = book.formats;
  const settings = await getStoreSettings();
  const canBuy = isBuyable(book, settings);
  const videoIds = book.media.videos.map((v) => v.video);
  const found = videoIds.length ? await KidsVideo.find({ _id: { $in: videoIds }, status: "ready" }) : [];
  const byId = new Map(found.map((v) => [String(v._id), v]));

  const videos = await Promise.all(
    book.media.videos.filter((ref) => byId.has(String(ref.video))).map(async (ref) => {
      const v = await videoView(byId.get(String(ref.video)));
      // hlsUrl carries a short-lived pass for this one video, handed out only for a published book.
      return { id: v.id, title: ref.title || v.title || "Video", duration: v.duration, poster: v.poster, hlsUrl: v.hlsUrl };
    })
  );

  // Front cover, inside pages, lifestyle shots, back cover: by each picture's role, never by position.
  const images = (await Promise.all(roledImages(book).map(({ asset, role }, i) =>
    image(asset, role === "cover" ? `Front cover of ${book.title}` : role === "back" ? `Back cover of ${book.title}` : `${book.title}, picture ${i + 1}`)
      .then((img) => img && { ...img, role })
  ))).filter(Boolean);

  // No link at all unless the admin allows it, so a switched-off sample can't be opened from the page's data.
  const preview = book.media.showSample ? await publicAsset(book.media.preview) : null;
  const c = book.compliance;

  return {
    ...(await card(book, settings)),
    showReviews: book.merchandising.showReviews, // are written reviews listed on this page
    reviewsShown: book.merchandising.reviewsShown, // and how many
    subtitle: book.subtitle,
    description: book.description,
    highlights: book.highlights,
    tableOfContents: book.tableOfContents,
    illustrators: book.illustrators,
    translators: book.translators,
    publisher: book.publisher,
    imprint: book.imprint,
    edition: book.edition,
    publicationDate: book.publicationDate || null,
    isbn13: book.isbn13 || null,
    isbn10: book.isbn10 || null,
    pageCount: book.pageCount || null,
    audience: {
      readingLevel: book.audience.readingLevel,
      gradeLevels: book.audience.gradeLevels,
      readingTimeMinutes: book.audience.readingTimeMinutes || null,
      skills: book.audience.skills,
      themes: book.audience.themes,
    },
    safety: { warnings: book.safety.warnings, hasSmallParts: book.safety.hasSmallParts, contentNotes: book.safety.contentNotes },
    countryOfOrigin: c.countryOfOrigin,
    manufacturer: c.manufacturer,
    images,
    videos,
    videoUrl: book.media.videoUrl || "",
    previewUrl: preview?.url || null,
    physical: physical.enabled
      ? {
          ...prices(physical),
          availability: availability(physical),
          canBuy: isPhysicalBuyable(book, settings), // printed copies can be ordered now
          maxPerOrder: buyableLimit(physical, physical.maxPerOrder),
          binding: physical.binding,
          paperType: physical.paperType,
          isColorPrint: physical.isColorPrint,
          weightGrams: physical.weightGrams || null,
          dimensions: physical.dimensions
            ? { lengthMm: physical.dimensions.lengthMm, widthMm: physical.dimensions.widthMm, heightMm: physical.dimensions.heightMm }
            : null,
          dispatchDays: physical.dispatchDays,
          freeShipping: physical.freeShipping,
          shippingChargePaise: physical.shippingChargePaise,
          codAllowed: physical.codAllowed,
          returnDays: physical.returnDays,
          cancellationFeePaise: physical.cancellationFeePaise || 0,
          cancellable: settings.cancellation.buyerCanCancel && physical.cancellable !== false,
          // What the cart would apply, and what can be asked for after delivery.
          feeRule: bookFeeRule(book, settings.cancellation),
          returnPolicy: returnPolicyOf("book", book, settings),
        }
      : null,
    digital: digital.enabled
      ? {
          ...prices(digital, digital.isFree),
          isFree: digital.isFree,
          canBuy,
          // What kind of files, never which files.
          includes: [...new Set(digital.files.map((f) => FILE_KINDS[f.contentType] || "File"))],
          accessDays: digital.accessDays,
          maxDownloads: digital.maxDownloads,
          allowOnlineReading: digital.allowOnlineReading,
          fileCount: digital.files.length,
          returnPolicy: PRINTABLE_POLICY,
        }
      : null,
    seo: { metaTitle: book.seo.metaTitle, metaDescription: book.seo.metaDescription },
  };
};

/* ---------- endpoints ---------- */

const cards = async (books) => {
  const settings = await getStoreSettings();
  return Promise.all(books.map((b) => card(b, settings)));
};

const ORDER = {
  recommended: { featuredRank: 1, "merchandising.position": 1, publishedAt: -1, _id: 1 },
  newest: { publishedAt: -1, _id: 1 },
  price_low: { fromPrice: 1, _id: 1 },
  price_high: { fromPrice: -1, _id: 1 },
};

/* The shop's filters as a database query on books. */
const SEARCHED = ["title", "subtitle", "authors", "categories", "tags", "audience.themes"];
const searchPattern = (text) => new RegExp(escapeRegex(text), "i");

const bookMatch = (query) => {
  const match = { ...VISIBLE };

  if (query.category) match.categories = query.category;
  if (query.language) match.languages = query.language;
  if (query.bookType) match.bookType = query.bookType;
  if (query.format) match[`formats.${query.format}.enabled`] = true;
  if (query.ages) {
    const [low, high] = query.ages.split("-").map(Number);
    match["audience.ageMin"] = { $lte: high };
    match["audience.ageMax"] = { $gte: low };
  }
  if (query.search) {
    const pattern = searchPattern(query.search);
    match.$or = SEARCHED.map((f) => ({ [f]: pattern }));
  }
  return match;
};

/* "From" price: the cheapest way to get the book (or the price in the chosen format). */
const sortedBooks = (match, { format, sort }, stages = []) => {
  const priceIn = (name) => ({ $cond: [`$formats.${name}.enabled`, `$formats.${name}.pricePaise`, null] });
  const fromPrice = format ? priceIn(format) : { $min: [priceIn("physical"), priceIn("digital")] };
  return KidsBook.aggregate([
    { $match: match },
    { $addFields: { fromPrice, featuredRank: { $cond: ["$merchandising.isFeatured", 0, 1] } } },
    { $sort: ORDER[sort] },
    ...stages,
    { $project: { _id: 1, fromPrice: 1, publishedAt: 1 } },
  ]);
};

/* Whole book documents, in the order of `ids`. */
const booksInOrder = async (ids) => {
  const docs = await KidsBook.find({ _id: { $in: ids } });
  const byId = new Map(docs.map((d) => [String(d._id), d]));
  return ids.map((id) => byId.get(String(id))).filter(Boolean);
};

/* The four cards at the top of the home page (services/kids/catalog/homeHero.js). */
export const storeHero = handle(async (req, res) => {
  const cards = await homeHero();
  // A visitor coming back within half a minute doesn't ask at all.
  res.set("Cache-Control", "public, max-age=30, stale-while-revalidate=300");
  res.json({ success: true, cards });
});

const booksList = async (query) => {
  const match = bookMatch(query);

  const [rows, total] = await Promise.all([
    sortedBooks(match, query, [{ $skip: (query.page - 1) * query.limit }, { $limit: query.limit }]),
    KidsBook.countDocuments(match),
  ]);
  const books = await cards(await booksInOrder(rows.map((r) => r._id)));

  return { books, total, page: query.page, pages: Math.ceil(total / query.limit) };
};

export const storeBooks = handle(async (req, res) => {
  const query = listSchema.parse(req.query);
  sendList(res, await cached(`books ${JSON.stringify(query)}`, () => booksList(query)));
});

/* Only choices that would actually find something. */
const filterChoices = async () => {
  const [categories, languages, bookTypes] = await Promise.all(
    ["categories", "languages", "bookType"].map((field) => KidsBook.distinct(field, VISIBLE))
  );
  return { categories: categories.sort(), languages: languages.sort(), bookTypes: bookTypes.sort() };
};

export const storeFilters = handle(async (req, res) => sendList(res, await cached("filters", filterChoices)));

export const storeBook = handle(async (req, res) => {
  const slug = String(req.params.slug).toLowerCase();
  const book = await KidsBook.findOne({ ...VISIBLE, slug });
  // Drafts, trashed and unknown books all look the same from outside.
  if (!book) throw new KidsError(404, "NOT_FOUND", "We couldn't find that book.");

  const relatedIds = book.merchandising.relatedBooks;
  let related = relatedIds.length ? await KidsBook.find({ ...VISIBLE, _id: { $in: relatedIds } }).limit(4) : [];
  if (!related.length) {
    related = await KidsBook.find({ ...VISIBLE, _id: { $ne: book._id }, categories: { $in: book.categories } })
      .sort({ "merchandising.position": 1, publishedAt: -1 }).limit(4);
  }

  const bundles = await shelfBundles({ format: "any", settings: await getStoreSettings(), match: { books: book._id }, limit: 6 });

  res.json({ success: true, book: { ...(await detail(book)), bundles }, related: await cards(related) });
});

/* A few books to look at next: ones like `like` first, then the shop's picks. */
const recommendSchema = z.strictObject({
  like: z.string().trim().max(600).default(""), // slugs the visitor is already looking at, comma separated
  format: z.enum(FORMATS).default("digital"),
  limit: z.coerce.number().int().min(1).max(8).default(4),
});

export const recommendations = handle(async (req, res) => {
  const { like, limit, format } = recommendSchema.parse(req.query);
  const seen = like.toLowerCase().split(",").filter(Boolean).slice(0, 20);
  const settings = await getStoreSettings();
  const liked = seen.length ? await KidsBook.find({ slug: { $in: seen } }).select("categories audience") : [];
  const categories = [...new Set(liked.flatMap((b) => b.categories))];
  const pool = await KidsBook.find({ ...VISIBLE, slug: { $nin: seen }, [`formats.${format}.enabled`]: true })
    .sort({ "merchandising.isFeatured": -1, "merchandising.position": 1, publishedAt: -1 }).limit(60);

  // Same category counts most, an overlapping age next; otherwise the shop's own order stays.
  const score = (book) =>
    (book.categories.some((c) => categories.includes(c)) ? 2 : 0) +
    (liked.some((l) => l.audience.ageMin <= book.audience.ageMax && l.audience.ageMax >= book.audience.ageMin) ? 1 : 0);
  const picked = pool.filter((b) => (format === "physical" ? isPhysicalBuyable(b, settings) : isBuyable(b, settings))).sort((a, b) => score(b) - score(a)).slice(0, limit);
  res.json({ success: true, books: await Promise.all(picked.map((b) => card(b, settings))) });
});

/* ---------- bundles: a printed set (one parcel) or a printable one (one payment, every book's files) ---------- */

const bundleCard = async (bundle, books, settings) => {
  const price = bundle.formats.digital.pricePaise;
  const separate = books.reduce((t, b) => t + bookPrice(b), 0);
  const covers = await Promise.all(books.map((b) => image(frontCover(b) || b.media.cover, `Cover of ${b.title}`)));
  // The first inside page of each book, so a set shows real pages and not only covers.
  const pages = await Promise.all(books.map((b) => image(roledImages(b).find((x) => x.role === "inside")?.asset, `Inside page of ${b.title}`)));
  // The tightest of the books' limits (0 = no limit), so the page never promises more than a book gives.
  const tightest = (key) => Math.min(...books.map((b) => b.formats.digital[key] || Infinity));
  const limit = (key) => (Number.isFinite(tightest(key)) ? tightest(key) : 0);
  return {
    format: "digital",
    accessDays: limit("accessDays"),
    maxDownloads: limit("maxDownloads"),
    // Every book in the set, in order. A book sold only inside bundles has no page to link to.
    items: books.map((b, i) => ({ title: b.title, slug: b.merchandising.soldIndividually !== false ? b.slug : null, cover: covers[i], page: pages[i] })),
    slug: bundle.slug,
    title: bundle.title,
    subtitle: bundle.subtitle,
    summary: bundle.description.length > 220 ? `${bundle.description.slice(0, 217).trimEnd()}…` : bundle.description,
    covers: covers.slice(0, 4).filter(Boolean),
    badge: publicBadge(bundle.merchandising.badge),
    cover: await image(bundle.media.cover, `Cover of ${bundle.title}`),
    bookCount: books.length,
    bookTitles: books.map((b) => b.title),
    pricePaise: price,
    separatePaise: separate,
    savingsPaise: Math.max(0, separate - price),
    discountPercent: separate > price ? Math.round(((separate - price) * 100) / separate) : 0,
    canBuy: isBundleBuyable(bundle, true, settings),
  };
};

/* A printed bundle, with what the shopper should know before putting the set in the cart. */
const printedBundle = async (bundle, books, settings) => {
  const { stock, books: _, feeRule, returnPolicy, ...sale } = bundleSale(bundle, books, true, settings);
  return {
    ...(await bundleCard(bundle, books, settings)),
    format: "physical",
    pricePaise: sale.pricePaise,
    separatePaise: sale.separatePaise,
    mrpPaise: sale.mrpPaise,
    savingsPaise: Math.max(0, sale.separatePaise - sale.pricePaise),
    discountPercent: sale.separatePaise > sale.pricePaise ? Math.round(((sale.separatePaise - sale.pricePaise) * 100) / sale.separatePaise) : 0,
    canBuy: Boolean(sale.listed && settings.shop.cartEnabled && hasStock(stock)),
    soldOut: !hasStock(stock),
    maxPerOrder: buyableLimit(stock, sale.maxPerOrder),
    freeShipping: sale.freeShipping,
    cancellable: sale.cancellable && settings.cancellation.buyerCanCancel,
    dispatchDays: sale.dispatchDays,
    feeRule,
    returnPolicy,
  };
};

const bundleQuery = z.strictObject({ format: z.enum([...FORMATS, "any"]).default("digital") });
const bundleViewFor = (format) => (format === "physical" ? printedBundle : bundleCard);

/* Live bundles as shop cards, in the shop's order. One that is missing a book is left out. */
const shelfBundles = async ({ format, settings, match = {}, limit = 48 }) => {
  const found = await KidsBundle.find({ ...liveBundleFilter(new Date(), format), ...match })
    .sort({ "merchandising.isFeatured": -1, "merchandising.position": 1, publishedAt: -1 }).limit(limit);
  const views = await Promise.all(found.map(async (bundle) => {
    const kind = format === "any" ? bundleKind(bundle) : format;
    const { books, complete } = await bundleBooks(bundle, kind);
    return complete ? bundleViewFor(kind)(bundle, books, settings) : null;
  }));
  return views.filter(Boolean);
};

export const storeBundles = handle(async (req, res) => {
  const { format } = bundleQuery.parse(req.query);
  sendList(res, await cached(`bundles ${format}`, async () => ({ bundles: await shelfBundles({ format, settings: await getStoreSettings() }) })));
});

/* ---------- the books page: books and bundles on one shelf ---------- */

const shelfSchema = listSchema.extend({ format: z.enum([...FORMATS, "bundles"]).optional() });

/*
  A set matches when one of its books passes every chosen filter. A search may also name the set itself.
*/
const setMatches = ({ bundle, books }, query) => {
  const [low, high] = query.ages ? query.ages.split("-").map(Number) : [];
  const pattern = query.search && searchPattern(query.search);
  const named = pattern && [bundle.title, bundle.subtitle].some((text) => pattern.test(text || ""));
  return books.some((b) =>
    (!query.category || b.categories.includes(query.category)) &&
    (!query.language || b.languages.includes(query.language)) &&
    (!query.bookType || b.bookType === query.bookType) &&
    (!query.ages || (b.audience.ageMin <= high && b.audience.ageMax >= low)) &&
    (!pattern || named || SEARCHED.some((path) => [path.split(".").reduce((v, key) => v?.[key], b)].flat().some((text) => pattern.test(text || ""))))
  );
};

/* Live, complete sets that pass the filters, in the shop's own order. `format` empty = either kind. */
const matchingSets = async (query, format) => {
  const found = await KidsBundle.find(liveBundleFilter(new Date(), format || "any"))
    .sort({ "merchandising.isFeatured": -1, "merchandising.position": 1, publishedAt: -1, _id: 1 }).limit(200);
  const sets = await Promise.all(found.map(async (bundle) => {
    const kind = format || bundleKind(bundle);
    // With a format chosen, an old set with both kinds on is only listed under the one it is shown as.
    if (kind !== bundleKind(bundle)) return null;
    const { books, complete } = await bundleBooks(bundle, kind);
    return complete ? { bundle, books, kind, fromPrice: bundle.formats[kind].pricePaise, publishedAt: bundle.publishedAt } : null;
  }));
  return sets.filter(Boolean).filter((set) => setMatches(set, query));
};

const time = (row) => row.publishedAt?.getTime() || 0;
const BY = {
  newest: (a, b) => time(b) - time(a),
  price_low: (a, b) => a.fromPrice - b.fromPrice,
  price_high: (a, b) => b.fromPrice - a.fromPrice,
};

/*
  Books and sets in one list. Sorted by price or date, they mix strictly by that. "Recommended" keeps each
  side's own order and puts a set after the first two books, then after every three, so sets are never
  all left on the last page.
*/
const mix = (books, sets, sort) => {
  if (BY[sort]) return [...books, ...sets].sort(BY[sort]);
  const out = [];
  let next = 0;
  books.forEach((book, i) => {
    out.push(book);
    if (i % 3 === 1 && next < sets.length) out.push(sets[next++]);
  });
  return [...out, ...sets.slice(next)];
};

const shelfList = async (query) => {
  const onlySets = query.format === "bundles";
  const format = onlySets ? undefined : query.format;
  const [rows, sets, settings] = await Promise.all([
    onlySets ? [] : sortedBooks(bookMatch({ ...query, format }), { format, sort: query.sort }),
    matchingSets(query, format),
    getStoreSettings(),
  ]);

  const all = mix(rows, sets, query.sort);
  const shown = all.slice((query.page - 1) * query.limit, query.page * query.limit);
  const docs = await booksInOrder(shown.filter((x) => !x.bundle).map((x) => x._id));
  const byId = new Map(docs.map((d) => [String(d._id), d]));
  const items = await Promise.all(shown.map(async (x) => {
    if (x.bundle) return { type: "bundle", ...(await bundleViewFor(x.kind)(x.bundle, x.books, settings)) };
    const book = byId.get(String(x._id));
    return book ? { type: "book", ...(await card(book, settings, { rich: true })) } : null;
  }));

  return {
    items: items.filter(Boolean), total: all.length, bookCount: rows.length, bundleCount: sets.length,
    page: query.page, pages: Math.ceil(all.length / query.limit),
  };
};

export const storeShelf = handle(async (req, res) => {
  const query = shelfSchema.parse(req.query);
  sendList(res, await cached(`shelf ${JSON.stringify(query)}`, () => shelfList(query)));
});

export const storeBundle = handle(async (req, res) => {
  const { format } = bundleQuery.parse(req.query);
  const found = await liveBundle(String(req.params.slug).toLowerCase(), format);
  if (!found?.complete) throw new KidsError(404, "NOT_FOUND", "We couldn't find that bundle.");
  const settings = await getStoreSettings();
  const { bundle, books } = found;
  // A book sold only inside bundles is listed, but has no page or Buy button of its own.
  const lines = await Promise.all(books.map(async (b) => {
    const alone = b.merchandising.soldIndividually !== false;
    return { ...(await card(b, settings)), soldAlone: alone, canBuy: alone && isBuyable(b, settings) };
  }));
  res.json({
    success: true,
    bundle: {
      ...(await bundleViewFor(found.format)(bundle, books, settings)),
      description: bundle.description,
      highlights: bundle.highlights,
      books: lines,
    },
  });
});
