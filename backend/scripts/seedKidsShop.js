/*
  Adds clearly marked SAMPLE physical products (flash cards, games, puzzles, toys, kits) with made-up
  details and generated pictures, one short video, and two sample cart coupons, so the shop, cart and
  admin pages can be tried out. Safe to run twice: what already exists is left alone.

    npm run kids:shop-sample                 add them
    npm run kids:shop-sample -- --remove     delete them again, with their files

  A sample product that has been ordered is archived instead of deleted, so the order keeps its record.
  Store settings (delivery charge, cancellation rules) are not touched.
  Writes to the database in MONGO_URI and the bucket in S3_BUCKET_NAME (backend/.env).
*/
import "dotenv/config";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import mongoose from "mongoose";
import sharp from "sharp";

import { KIDS_ROLES } from "../config/kids.js";
import { createProductSchema } from "../controllers/kids/catalog/productSchemas.js";
import { createBookSchema, createBundleSchema } from "../controllers/kids/catalog/schemas.js";
import KidsBook from "../models/kids/KidsBook.js";
import KidsBundle from "../models/kids/KidsBundle.js";
import KidsCatalogLog from "../models/kids/KidsCatalogLog.js";
import KidsCoupon from "../models/kids/KidsCoupon.js";
import KidsProduct from "../models/kids/KidsProduct.js";
import KidsUser from "../models/kids/KidsUser.js";
import KidsVideo from "../models/kids/KidsVideo.js";
import { applyPatch } from "../services/kids/catalog/common.js";
import { assetsOf, deleteUnusedFiles, resolveBodyAssets, videoProblems } from "../services/kids/catalog/media.js";
import { bookConsistency, bookPublishProblems, bundlePublishProblems, productConsistency, productPublishProblems } from "../services/kids/catalog/rules.js";
import { booksOf } from "../services/kids/catalog/common.js";
import { runFfmpeg } from "../services/kids/video/ffmpeg.js";
import { processQueuedVideos, removeKeys } from "../services/kids/video/processor.js";
import { isStorageConfigured, keyPrefix, uploadBuffer } from "../services/kids/storage/index.js";
import connectDB from "../utils/dbConnection.js";

const VIDEO_NAME = "sample-shop-flash-cards.mp4";
const NOTE = "This is a SAMPLE product added for testing the store. It is not a real product.";

const folder = (purpose) => [keyPrefix(), "kids", "catalog", purpose].filter(Boolean).join("/");
const put = async (purpose, name, buffer, contentType) => {
  const key = `${folder(purpose)}/${crypto.randomUUID()}-${name}`;
  await uploadBuffer(key, buffer, contentType);
  return key;
};

/* ---------- pictures ---------- */
const ART = {
  cards: (a) => [[-14, 300], [0, 450], [14, 600]].map(([turn, x], i) => `<g transform="rotate(${turn} ${x} 520)"><rect x="${x - 150}" y="300" width="300" height="440" rx="36" fill="#ffffff" stroke="#231f4e" stroke-width="12"/><text x="${x}" y="580" font-size="190" font-weight="bold" fill="${a}">${"ABC"[i]}</text></g>`).join(""),
  board: (a) => `<rect x="270" y="270" width="660" height="500" rx="30" fill="#ffffff" stroke="#231f4e" stroke-width="14"/>${Array.from({ length: 20 }, (_, i) => `<rect x="${310 + (i % 5) * 120}" y="${310 + Math.floor(i / 5) * 108}" width="100" height="90" rx="14" fill="${(i + Math.floor(i / 5)) % 2 ? a : "#e4dbff"}"/>`).join("")}<circle cx="480" cy="460" r="38" fill="#ff7a66" stroke="#231f4e" stroke-width="8"/><circle cx="720" cy="570" r="38" fill="#58bdf0" stroke="#231f4e" stroke-width="8"/>`,
  puzzle: (a) => [[330, 300, a], [610, 300, "#ff7a66"], [330, 540, "#35c9a5"], [610, 540, "#a78bfa"]].map(([x, y, f]) => `<rect x="${x}" y="${y}" width="260" height="220" rx="24" fill="${f}" stroke="#231f4e" stroke-width="12"/><circle cx="${x + 130}" cy="${y + 110}" r="46" fill="#ffffff"/>`).join(""),
  blocks: (a) => `<rect x="300" y="560" width="240" height="200" rx="24" fill="${a}" stroke="#231f4e" stroke-width="12"/><circle cx="740" cy="660" r="115" fill="#ff7a66" stroke="#231f4e" stroke-width="12"/><polygon points="600,260 760,540 440,540" fill="#ffc83d" stroke="#231f4e" stroke-width="12"/>`,
  kit: (a) => `<rect x="300" y="420" width="600" height="340" rx="40" fill="${a}" stroke="#231f4e" stroke-width="14"/><path d="M470 420v-60a60 60 0 0 1 60-60h140a60 60 0 0 1 60 60v60" fill="none" stroke="#231f4e" stroke-width="26"/><rect x="300" y="540" width="600" height="40" fill="#231f4e"/>${["#ff7a66", "#ffc83d", "#58bdf0", "#35c9a5"].map((f, i) => `<circle cx="${400 + i * 135}" cy="668" r="46" fill="${f}" stroke="#231f4e" stroke-width="10"/>`).join("")}`,
  stickers: (a) => Array.from({ length: 9 }, (_, i) => `<circle cx="${390 + (i % 3) * 210}" cy="${330 + Math.floor(i / 3) * 210}" r="84" fill="${[a, "#ff7a66", "#35c9a5"][i % 3]}" stroke="#ffffff" stroke-width="18"/>`).join(""),
};
const escape = (t) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;");
const picture = ({ art, background, accent, heading, line }) =>
  sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1200" font-family="Arial, Helvetica, sans-serif" text-anchor="middle">
    <rect width="1200" height="1200" fill="${background}"/>${ART[art](accent)}
    <text x="600" y="940" font-size="72" font-weight="bold" fill="#231f4e">${escape(heading)}</text>
    <text x="600" y="1015" font-size="42" fill="#231f4e">${escape(line)}</text>
    <rect x="390" y="1070" width="420" height="72" rx="36" fill="#231f4e"/>
    <text x="600" y="1119" font-size="36" font-weight="bold" fill="#ffffff">SAMPLE PRODUCT</text>
  </svg>`)).png().toBuffer();

/* ---------- the products ---------- */
const SIZE = (lengthMm, widthMm, heightMm) => ({ lengthMm, widthMm, heightMm });
const PRODUCTS = [
  {
    slug: "sample-alphabet-flash-cards", art: "cards", background: "#a8dcf7", accent: "#4b4ddb", video: true,
    title: "Alphabet Flash Cards (Sample)", productType: "flash_cards", price: 29900, mrp: 39900, stock: 60, ages: [2, 5],
    short: "52 big, bright cards for capital and small letters.", categories: ["Early learning"], skills: ["Letters", "Vocabulary", "Memory"],
    box: ["26 capital letter cards", "26 small letter cards", "1 parent guide"], specs: [["Number of cards", "52"], ["Card size", "A6"], ["Finish", "Wipe-clean"]],
    use: "Show one card, say the letter and its sound, then ask your child to find something that starts with it.",
    material: "350 gsm laminated card", weight: 320, size: SIZE(150, 105, 35), badge: "Bestseller", featured: true,
  },
  {
    slug: "sample-numbers-shapes-flash-cards", art: "cards", background: "#d5f5ec", accent: "#0e9f7e",
    title: "Numbers and Shapes Flash Cards (Sample)", productType: "flash_cards", price: 24900, mrp: 29900, stock: 45, ages: [3, 6],
    short: "Count to 20 and name the shapes.", categories: ["Early learning"], skills: ["Counting", "Shapes"],
    box: ["20 number cards", "12 shape cards"], specs: [["Number of cards", "32"]], use: "Match each number card with that many small things around the house.",
    material: "350 gsm laminated card", weight: 250, size: SIZE(150, 105, 25),
  },
  {
    slug: "sample-animal-memory-match", art: "stickers", background: "#ffe6a3", accent: "#58bdf0",
    title: "Animal Memory Match (Sample)", productType: "card_game", price: 44900, mrp: 54900, stock: 30, ages: [3, 8], players: [2, 4], minutes: 15,
    short: "Turn over two tiles and find the pair.", categories: ["Games"], skills: ["Memory", "Focus", "Turn taking"],
    box: ["36 thick tiles", "1 cloth bag"], specs: [["Pairs", "18"]], use: "Lay the tiles face down. Take turns to turn over two. A pair is yours to keep.",
    material: "2 mm board", weight: 380, size: SIZE(180, 130, 45), isNew: true,
  },
  {
    slug: "sample-space-race-board-game", art: "board", background: "#e4dbff", accent: "#4b4ddb",
    title: "Space Race Board Game (Sample)", productType: "board_game", price: 89900, mrp: 119900, stock: 20, ages: [5, 10], players: [2, 4], minutes: 30,
    short: "Roll, count and race your rocket to the Moon.", categories: ["Games"], skills: ["Counting", "Planning", "Turn taking"],
    box: ["1 folding game board", "4 rocket tokens", "1 large die", "30 mission cards", "Rule sheet"], specs: [["Board size", "50 × 50 cm"]],
    use: "Roll the die and move your rocket. Land on a star to pick a mission card. The first rocket on the Moon wins.",
    material: "Board and wood", weight: 850, size: SIZE(300, 300, 60), featured: true, smallParts: true,
    cancellation: { allowed: true, feeType: "flat", feeValue: 5000 },
  },
  {
    slug: "sample-world-map-floor-puzzle", art: "puzzle", background: "#ffd9d1", accent: "#58bdf0",
    title: "World Map Floor Puzzle (Sample)", productType: "puzzle", price: 69900, mrp: 89900, stock: 25, ages: [4, 9],
    short: "A giant 60-piece map to build on the floor.", categories: ["Puzzles"], skills: ["Geography", "Problem solving"],
    box: ["60 large pieces", "1 poster of the finished map"], specs: [["Pieces", "60"], ["Finished size", "90 × 60 cm"]], use: "Start with the edges, then build one ocean at a time.",
    material: "Recycled board", weight: 900, size: SIZE(300, 220, 70),
  },
  {
    slug: "sample-wooden-shape-sorter", art: "blocks", background: "#ffe6a3", accent: "#35c9a5",
    title: "Wooden Shape Sorter (Sample)", productType: "toy", price: 54900, mrp: 69900, stock: 35, ages: [1, 3],
    short: "Chunky wooden shapes for little hands.", categories: ["Toys"], skills: ["Shapes", "Hand control"],
    box: ["1 wooden sorting box", "10 shapes"], specs: [["Shapes", "10"]], use: "Name each shape as your child posts it through its hole.",
    material: "Wood with water-based paint", weight: 600, size: SIZE(160, 160, 150), smallParts: false,
  },
  {
    slug: "sample-little-artist-craft-kit", art: "kit", background: "#a8dcf7", accent: "#a78bfa",
    title: "Little Artist Craft Kit (Sample)", productType: "art_craft", price: 129900, mrp: 159900, stock: 18, ages: [4, 10],
    short: "Paints, paper shapes and ten guided projects in one box.", categories: ["Art and craft"], skills: ["Creativity", "Following steps"],
    box: ["12 washable paints", "3 brushes", "Coloured paper pack", "Glue stick", "Project booklet"], specs: [["Projects", "10"]], use: "Pick a project from the booklet, cover the table and begin.",
    material: "Assorted", weight: 1100, size: SIZE(340, 260, 80), isNew: true,
    cancellation: { allowed: true, feeType: "percent", feeValue: 10 },
  },
  {
    slug: "sample-science-discovery-kit", art: "kit", background: "#d5f5ec", accent: "#58bdf0",
    title: "Science Discovery Kit (Sample)", productType: "learning_kit", price: 159900, mrp: 199900, stock: 12, ages: [6, 12],
    short: "Safe kitchen-table experiments with magnets, colour and water.", categories: ["Science"], skills: ["Curiosity", "Observation"],
    box: ["2 magnets", "6 test tubes with stand", "Magnifying glass", "Experiment cards"], specs: [["Experiments", "15"]], use: "Do one card at a time with a grown-up, and talk about what you see.",
    material: "Plastic, card and metal", weight: 1200, size: SIZE(320, 240, 90), featured: true, freeShipping: true, smallParts: true,
  },
  {
    slug: "sample-name-sticker-pack", art: "stickers", background: "#ffd9d1", accent: "#ffc83d",
    title: "School Name Sticker Pack (Sample)", productType: "stationery", price: 14900, mrp: 19900, stock: 100, ages: [3, 12],
    short: "90 colourful labels for books, bottles and boxes.", categories: ["Stationery"], skills: ["Organising"],
    box: ["90 stickers on 5 sheets"], specs: [["Stickers", "90"]], use: "Write the name with a permanent marker, peel and stick.",
    material: "Waterproof vinyl", weight: 60, size: SIZE(210, 150, 5),
    // Shows how an item that can't be cancelled looks.
    cancellation: { allowed: false, feeType: "none", feeValue: 0 },
  },
];

/* A mix, so each case can be tried: refund and replacement, only one of them, with fees, and neither. */
const policy = (returnDays, replacementDays, returnFeeType = "none", returnFeeValue = 0, replacementFeePaise = 0) =>
  ({ returnDays, replacementDays, returnFeeType, returnFeeValue, replacementFeePaise });
const RETURNS = {
  "sample-alphabet-flash-cards": policy(7, 7),
  "sample-numbers-shapes-flash-cards": policy(7, 0, "flat", 2000),
  "sample-animal-memory-match": policy(0, 10),
  "sample-space-race-board-game": policy(7, 10, "flat", 5000, 4900),
  "sample-world-map-floor-puzzle": policy(10, 10, "percent", 10),
  "sample-wooden-shape-sorter": policy(7, 7),
  "sample-little-artist-craft-kit": policy(0, 7, "none", 0, 9900),
  "sample-science-discovery-kit": policy(15, 15, "percent", 5),
  "sample-name-sticker-pack": policy(0, 0),
};

/* ---------- sample printed books and bundles ---------- */
const cover = ({ background, accent, title, line }) =>
  sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1600" font-family="Arial, Helvetica, sans-serif" text-anchor="middle">
    <rect width="1200" height="1600" fill="${background}"/><rect x="70" y="70" width="1060" height="1460" rx="60" fill="none" stroke="#ffffff" stroke-width="18"/>
    <circle cx="600" cy="620" r="330" fill="#ffffff"/><circle cx="600" cy="620" r="210" fill="${accent}"/>
    <circle cx="530" cy="570" r="34" fill="#231f4e"/><circle cx="670" cy="570" r="34" fill="#231f4e"/><path d="M500 690q100 100 200 0" fill="none" stroke="#231f4e" stroke-width="28" stroke-linecap="round"/>
    <text x="600" y="1150" font-size="88" font-weight="bold" fill="#231f4e">${escape(title)}</text>
    <text x="600" y="1250" font-size="48" fill="#231f4e">${escape(line)}</text>
    <rect x="390" y="1380" width="420" height="80" rx="40" fill="#231f4e"/><text x="600" y="1434" font-size="40" font-weight="bold" fill="#ffffff">SAMPLE BOOK</text>
  </svg>`)).png().toBuffer();

const BOOKS = [
  { slug: "sample-the-brave-little-seed", name: "The Brave Little Seed", line: "A story about growing", background: "#d5f5ec", accent: "#35c9a5", price: 24900, mrp: 29900, ages: [3, 6], theme: "Nature" },
  { slug: "sample-counting-with-kiki", name: "Counting with Kiki", line: "One to twenty", background: "#ffe6a3", accent: "#ff7a66", price: 19900, mrp: 24900, ages: [2, 5], theme: "Numbers" },
  { slug: "sample-oceans-of-wonder", name: "Oceans of Wonder", line: "Meet the sea animals", background: "#a8dcf7", accent: "#a78bfa", price: 34900, mrp: 44900, ages: [5, 9], theme: "Animals" },
];
const BUNDLES = [
  { slug: "sample-bedtime-story-set", title: "Bedtime Story Set (Sample)", books: ["sample-moon-adventures", "sample-the-brave-little-seed", "sample-oceans-of-wonder"], price: 74900, badge: "Best value" },
  { slug: "sample-early-learner-pack", title: "Early Learner Pack (Sample)", books: ["sample-counting-with-kiki", "sample-the-brave-little-seed"], price: 37900, badge: "Sample" },
];

const publish = async (doc, problems, entity, admin) => {
  if (!problems.length) {
    doc.status = "published";
    doc.publishedAt = new Date();
  }
  await doc.save();
  await KidsCatalogLog.create({ entity, entityId: doc._id, action: "create", actor: admin._id, details: { source: "shop sample script" } });
  console.log(`Added    ${doc.slug} (${doc.status})${problems.length ? ` — ${problems.map((i) => i.message).join("; ")}` : ""}`);
};

const addBook = async (spec, position, admin) => {
  if (await KidsBook.exists({ slug: spec.slug })) return console.log(`Kept     ${spec.slug} (already there)`);
  const picture1 = await cover({ ...spec, title: spec.name, line: spec.line });
  const body = createBookSchema.parse({
    title: `${spec.name} (Sample)`, slug: spec.slug, shortDescription: `${spec.line}. A sample picture book.`,
    description: `This is a SAMPLE book added for testing the store. It is not a real product.\n\n${spec.name}: ${spec.line.toLowerCase()}, told in short, friendly lines with big pictures.`,
    bookType: "picture", authors: ["Sample Author"], languages: ["English"], pageCount: 32, categories: ["Story books"], tags: ["sample"],
    audience: { ageMin: spec.ages[0], ageMax: spec.ages[1], themes: [spec.theme] },
    highlights: ["Big, bright pictures", "Short lines to read aloud"],
    compliance: { countryOfOrigin: "India", hsnCode: "4901", gstPercent: 0, manufacturer: "Sample Press, sample address (not a real company)" },
    media: { cover: { key: await put("cover", `${spec.slug}.png`, picture1, "image/png"), alt: `Cover of ${spec.name}` } },
    formats: { physical: { enabled: true, mrpPaise: spec.mrp, pricePaise: spec.price, sku: spec.slug.toUpperCase().slice(0, 40), weightGrams: 220, stock: 40, maxPerOrder: 5, returnDays: 7, replacementDays: 7 } },
    merchandising: { badge: "Sample", position, soldIndividually: true },
    internalNotes: "Test data created by scripts/seedKidsShop.js. Remove before launch.",
  });
  await resolveBodyAssets(body);
  const book = new KidsBook({ title: body.title, slug: spec.slug, createdBy: admin._id });
  applyPatch(book, body);
  await book.validate();
  return publish(book, [...bookConsistency(book), ...bookPublishProblems(book)], "book", admin);
};

const addBundle = async (spec, position, admin) => {
  if (await KidsBundle.exists({ slug: spec.slug })) return console.log(`Kept     ${spec.slug} (already there)`);
  const books = await KidsBook.find({ slug: { $in: spec.books }, status: "published", deletedAt: null, "formats.physical.enabled": true });
  const ordered = spec.books.map((slug) => books.find((b) => b.slug === slug)).filter(Boolean);
  if (ordered.length < 2) return console.log(`Skipped  ${spec.slug} (needs two published printed books)`);
  const separate = ordered.reduce((t, b) => t + b.formats.physical.pricePaise, 0);
  const picture1 = await cover({ background: "#e4dbff", accent: "#ffc83d", title: spec.title.replace(" (Sample)", ""), line: `${ordered.length} printed books` });
  const body = createBundleSchema.parse({
    title: spec.title, slug: spec.slug, subtitle: `${ordered.length} printed books in one set`,
    description: "This is a SAMPLE bundle added for testing the store. The books arrive together in one parcel, for less than buying them one by one.",
    books: ordered.map((b) => String(b._id)),
    media: { cover: { key: await put("cover", `${spec.slug}.png`, picture1, "image/png"), alt: spec.title } },
    formats: { physical: { enabled: true, pricePaise: Math.min(spec.price, separate - 100), sku: spec.slug.toUpperCase().slice(0, 40), maxPerOrder: 3 } },
    merchandising: { badge: spec.badge, position },
    internalNotes: "Test data created by scripts/seedKidsShop.js. Remove before launch.",
  });
  await resolveBodyAssets(body);
  const bundle = new KidsBundle({ title: body.title, slug: spec.slug, createdBy: admin._id });
  applyPatch(bundle, body);
  await bundle.validate();
  return publish(bundle, bundlePublishProblems(bundle, await booksOf(bundle)), "bundle", admin);
};

/* Anything already ordered is archived, so the order keeps its record. */
const removeSample = async (Model, entity, slug, orderedFilter) => {
  const doc = await Model.findOne({ slug });
  if (!doc) return;
  if (await mongoose.connection.collection("kids_orders").countDocuments(orderedFilter(doc._id), { limit: 1 })) {
    await Model.updateOne({ _id: doc._id }, { $set: { status: "archived" } });
    console.log(`Archived ${slug} (it has orders)`);
    return;
  }
  const keys = assetsOf(doc).map((a) => a.key);
  await Model.deleteOne({ _id: doc._id });
  await KidsCatalogLog.deleteMany({ entity, entityId: doc._id });
  await deleteUnusedFiles(keys);
  console.log(`Removed  ${slug}`);
};

const COUPONS = [
  { code: "SAMPLE200", description: "Sample offer: Rs 200 off on orders above Rs 2,000", type: "fixed", value: 20000, minOrderPaise: 200000 },
  { code: "SAMPLE10", description: "Sample offer: 10% off (up to Rs 150) on orders above Rs 999", type: "percent", value: 10, maxDiscountPaise: 15000, minOrderPaise: 99900 },
];

/* A short moving "look inside", made from the product's pictures. */
const makeVideo = async (adminId, frames) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "kidsshop-"));
  try {
    await Promise.all(frames.map((image, i) => fs.writeFile(path.join(dir, `${i}.png`), image)));
    const out = path.join(dir, VIDEO_NAME);
    const seconds = 4;
    await runFfmpeg([
      ...frames.flatMap((_, i) => ["-loop", "1", "-t", String(seconds), "-i", path.join(dir, `${i}.png`)]),
      "-filter_complex",
      `${frames.map((_, i) => `[${i}:v]scale=720:720,pad=1280:720:280:0:color=0x231f4e,setsar=1,fade=t=in:d=0.5,fade=t=out:st=${seconds - 0.5}:d=0.5,fps=25[v${i}]`).join(";")};${frames.map((_, i) => `[v${i}]`).join("")}concat=n=${frames.length}:v=1:a=0[v]`,
      "-map", "[v]", "-c:v", "libx264", "-pix_fmt", "yuv420p", out,
    ]);
    const data = await fs.readFile(out);
    const sourceKey = await put("video", VIDEO_NAME, data, "video/mp4");
    return await KidsVideo.create({ title: "Look inside the flash cards", fileName: VIDEO_NAME, contentType: "video/mp4", size: data.length, sourceKey, status: "queued", createdBy: adminId });
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
};

const addProduct = async (spec, position, admin) => {
  const found = await KidsProduct.findOne({ slug: spec.slug });
  if (found) {
    // An earlier run made it before return policies existed: add the sample one.
    const offered = RETURNS[spec.slug];
    if (found.internalNotes.includes("seedKidsShop") && !found.returns.returnDays && !found.returns.replacementDays && (offered.returnDays || offered.replacementDays)) {
      found.returns = offered;
      await found.save();
      console.log(`Updated  ${spec.slug} (added its return policy)`);
    } else console.log(`Kept     ${spec.slug} (already there)`);
    return;
  }
  const name = spec.title.replace(" (Sample)", "");
  const frames = await Promise.all([
    picture({ ...spec, heading: name, line: spec.short.slice(0, 48) }),
    picture({ ...spec, background: "#fff3df", heading: "What's in the box", line: spec.box[0] }),
    picture({ ...spec, background: "#e4dbff", heading: "Learn by playing", line: spec.skills.join(" · ") }),
  ]);
  const image = async (purpose, n, alt) => ({ key: await put(purpose, `${spec.slug}-${n}.png`, frames[n], "image/png"), alt });

  const body = createProductSchema.parse({
    title: spec.title, slug: spec.slug, productType: spec.productType, brand: "Sample Brand",
    shortDescription: spec.short, description: `${NOTE}\n\n${spec.short} ${spec.use}`,
    highlights: ["Made for learning together", "Easy to start in a minute", "Packed in a gift-ready box"],
    boxContents: spec.box, howToUse: spec.use, specifications: spec.specs.map(([n, v]) => ({ name: n, value: v })),
    categories: spec.categories, tags: ["sample", spec.productType.replace("_", " ")],
    audience: {
      ageMin: spec.ages[0], ageMax: spec.ages[1], skills: spec.skills,
      ...(spec.players ? { playersMin: spec.players[0], playersMax: spec.players[1] } : {}),
      ...(spec.minutes ? { playTimeMinutes: spec.minutes } : {}),
    },
    safety: { warnings: spec.smallParts ? "Not suitable for children under 3 years: small parts." : "Adult supervision is recommended.", hasSmallParts: Boolean(spec.smallParts), batteryRequired: false, certifications: [] },
    material: spec.material,
    compliance: { countryOfOrigin: "India", hsnCode: "", gstPercent: 12, manufacturer: "Sample Maker, sample address (not a real company)" },
    media: { cover: await image("cover", 0, name), gallery: [await image("gallery", 1, `What is in the ${name} box`), await image("gallery", 2, `Skills ${name} helps build`)], videos: [] },
    sku: spec.slug.toUpperCase().slice(0, 40), mrpPaise: spec.mrp, pricePaise: spec.price, stock: spec.stock, maxPerOrder: 10, dispatchDays: 2,
    weightGrams: spec.weight, dimensions: spec.size, freeShipping: Boolean(spec.freeShipping),
    cancellation: spec.cancellation || { allowed: true, feeType: "default", feeValue: 0 },
    returns: RETURNS[spec.slug],
    merchandising: { badge: spec.badge || "Sample", isFeatured: Boolean(spec.featured), isNewArrival: Boolean(spec.isNew), showReviews: true, position },
    internalNotes: "Test data created by scripts/seedKidsShop.js. Remove before launch.",
  });

  let videos = [];
  if (spec.video) {
    console.log("         preparing the sample video...");
    try {
      const video = await makeVideo(admin._id, frames);
      await processQueuedVideos();
      const ready = await KidsVideo.findById(video._id);
      if (ready?.status === "ready") videos = [{ video: ready._id, title: "Look inside" }];
      else console.warn("         the video could not be prepared, so the product is saved without it:", ready?.error);
    } catch (error) {
      console.warn("         no video:", error.message);
    }
  }

  await resolveBodyAssets(body); // the same checks the admin API runs; also makes the smaller image copies
  body.media.videos = videos;

  const product = new KidsProduct({ title: body.title, slug: spec.slug, createdBy: admin._id });
  applyPatch(product, body);
  await product.validate();
  const issues = [...productConsistency(product), ...productPublishProblems(product), ...(await videoProblems(product))];
  if (!issues.length) {
    product.status = "published";
    product.publishedAt = new Date();
  }
  await product.save();
  await KidsCatalogLog.create({ entity: "product", entityId: product._id, action: "create", actor: admin._id, details: { source: "shop sample script" } });
  console.log(`Added    ${spec.slug} (${product.status})${issues.length ? ` — ${issues.map((i) => i.message).join("; ")}` : ""}`);
};

const add = async () => {
  const admin = await KidsUser.findOne({ role: KIDS_ROLES.ADMIN, status: "active" }).sort({ createdAt: 1 });
  if (!admin) throw new Error("Create a kids admin first: npm run kids:admin");
  await Promise.all([KidsProduct.init(), KidsCoupon.init()]);
  for (const [index, spec] of PRODUCTS.entries()) await addProduct(spec, index + 1, admin);
  await Promise.all([KidsBook.init(), KidsBundle.init()]);
  for (const [index, spec] of BOOKS.entries()) await addBook(spec, index + 2, admin);
  for (const [index, spec] of BUNDLES.entries()) await addBundle(spec, index + 1, admin);

  for (const coupon of COUPONS) {
    if (await KidsCoupon.exists({ code: coupon.code })) {
      console.log(`Kept     coupon ${coupon.code} (already there)`);
      continue;
    }
    await KidsCoupon.create({ ...coupon, perBuyerLimit: 1, showInCart: true, active: true, createdBy: admin._id });
    console.log(`Added    coupon ${coupon.code}`);
  }
  console.log("\nSee them at /shop. Delivery and cancellation rules: Admin → Settings.");
};

const remove = async () => {
  for (const { slug } of BUNDLES) await removeSample(KidsBundle, "bundle", slug, (id) => ({ "items.bundle": id }));
  for (const { slug } of BOOKS) await removeSample(KidsBook, "book", slug, (id) => ({ $or: [{ "items.book": id }, { "items.parts.book": id }] }));
  for (const { slug } of PRODUCTS) {
    const product = await KidsProduct.findOne({ slug });
    if (!product) continue;
    const ordered = await mongoose.connection.collection("kids_orders").countDocuments({ "items.product": product._id }, { limit: 1 });
    if (ordered) {
      await KidsProduct.updateOne({ _id: product._id }, { $set: { status: "archived" } });
      console.log(`Archived ${slug} (it has orders)`);
      continue;
    }
    const keys = assetsOf(product).map((a) => a.key);
    await KidsProduct.deleteOne({ _id: product._id });
    await KidsCatalogLog.deleteMany({ entity: "product", entityId: product._id });
    await deleteUnusedFiles(keys);
    console.log(`Removed  ${slug}`);
  }
  for (const video of await KidsVideo.find({ fileName: VIDEO_NAME })) {
    if (await KidsProduct.exists({ "media.videos.video": video._id })) continue;
    await KidsVideo.deleteOne({ _id: video._id });
    await removeKeys([video.sourceKey, ...video.outputKeys]);
  }
  const { deletedCount } = await KidsCoupon.deleteMany({ code: { $in: COUPONS.map((c) => c.code) } });
  console.log(`Removed  ${deletedCount} sample coupon(s)`);
};

try {
  if (!isStorageConfigured()) throw new Error("File storage is not configured. See services/kids/storage/index.js.");
  await connectDB();
  await (process.argv.includes("--remove") ? remove() : add());
} catch (error) {
  console.error("Failed:", error.name, error.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
