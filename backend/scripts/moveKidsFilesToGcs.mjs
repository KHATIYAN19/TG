/*
  Moves the kids store's files from the AWS bucket to Google Cloud Storage.

    node scripts/moveKidsFilesToGcs.mjs              report only (changes nothing)
    node scripts/moveKidsFilesToGcs.mjs --copy       copy every file under kids/ and verify it
    node scripts/moveKidsFilesToGcs.mjs --switch     read the copied files from Google (records their location)
    node scripts/moveKidsFilesToGcs.mjs --rollback   read them from AWS again

  --copy and --switch can be given together. Safe to run again: files already there and identical are skipped,
  so run it once more after the new code is deployed to pick up anything uploaded in between.

  Nothing is deleted from AWS and no book, order or video is edited. Only KidsFileLocation rows are written,
  and a server without this feature ignores them and keeps reading from AWS.

  Uses MONGO_URI, the AWS settings of services/storage/s3.js and the STORAGE_* settings (services/kids/storage).
*/
import "dotenv/config";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";

import { GetObjectCommand, ListObjectsV2Command, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import mongoose from "mongoose";

import { KIDS } from "../config/kids.js";
import KidsFileLocation from "../models/kids/KidsFileLocation.js";
import { gcsConfig, keyPrefix } from "../services/kids/storage/index.js";
import { s3Config } from "../services/storage/s3.js";
import connectDB from "../utils/dbConnection.js";

const args = new Set(process.argv.slice(2));
const unknown = [...args].filter((a) => !["--copy", "--switch", "--rollback"].includes(a));
const stop = (message) => { console.error(message); process.exit(1); };
if (unknown.length) stop(`Unknown option: ${unknown.join(" ")}`);
if (args.has("--rollback") && args.size > 1) stop("Use --rollback on its own.");

const client = (cfg) => new S3Client({
  region: cfg.region,
  credentials: { accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey, sessionToken: cfg.sessionToken },
  ...cfg.clientOptions,
});

const source = s3Config();
const target = gcsConfig();
if (!args.has("--rollback")) {
  for (const cfg of [source, target]) if (!cfg.configured) stop(`Missing settings: ${cfg.missing.join(", ")}`);
}
const from = client(source);
const to = client(target);
const folder = [keyPrefix(), KIDS.slug, ""].filter((x, i) => x || i === 2).join("/");

/* key -> { size, md5 } ; md5 is "" for files that were uploaded in parts (their ETag is not an MD5). */
const list = async (s3, bucket) => {
  const files = new Map();
  let token;
  do {
    const page = await s3.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: folder, ContinuationToken: token }));
    for (const o of page.Contents || []) {
      if (o.Key.startsWith(`${folder}_`)) continue; // storage checks
      const etag = String(o.ETag || "").replaceAll('"', "");
      files.set(o.Key, { size: o.Size, md5: /^[a-f0-9]{32}$/i.test(etag) ? etag.toLowerCase() : "" });
    }
    token = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (token);
  return files;
};

const same = (a, b) => Boolean(b) && a.size === b.size && (!a.md5 || !b.md5 || a.md5 === b.md5);

/* One file, through a temporary file (videos are large). Throws unless Google holds exactly the same bytes. */
const copy = async (key, expected, dir) => {
  const temp = path.join(dir, crypto.randomUUID());
  try {
    const object = await from.send(new GetObjectCommand({ Bucket: source.bucket, Key: key }));
    const hash = crypto.createHash("md5");
    await pipeline(object.Body, new Transform({ transform(chunk, _, done) { hash.update(chunk); done(null, chunk); } }), fs.createWriteStream(temp));
    const md5 = hash.digest("hex");
    const { size } = await fs.promises.stat(temp);
    if (size !== expected.size || (expected.md5 && md5 !== expected.md5)) throw new Error("the download from AWS did not match");

    const out = await to.send(new PutObjectCommand({
      Bucket: target.bucket, Key: key, Body: fs.createReadStream(temp), ContentLength: size,
      ContentType: object.ContentType, CacheControl: object.CacheControl, ContentDisposition: object.ContentDisposition,
    }));
    // For a file sent in one piece, Google's ETag is the MD5 of what it stored.
    if (String(out.ETag || "").replaceAll('"', "").toLowerCase() !== md5) throw new Error("Google stored different bytes");
  } finally {
    await fs.promises.rm(temp, { force: true });
  }
};

const inTurns = async (items, size, work) => {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) await work(items[next++]);
  }));
};

/* Every file key the database mentions, so nothing in use is left behind. */
const referencedKeys = async () => {
  const keys = new Set();
  const walk = (value, name) => {
    if (typeof value === "string") {
      if (name !== "folder" && value.startsWith(`${folder}catalog/`)) keys.add(value);
    } else if (Array.isArray(value)) value.forEach((v) => walk(v, name));
    else if (value && value.constructor === Object) for (const [k, v] of Object.entries(value)) walk(v, k);
  };
  for (const name of ["books", "bundles", "products", "orders", "videos"]) {
    for await (const doc of mongoose.connection.db.collection(`${KIDS.slug}_${name}`).find()) walk(doc, "");
  }
  return keys;
};

const mb = (files) => (files.reduce((t, [, f]) => t + f.size, 0) / 1048576).toFixed(1);

await connectDB();
if (mongoose.connection.readyState !== 1) await new Promise((resolve) => mongoose.connection.once("open", resolve));
let failed = 0;
try {
  if (args.has("--rollback")) {
    const { deletedCount } = await KidsFileLocation.deleteMany({ provider: "gcs", copiedFrom: "aws" });
    console.log(`${deletedCount} files are read from AWS again (running servers notice within a minute).`);
  } else {
    const originals = await list(from, source.bucket);
    let copies = await list(to, target.bucket);
    const missing = [...originals].filter(([key, file]) => !same(file, copies.get(key)));
    console.log(`AWS "${source.bucket}": ${originals.size} files, ${mb([...originals])} MB under ${folder}`);
    console.log(`Google "${target.bucket}": ${originals.size - missing.length} already copied, ${missing.length} to copy (${mb(missing)} MB)`);

    if (args.has("--copy") && missing.length) {
      const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "kidsmove-"));
      let done = 0;
      try {
        await inTurns(missing, 6, async ([key, file]) => {
          try {
            await copy(key, file, dir);
            if (++done % 100 === 0) console.log(`  copied ${done}/${missing.length}`);
          } catch (error) {
            failed += 1;
            console.error(`  FAILED ${key}: ${error.name}: ${error.message}`);
          }
        });
      } finally {
        await fs.promises.rm(dir, { recursive: true, force: true });
      }
      console.log(`Copied and verified ${done} files; ${failed} failed.`);
      copies = await list(to, target.bucket);
    }

    const verified = [...originals].filter(([key, file]) => same(file, copies.get(key))).map(([key]) => key);

    if (args.has("--switch")) {
      // Only files seen identical in Google. A row for another storage is a later choice and is left alone.
      const rows = new Map((await KidsFileLocation.find().lean()).map((r) => [r._id, r]));
      const moving = verified.filter((key) => !rows.has(key));
      if (moving.length) {
        await KidsFileLocation.bulkWrite(moving.map((key) => ({
          updateOne: { filter: { _id: key }, update: { $setOnInsert: { provider: "gcs", copiedFrom: "aws" } }, upsert: true },
        })));
      }
      console.log(`Switched ${moving.length} files to Google (running servers notice within a minute).`);
    }

    const inUse = await referencedKeys();
    const onGoogle = new Set((await KidsFileLocation.find({ provider: "gcs" }).select("_id").lean()).map((r) => r._id));
    const gone = [...inUse].filter((key) => !originals.has(key) && !copies.has(key));
    console.log(`The database uses ${inUse.size} files: ${[...inUse].filter((k) => copies.has(k)).length} are in Google, ${[...inUse].filter((k) => onGoogle.has(k)).length} are read from Google.`);
    if (gone.length) console.log(`Already missing from both (not caused by this move):\n  ${gone.join("\n  ")}`);
    if (!args.size) console.log("\nNothing was changed. Run with --copy, then --switch.");
  }
} finally {
  await mongoose.disconnect();
}
process.exit(failed ? 1 : 0);
