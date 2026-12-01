/*
  Adds ONE clearly marked sample book (printed + digital) with made-up details, generated pictures,
  a PDF and a short video, so the store and admin pages can be tried out. Safe to run twice.

    npm run kids:sample                 add it
    npm run kids:sample -- --remove     delete it again, with all its files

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
import { createBookSchema } from "../controllers/kids/catalog/schemas.js";
import KidsBook from "../models/kids/KidsBook.js";
import KidsCatalogLog from "../models/kids/KidsCatalogLog.js";
import KidsUser from "../models/kids/KidsUser.js";
import KidsVideo from "../models/kids/KidsVideo.js";
import { applyPatch } from "../services/kids/catalog/common.js";
import { assetsOf, deleteUnusedFiles, resolveBodyAssets, videoProblems } from "../services/kids/catalog/media.js";
import { bookConsistency, bookPublishProblems } from "../services/kids/catalog/rules.js";
import { runFfmpeg } from "../services/kids/video/ffmpeg.js";
import { processQueuedVideos, removeKeys } from "../services/kids/video/processor.js";
import { isStorageConfigured, keyPrefix, uploadBuffer } from "../services/kids/storage/index.js";
import connectDB from "../utils/dbConnection.js";

const SLUG = "sample-moon-adventures";
const VIDEO_NAME = "sample-moon-trailer.mp4";

const folder = (purpose) => [keyPrefix(), "kids", "catalog", purpose].filter(Boolean).join("/");
const put = async (purpose, name, buffer, contentType) => {
  const key = `${folder(purpose)}/${crypto.randomUUID()}-${name}`;
  await uploadBuffer(key, buffer, contentType);
  return key;
};

/* ---------- pictures ---------- */
const star = (x, y, r, fill) => {
  const points = Array.from({ length: 10 }, (_, i) => {
    const angle = (Math.PI / 5) * i - Math.PI / 2;
    const radius = i % 2 ? r * 0.45 : r;
    return `${(x + radius * Math.cos(angle)).toFixed(1)},${(y + radius * Math.sin(angle)).toFixed(1)}`;
  });
  return `<polygon points="${points.join(" ")}" fill="${fill}"/>`;
};

const picture = ({ background, heading, line, accent }) =>
  sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1600" font-family="Arial, Helvetica, sans-serif" text-anchor="middle">
    <rect width="1200" height="1600" fill="${background}"/>
    <circle cx="600" cy="640" r="330" fill="#ffffff" opacity="0.92"/>
    <circle cx="700" cy="560" r="110" fill="${accent}"/><circle cx="750" cy="525" r="95" fill="#ffffff"/>
    <path d="M500 520c70 55 95 170 75 290h-150c-20-120 5-235 75-290z" fill="#ffffff" stroke="#231f4e" stroke-width="12"/>
    <circle cx="500" cy="660" r="38" fill="#58bdf0" stroke="#231f4e" stroke-width="12"/>
    <path d="M425 760l-65 110 70-20zM575 760l65 110-70-20z" fill="#ff7a66" stroke="#231f4e" stroke-width="10"/>
    ${star(180, 220, 60, "#ffc83d")}${star(1010, 330, 40, "#ffffff")}${star(190, 980, 34, "#ffffff")}${star(1000, 960, 54, "#ffc83d")}
    <text x="600" y="1190" font-size="104" font-weight="bold" fill="#231f4e">${heading}</text>
    <text x="600" y="1290" font-size="52" fill="#231f4e">${line}</text>
    <rect x="390" y="1440" width="420" height="80" rx="40" fill="#231f4e"/>
    <text x="600" y="1494" font-size="40" font-weight="bold" fill="#ffffff">SAMPLE BOOK</text>
  </svg>`)).png().toBuffer();

const PICTURES = {
  cover: { background: "#a8dcf7", heading: "Moon Adventures", line: "A bedtime journey", accent: "#ffc83d" },
  back: { background: "#ffe6a3", heading: "Sweet dreams!", line: "A story for sleepy evenings", accent: "#a78bfa" },
  page1: { background: "#d5f5ec", heading: "Ready, steady...", line: "Milo packs a tiny bag", accent: "#35c9a5" },
  page2: { background: "#ffd9d1", heading: "Up we go!", line: "Past the rooftops and clouds", accent: "#ff7a66" },
  page3: { background: "#e4dbff", heading: "Hello, Moon", line: "Quiet, round and bright", accent: "#a78bfa" },
};

/* ---------- a small, valid PDF made by hand ---------- */
const pdf = (pages) => {
  const clean = (t) => t.replace(/[\\()]/g, "\\$&");
  const objects = ["<< /Type /Catalog /Pages 2 0 R >>", "", "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"];
  const kids = [];
  for (const [title, ...lines] of pages) {
    const stream = `BT /F1 26 Tf 56 760 Td (${clean(title)}) Tj /F1 14 Tf ${lines.map((l) => `0 -32 Td (${clean(l)}) Tj`).join(" ")} ET`;
    objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${objects.length} 0 R >>`);
    kids.push(`${objects.length} 0 R`);
  }
  objects[1] = `<< /Type /Pages /Kids [${kids.join(" ")}] /Count ${kids.length} >>`;
  let body = "%PDF-1.4\n";
  const offsets = objects.map((o, i) => { const at = body.length; body += `${i + 1} 0 obj\n${o}\nendobj\n`; return at; });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(body, "latin1");
};

/* ---------- a short moving "trailer" made from the pictures ---------- */
const makeVideo = async (adminId, images) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "kidssample-"));
  try {
    const frames = [images.cover, images.page2, images.page3];
    await Promise.all(frames.map((image, i) => fs.writeFile(path.join(dir, `${i}.png`), image)));
    const out = path.join(dir, VIDEO_NAME);
    const seconds = 4;
    await runFfmpeg([
      ...frames.flatMap((_, i) => ["-loop", "1", "-t", String(seconds), "-i", path.join(dir, `${i}.png`)]),
      "-filter_complex",
      `${frames.map((_, i) => `[${i}:v]scale=540:720,pad=1280:720:370:0:color=0x231f4e,setsar=1,fade=t=in:d=0.5,fade=t=out:st=${seconds - 0.5}:d=0.5,fps=25[v${i}]`).join(";")};${frames.map((_, i) => `[v${i}]`).join("")}concat=n=${frames.length}:v=1:a=0[v]`,
      "-map", "[v]", "-c:v", "libx264", "-pix_fmt", "yuv420p", out,
    ]);
    const data = await fs.readFile(out);
    const sourceKey = await put("video", VIDEO_NAME, data, "video/mp4");
    return await KidsVideo.create({
      title: "Look inside Moon Adventures", fileName: VIDEO_NAME, contentType: "video/mp4",
      size: data.length, sourceKey, status: "queued", createdBy: adminId,
    });
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
};

const remove = async () => {
  const book = await KidsBook.findOne({ slug: SLUG });
  if (book) {
    const keys = assetsOf(book).map((a) => a.key);
    await KidsBook.deleteOne({ _id: book._id });
    await KidsCatalogLog.deleteMany({ entity: "book", entityId: book._id });
    await deleteUnusedFiles(keys);
  }
  for (const video of await KidsVideo.find({ fileName: VIDEO_NAME })) {
    if (await KidsBook.exists({ "media.videos.video": video._id })) continue;
    await KidsVideo.deleteOne({ _id: video._id });
    await removeKeys([video.sourceKey, ...video.outputKeys]);
  }
  console.log(book ? "Sample book and its files removed." : "There is no sample book.");
};

const add = async () => {
  if (await KidsBook.exists({ slug: SLUG })) {
    console.log("The sample book already exists. Remove it first with: npm run kids:sample -- --remove");
    return;
  }
  const admin = await KidsUser.findOne({ role: KIDS_ROLES.ADMIN, status: "active" }).sort({ createdAt: 1 });
  if (!admin) throw new Error("Create a kids admin first: npm run kids:admin");

  const images = {};
  for (const [name, spec] of Object.entries(PICTURES)) images[name] = await picture(spec);

  console.log("Uploading pictures and PDFs...");
  const image = async (purpose, name, alt) => ({ key: await put(purpose, `sample-${name}.png`, images[name], "image/png"), alt });
  const cover = await image("cover", "cover", "Cover of Moon Adventures: a little rocket and a crescent moon");
  const backCover = await image("cover", "back", "Back cover of Moon Adventures");
  const gallery = [
    await image("gallery", "page1", "Inside page: Milo packs a tiny bag"),
    await image("gallery", "page2", "Inside page: flying past rooftops and clouds"),
    await image("gallery", "page3", "Inside page: Milo says hello to the Moon"),
  ];
  const story = [
    ["Moon Adventures (SAMPLE)", "This is a sample file made for testing the store.", "It is not a real book."],
    ["Ready, steady...", "Milo packs a tiny bag with a torch and a blanket.", "The little rocket waits by the window."],
    ["Up we go!", "Past the rooftops, past the clouds.", "The stars blink hello."],
    ["Hello, Moon", "Quiet, round and bright.", "Milo yawns. It is time to float home."],
  ];
  const preview = { key: await put("preview", "sample-preview.pdf", pdf(story.slice(0, 2)), "application/pdf"), title: "Free sample" };
  const fullFile = { key: await put("ebook", "sample-moon-adventures.pdf", pdf(story), "application/pdf"), title: "Colour PDF" };

  console.log("Making and preparing the video...");
  const video = await makeVideo(admin._id, images);
  await processQueuedVideos();
  const prepared = await KidsVideo.findById(video._id);

  const body = createBookSchema.parse({
    title: "Moon Adventures (Sample)",
    slug: SLUG,
    subtitle: "A bedtime journey with Milo",
    shortDescription: "A sample picture book: one little rocket, one sleepy explorer and a very quiet Moon.",
    description:
      "This is a SAMPLE book added for testing the store. It is not a real product.\n\nMilo cannot sleep. So one quiet evening, Milo packs a tiny bag, climbs into a little rocket and sets off to say goodnight to the Moon. On the way there are rooftops to wave at, clouds to float through and stars to count.\n\nWith short, gentle lines and big pictures, it is made for reading aloud together at bedtime.",
    bookType: "picture",
    authors: ["Sample Author"],
    illustrators: ["Sample Illustrator"],
    publisher: "Sample Publisher",
    edition: "Sample edition",
    publicationDate: "2026-01-15",
    languages: ["English"],
    pageCount: 32,
    audience: {
      ageMin: 3, ageMax: 6, readingLevel: "pre_reader", gradeLevels: ["Nursery", "KG"], readingTimeMinutes: 10,
      skills: ["Vocabulary", "Listening", "Counting"], themes: ["Space", "Bedtime", "Courage"],
    },
    categories: ["Story books"],
    tags: ["bedtime", "space", "moon", "rocket", "sample"],
    highlights: ["Big, bright pictures on every page", "Short lines that are easy to read aloud", "A calm ending made for bedtime", "Count the stars along the way"],
    tableOfContents: ["Ready, steady...", "Up we go!", "Hello, Moon", "Floating home"],
    safety: { warnings: "Adult supervision is recommended for very young children.", hasSmallParts: false, contentNotes: "Gentle story with nothing scary." },
    compliance: { countryOfOrigin: "India", hsnCode: "4901", gstPercent: 0, manufacturer: "Sample Press, sample address (not a real company)" },
    media: { cover, backCover, gallery, preview, videos: [] },
    formats: {
      physical: {
        enabled: true, mrpPaise: 39900, pricePaise: 29900, sku: "SAMPLE-MOON-01", binding: "hardcover",
        paperType: "170 gsm art paper", isColorPrint: true, weightGrams: 320,
        dimensions: { lengthMm: 280, widthMm: 210, heightMm: 8 }, stock: 25, lowStockAt: 5, maxPerOrder: 5,
        dispatchDays: 2, freeShipping: false, shippingChargePaise: 4900, codAllowed: true, returnDays: 7,
      },
      digital: {
        enabled: true, mrpPaise: 19900, pricePaise: 14900, isFree: false, files: [fullFile],
        accessDays: 0, maxDownloads: 5, allowOnlineReading: true,
      },
    },
    merchandising: { badge: "Sample", isFeatured: true, isNewArrival: true, soldIndividually: true, position: 1 },
    seo: { metaTitle: "Moon Adventures (sample picture book)", metaDescription: "A sample bedtime picture book for ages 3 to 6, used for testing the store." },
    internalNotes: "Test data created by scripts/seedKidsSampleBook.js. Remove before launch.",
  });
  if (prepared?.status === "ready") body.media.videos = [{ video: prepared._id, title: "Look inside" }];
  else console.warn("The video could not be prepared, so the book is saved without it:", prepared?.error);

  const videos = body.media.videos;
  body.media.videos = [];
  await resolveBodyAssets(body); // the same checks the admin API runs; also makes the smaller image copies
  body.media.videos = videos;

  const book = new KidsBook({ title: body.title, slug: SLUG, createdBy: admin._id });
  applyPatch(book, body);
  await book.validate();
  const issues = [...bookConsistency(book), ...bookPublishProblems(book), ...(await videoProblems(book))];
  if (!issues.length) {
    book.status = "published";
    book.publishedAt = new Date();
  }
  await book.save();
  await KidsCatalogLog.create({ entity: "book", entityId: book._id, action: "create", actor: admin._id, details: { source: "sample script" } });

  console.log(`Added "${book.title}" (${book.status}) at /books/${book.slug}`);
  if (issues.length) console.log("Not published because:", issues.map((i) => i.message).join("; "));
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
