/*
  THE FILES OF AN ORDER: which ones the buyer can have now, what each is called when saved, and
  "download all" as one ZIP. The same names are used on the website, in the ZIP and on email attachments.

  A ZIP is asked for in two steps, so it works in every browser:
    1. POST (signed in, or with the order's key) counts one download per file and answers with a short link.
    2. The browser simply opens that link. No headers, no script holding the file in memory: its own
       download manager does the rest, and may fetch it again while the link lasts without using more.
*/
import crypto from "node:crypto";

import { KIDS, kidsSecret } from "../../../config/kids.js";
import KidsOrder from "../../../models/kids/KidsOrder.js";
import { headObject } from "../storage/index.js";
import { KidsError } from "../errors.js";
import { klog } from "../logger.js";
import { activeAccess } from "./checkout.js";
import { itemsTitle, stillBought } from "./itemRef.js";

export const ZIP_LINK_SECONDS = 30 * 60;
/* A plain ZIP ends at 4 GB, and few phones manage even half of this in one piece. */
export const ZIP_MAX_BYTES = 2 * 1024 ** 3;

const past = (date) => Boolean(date && date <= new Date());

/* Can this line's files be had right now? */
export const lineIsOpen = (order, item) =>
  order.status === "paid" && !order.access.revokedAt && !past(order.access.expiresAt) && !past(item.expiresAt) && stillBought(item);

/* ---------------- names ---------------- */

const EXTENSIONS = { "application/pdf": ".pdf", "application/epub+zip": ".epub", "audio/mpeg": ".mp3", "audio/mp4": ".m4a", "audio/x-m4a": ".m4a" };
const ENDING = /\.[a-z0-9]{1,5}$/i;

/* Safe on every phone and computer; letters of any language are kept. */
export const cleanName = (value, fallback = "book") => {
  const text = String(value || "")
    .normalize("NFC")
    .replace(/[\\/:*?"<>|\p{Cc}]+/gu, " ")
    .replace(/\s+/g, " ")
    .replace(/^[. ]+|[. ]+$/g, "");
  return [...text].slice(0, 90).join("").trim() || fallback;
};

/* "colour-pages.pdf" and "colour pages" say the same thing. */
const same = (a, b) => a.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "") === b.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/*
  fileId -> the name it is saved as: the book's name, plus the file's own when a book has several.
  Worked out over every line, so a file keeps its name whatever else is cancelled later.
*/
export const saveNames = (order) => {
  const names = new Map();
  const taken = new Set();
  for (const item of order.items) {
    const files = item.files || [];
    for (const file of files) {
      const ending = (ENDING.exec(file.fileName || "")?.[0] || EXTENSIONS[file.contentType] || "").toLowerCase();
      const book = cleanName(item.title);
      const label = cleanName(String(file.title || file.fileName || "").replace(ENDING, ""), "");
      const base = files.length > 1 && label && !same(label, book) ? `${book} - ${label}` : book;
      let name = `${base}${ending}`;
      for (let n = 2; taken.has(name.toLowerCase()); n += 1) name = `${base} ${n}${ending}`;
      taken.add(name.toLowerCase());
      names.set(file.fileId, name);
    }
  }
  return names;
};

/* Every file the buyer can have now, in order, each with its line and save name. */
export const openFiles = (order) => {
  const names = saveNames(order);
  return order.items.flatMap((item) =>
    lineIsOpen(order, item)
      ? (item.files || []).map((file) => ({ item, fileId: file.fileId, key: file.key, size: file.size || 0, contentType: file.contentType, name: names.get(file.fileId) }))
      : []
  );
};

/* ---------------- counting ---------------- */

/* One download of one file. Counted in one step, so many quick taps can't pass the limit. false = none left. */
export const countDownload = async (order, item, fileId) => {
  const limit = item.maxDownloads;
  const counter = `downloadCounts.${fileId}`;
  const counted = await KidsOrder.updateOne(
    { _id: order._id, ...activeAccess(), ...(limit ? { $and: [{ $or: [{ [counter]: { $exists: false } }, { [counter]: { $lt: limit } }] }] } : {}) },
    { $inc: { [counter]: 1 } }
  );
  return Boolean(counted.modifiedCount);
};

const used = (order, fileId) => order.downloadCounts.get(fileId) || 0;
export const downloadsLeft = (order, item, fileId, justUsed = 0) =>
  item.maxDownloads ? Math.max(0, item.maxDownloads - used(order, fileId) - justUsed) : null; // null = unlimited

/* ---------------- the ZIP link ---------------- */

const sign = (body) => crypto.createHmac("sha256", kidsSecret).update(`${KIDS.slug}:zip:v1:${body}`).digest("base64url");

const makeToken = (orderId, fileIds) => {
  const body = Buffer.from(JSON.stringify({ o: orderId, f: fileIds, e: Math.floor(Date.now() / 1000) + ZIP_LINK_SECONDS })).toString("base64url");
  return `${body}.${sign(body)}`;
};

const readToken = (token) => {
  const [body = "", mac = "", extra] = String(token || "").split(".");
  const expected = Buffer.from(sign(body));
  const given = Buffer.from(mac);
  if (extra !== undefined || given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return null;
  try {
    const { o, f, e } = JSON.parse(Buffer.from(body, "base64url").toString());
    return e > Date.now() / 1000 ? { orderId: o, fileIds: f } : null;
  } catch {
    return null;
  }
};

const zipFileName = (order) => `${cleanName(itemsTitle(order), "books")} - ${KIDS.name}.zip`;

/* Sizes as storage has them now. A missing file stops here, before any download is used up. */
const withStoredSizes = (files) =>
  Promise.all(files.map(async (file) => {
    const stored = await headObject(file.key);
    if (!stored) {
      console.error("[kids downloads] file missing from storage:", file.key);
      klog.error("download_file_missing", { key: file.key, name: file.name });
      throw new KidsError(503, "FILE_UNAVAILABLE", "One of your files isn't available right now. Download the others one by one, and write to us about the missing one.");
    }
    return { ...file, size: stored.size };
  }));

/* Step 1. Returns { path, fileName, fileCount, size, skipped, left: { fileId: n|null }, expiresIn }. */
export const prepareZip = async (order) => {
  const open = openFiles(order);
  if (order.status !== "paid" || !open.length) {
    if (order.access.revokedAt) throw new KidsError(403, "ACCESS_REMOVED", "Access to this purchase was removed. Please contact support.");
    if (past(order.access.expiresAt)) throw new KidsError(403, "ACCESS_EXPIRED", "Your access to these books has ended.");
    throw new KidsError(404, "NOT_FOUND", "There are no files to download.");
  }
  const allowed = open.filter((f) => downloadsLeft(order, f.item, f.fileId) !== 0);
  if (!allowed.length) throw new KidsError(403, "DOWNLOAD_LIMIT", "You've used all downloads for these files. Please contact support if you need more.");

  const sized = await withStoredSizes(allowed);
  if (sized.reduce((total, f) => total + f.size, 0) > ZIP_MAX_BYTES) {
    throw new KidsError(413, "ZIP_TOO_LARGE", "Together these files are too big for one download. Please download them one by one.");
  }

  const taken = [];
  for (const file of sized) {
    if (await countDownload(order, file.item, file.fileId)) taken.push(file);
  }
  if (!taken.length) throw new KidsError(403, "DOWNLOAD_LIMIT", "You've used all downloads for these files. Please contact support if you need more.");

  return {
    path: `/downloads/zip/${makeToken(order.orderId, taken.map((f) => f.fileId))}`,
    fileName: zipFileName(order),
    fileCount: taken.length,
    size: taken.reduce((total, f) => total + f.size, 0),
    skipped: open.length - taken.length, // no downloads left for these
    left: Object.fromEntries(taken.map((f) => [f.fileId, downloadsLeft(order, f.item, f.fileId, 1)])),
    expiresIn: ZIP_LINK_SECONDS,
  };
};

/* Step 2. What goes into the ZIP behind a link. Access is checked again: it may have been taken away since. */
export const zipContents = async (token) => {
  const claim = readToken(token);
  const order = claim && (await KidsOrder.findOne({ orderId: claim.orderId }));
  const wanted = new Set(claim?.fileIds);
  const files = order ? openFiles(order).filter((f) => wanted.has(f.fileId)) : [];
  // A file cancelled or refunded since the link was made means the link no longer matches: start again.
  if (!files.length || files.length !== wanted.size) throw new KidsError(410, "LINK_EXPIRED", "This download link has ended. Open your order and tap Download all again.");
  return { fileName: zipFileName(order), files: await withStoredSizes(files) };
};
