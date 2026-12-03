/*
  MOVING THE CASES' FILES FROM ONE STORAGE TO ANOTHER (AWS S3, Google Cloud Storage, Cloudinary).

    plan     lists what would move (nothing is changed)
    run      for each file: copy it, check the copy is whole, then point the case at the new place
    rollback puts every reference back and returns files to where they were

  What "point the case at the new place" means:
    · a PDF or a picture kept in a bucket: its key never changes. A row in case_file_locations says where it is now, and
      every download, preview and email attachment follows that row.
    · a picture on Cloudinary is a public address saved on the case. It is copied to the bucket and the case's address is
      changed to the one this server serves (and the other way round for a move to Cloudinary).

  The old copy is KEPT unless the admin asked for it to go, so a server still running older code keeps working from it, and a
  rollback is always possible. A job can be stopped, can be run again after a failure (finished files are skipped) and is picked
  up by another server if the one running it stops.
*/
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { v2 as cloudinary } from "cloudinary";

import CaseFile from "../../models/caseFiles/CaseFile.js";
import CaseMigration from "../../models/caseFiles/CaseMigration.js";
import { StorageError } from "../storage/s3.js";
import { MAX_IMAGE_BYTES, imageContentType, isCloudinaryImage, mediaKeyOf, mediaUrl, uploadToCloudinary } from "./files.js";
import { clog, errorFields } from "./logger.js";
import * as storage from "./storage.js";

const MAX_ITEMS = 3000;
const CONCURRENCY = 2;
const STALE_MS = 2 * 60 * 1000; // a running job that hasn't beaten its heart for this long is taken over
const LABELS = { case: "Case file", solution: "Hints & solution" };

const fail = (message, status = 400, code = "MIGRATION_REFUSED") => new StorageError(message, status, code);

/* ---------------- what lives where ---------------- */

/** @returns {Promise<{asset,key,url,provider,label}[]>} the things a case keeps in storage */
const assetsOfCase = async (c) => {
  const out = [];
  for (const f of c.files || []) {
    if (f.source === "upload" && f.key) out.push({ asset: "pdf", key: f.key, provider: await storage.providerOf(f.key), label: LABELS[f.kind] || f.title, bytes: f.size || 0 });
  }
  for (const [i, image] of (c.images || []).entries()) {
    const key = mediaKeyOf(image.url);
    if (key) out.push({ asset: "image", key, url: image.url, provider: await storage.providerOf(key), label: `Picture ${i + 1}` });
    else if (isCloudinaryImage(image.url)) out.push({ asset: "image", url: image.url, provider: "cloudinary", label: `Picture ${i + 1}` });
    // a picture hosted anywhere else is the admin's own link, so it is left alone
  }
  return out;
};

/* How many things each storage holds now, for the admin's overview. */
export const storageCensus = async () => {
  const counts = { aws: { pdf: 0, image: 0 }, gcs: { pdf: 0, image: 0 }, cloudinary: { pdf: 0, image: 0 } };
  let external = 0;
  let links = 0;
  const cases = await CaseFile.find().select("files images").lean();
  for (const c of cases) {
    for (const a of await assetsOfCase(c)) counts[a.provider][a.asset] += 1;
    links += (c.files || []).filter((f) => f.source === "link").length;
    external += (c.images || []).filter((i) => !mediaKeyOf(i.url) && !isCloudinaryImage(i.url)).length;
  }
  return { counts, externalImages: external, linkedFiles: links };
};

/* ---------------- planning ---------------- */

const validate = ({ from, to }) => {
  if (!storage.STORAGE_PROVIDERS.includes(to)) throw fail("Choose where the files should go.");
  if (from !== "any" && !storage.STORAGE_PROVIDERS.includes(from)) throw fail("Choose where the files are now.");
  if (from === to) throw fail("The files are already there: choose a different destination.");
  storage.storeFor(to); // both ends must be set up on this server
  if (from !== "any") storage.storeFor(from);
};

export const planMigration = async ({ from = "any", to, caseIds = [], deleteSource = false, by = "" }) => {
  validate({ from, to });
  if (await CaseMigration.exists({ state: "running" })) throw fail("Another move is running. Wait for it to finish, or stop it first.", 409, "MIGRATION_RUNNING");
  const cases = await CaseFile.find(caseIds.length ? { _id: { $in: caseIds } } : {}).sort({ sortOrder: 1, createdAt: 1 }).select("title files images").lean();
  const items = [];
  let alreadyThere = 0;
  for (const c of cases) {
    for (const a of await assetsOfCase(c)) {
      if (a.provider === to) alreadyThere += 1;
      else if (from === "any" || a.provider === from) {
        items.push({ caseId: c._id, caseTitle: c.title, asset: a.asset, label: a.label, key: a.key || "", from: a.provider, to, bytes: a.bytes || 0, before: a.url ? { url: a.url } : { provider: a.provider } });
      }
    }
  }
  if (items.length > MAX_ITEMS) throw fail(`That is ${items.length} files. Move them in smaller groups (choose some cases).`);
  const job = await CaseMigration.create({ from, to, caseIds, deleteSource, by: String(by).slice(0, 80), items });
  clog.info("migration_planned", { jobId: String(job._id), from, to, items: items.length, alreadyThere, cases: cases.length, deleteSource });
  return { job, alreadyThere };
};

/* ---------------- moving one thing ---------------- */

const tempFile = () => path.join(os.tmpdir(), `case-move-${crypto.randomUUID()}`);

/* A copy through a temporary file (a PDF can be large). Throws unless the new place holds the same number of bytes. */
const copyKey = async (key, from, to, contentType) => {
  const source = storage.storeFor(from);
  const target = storage.storeFor(to);
  const head = await source.headObject(key);
  if (!head) throw fail("The file is missing from where it should be.", 404, "SOURCE_MISSING");
  const existing = await target.headObject(key).catch(() => null);
  if (existing && existing.size === head.size) return head.size; // copied by an earlier run
  const temp = tempFile();
  try {
    await source.downloadToFile(key, temp);
    const written = (await fs.promises.stat(temp)).size;
    if (written !== head.size) throw fail(`The download was incomplete (${written} of ${head.size} bytes).`, 502, "COPY_INCOMPLETE");
    await target.uploadFile(key, temp, contentType);
  } finally {
    await fs.promises.rm(temp, { force: true });
  }
  const after = await target.headObject(key);
  if (!after || after.size !== head.size) throw fail(`The new copy is not the same size (${after?.size ?? 0} of ${head.size} bytes).`, 502, "COPY_MISMATCH");
  return head.size;
};

const fetchPicture = async (url) => {
  const response = await fetch(url, { signal: AbortSignal.timeout(30_000), redirect: "follow" });
  if (!response.ok) throw fail(`The picture could not be downloaded (${response.status}).`, 502, "SOURCE_MISSING");
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length > MAX_IMAGE_BYTES * 2) throw fail("The picture is too large.", 413, "FILE_TOO_LARGE");
  return buffer;
};

const kindOf = (b) =>
  b[0] === 0xff && b[1] === 0xd8 ? "jpg" : b[0] === 0x89 && b.toString("ascii", 1, 4) === "PNG" ? "png" : b.toString("ascii", 0, 4) === "RIFF" ? "webp" : "";

const cloudinaryIdOf = (url) => /\/upload\/(?:[^/]+\/)*?(?:v\d+\/)?(.+?)\.[a-z0-9]+$/i.exec(String(url).split("?")[0])?.[1] || "";

const repoint = async (caseId, from, to) => {
  const { modifiedCount } = await CaseFile.updateOne({ _id: caseId, "images.url": from }, { $set: { "images.$.url": to } });
  if (!modifiedCount) throw fail("The picture was changed on the case while it was moving. Run the move again.", 409, "CASE_CHANGED");
};

const moveOne = async (item, { deleteSource }) => {
  const { key, from, to } = item;
  // A picture hosted by Cloudinary has no key: it is a public address on the case.
  if (item.asset === "image" && !key) {
    const url = item.before.url;
    const buffer = await fetchPicture(url);
    const kind = kindOf(buffer);
    if (!kind) throw fail("That file isn't a JPEG, PNG or WebP picture.", 400, "INVALID_FILE_TYPE");
    const name = `${crypto.randomUUID()}.${kind}`;
    const newKey = `${storage.MEDIA_FOLDER()}${name}`;
    await storage.uploadBuffer(newKey, buffer, imageContentType(name), { provider: to });
    const head = await storage.storeFor(to).headObject(newKey);
    if (!head || head.size !== buffer.length) throw fail("The new copy is not the same size.", 502, "COPY_MISMATCH");
    await storage.setLocation(newKey, to);
    await repoint(item.caseId, url, mediaUrl(name));
    if (deleteSource) await cloudinary.uploader.destroy(cloudinaryIdOf(url), { resource_type: "image", invalidate: true }).catch(() => {});
    return { bytes: buffer.length, after: { key: newKey, url: mediaUrl(name) } };
  }

  // A picture of ours moving TO Cloudinary: it becomes a public Cloudinary picture and its address changes.
  if (item.asset === "image" && to === "cloudinary") {
    const buffer = await storage.getObjectBuffer(key, MAX_IMAGE_BYTES * 2);
    const url = await uploadToCloudinary(buffer);
    await repoint(item.caseId, item.before.url, url);
    if (deleteSource) await storage.deleteObject(key).catch(() => {});
    return { bytes: buffer.length, after: { url } };
  }

  // A PDF, or a picture moving between buckets: same key, new place.
  const bytes = await copyKey(key, from, to, item.asset === "pdf" ? "application/pdf" : imageContentType(key));
  await storage.setLocation(key, to, deleteSource ? null : from);
  if (deleteSource) await storage.storeFor(from).deleteObject(key).catch((error) => clog.warn("migration_source_not_deleted", { key, from, ...errorFields(error) }));
  return { bytes, after: { key } };
};

/* ---------------- running a job ---------------- */

const setItem = (jobId, itemId, set) => CaseMigration.updateOne({ _id: jobId }, { $set: Object.fromEntries(Object.entries(set).map(([k, v]) => [`items.$[i].${k}`, v])) }, { arrayFilters: [{ "i._id": itemId }] });

const running = new Set(); // jobs this process is working on

const claim = (id) =>
  CaseMigration.findOneAndUpdate(
    { _id: id, $or: [{ state: { $in: ["planned", "failed", "cancelled"] } }, { state: "running", heartbeatAt: { $lt: new Date(Date.now() - STALE_MS) } }] },
    { $set: { state: "running", heartbeatAt: new Date(), startedAt: new Date(), finishedAt: null } },
    { new: true }
  );

const work = async (id) => {
  running.add(String(id));
  const job = await CaseMigration.findById(id).lean();
  const todo = job.items.filter((i) => i.state === "todo");
  clog.info("migration_started", { jobId: String(id), from: job.from, to: job.to, items: todo.length });
  let stopped = false;
  let next = 0;
  let moved = 0;
  let failed = 0;

  const worker = async () => {
    while (!stopped) {
      const item = todo[next++];
      if (!item) return;
      const now = await CaseMigration.findOneAndUpdate({ _id: id }, { $set: { heartbeatAt: new Date() } }, { new: true }).select("state").lean();
      if (now?.state !== "running") { stopped = true; return; } // stopped by an admin
      const started = Date.now();
      try {
        const done = await moveOne(item, { deleteSource: job.deleteSource });
        await setItem(id, item._id, { state: "done", error: "", bytes: done.bytes, after: done.after, doneAt: new Date() });
        moved += 1;
        clog.info("migration_item_done", { jobId: String(id), asset: item.asset, key: item.key || undefined, from: item.from, to: item.to, bytes: done.bytes, ms: Date.now() - started });
      } catch (error) {
        failed += 1;
        await setItem(id, item._id, { state: "failed", error: String(error.message).slice(0, 300) });
        clog.error("migration_item_failed", { jobId: String(id), asset: item.asset, key: item.key || undefined, from: item.from, to: item.to, ...errorFields(error) });
      }
    }
  };

  try {
    await Promise.all(Array.from({ length: CONCURRENCY }, worker));
    const after = await CaseMigration.findById(id).select("state items.state").lean();
    if (after.state === "running") {
      const bad = after.items.filter((i) => i.state === "failed").length;
      await CaseMigration.updateOne({ _id: id, state: "running" }, { $set: { state: bad ? "failed" : "done", finishedAt: new Date() } });
      clog[bad ? "warn" : "info"]("migration_finished", { jobId: String(id), moved, failed: bad });
    } else clog.warn("migration_stopped", { jobId: String(id), state: after.state, moved, failed });
  } catch (error) {
    clog.error("migration_crashed", { jobId: String(id), ...errorFields(error) });
    await CaseMigration.updateOne({ _id: id, state: "running" }, { $set: { state: "failed", finishedAt: new Date(), note: String(error.message).slice(0, 300) } });
  } finally {
    running.delete(String(id));
  }
};

/** Starts (or restarts after a failure) a planned job. Returns at once; the work continues in the background. */
export const startMigration = async (id) => {
  if (await CaseMigration.exists({ state: "running", _id: { $ne: id }, heartbeatAt: { $gt: new Date(Date.now() - STALE_MS) } })) throw fail("Another move is running. Wait for it to finish, or stop it first.", 409, "MIGRATION_RUNNING");
  validate(await CaseMigration.findById(id).select("from to").lean() || {});
  // Files that failed before get another try; finished ones are skipped.
  await CaseMigration.updateOne({ _id: id }, { $set: { "items.$[i].state": "todo" } }, { arrayFilters: [{ "i.state": "failed" }] });
  const job = await claim(id);
  if (!job) throw fail("This move can't be started now.", 409, "MIGRATION_STATE");
  void work(id);
  return job;
};

export const stopMigration = async (id) => {
  const job = await CaseMigration.findOneAndUpdate({ _id: id, state: "running" }, { $set: { state: "cancelled", finishedAt: new Date() } }, { new: true });
  if (!job) throw fail("This move isn't running.", 409, "MIGRATION_STATE");
  clog.warn("migration_cancelled", { jobId: String(id) });
  return job;
};

/** Another server stopped halfway: carry on from where it left off. Called by the background sweep. */
export const resumeMigrations = async () => {
  const stale = await CaseMigration.find({ state: "running", heartbeatAt: { $lt: new Date(Date.now() - STALE_MS) } }).select("_id").lean();
  for (const { _id } of stale) {
    if (running.has(String(_id))) continue;
    const job = await claim(_id);
    if (job) { clog.warn("migration_resumed", { jobId: String(_id) }); void work(_id); }
  }
};

/* ---------------- undoing ---------------- */

/** Puts every finished item back where it was. Safe to run twice. */
export const rollbackMigration = async (id) => {
  const job = await CaseMigration.findById(id);
  if (!job) throw fail("Move not found.", 404);
  if (job.state === "running") throw fail("Stop the move before undoing it.", 409, "MIGRATION_STATE");
  let undone = 0;
  const problems = [];
  for (const item of job.items) {
    if (item.state !== "done") continue;
    try {
      if (item.asset === "image" && item.after?.url) {
        // the picture's old address comes back; if its old file was removed, it is restored from the new one
        if (item.from === "cloudinary") {
          const head = await fetch(item.before.url, { method: "HEAD" }).catch(() => null);
          if (!head?.ok) throw fail("The old Cloudinary picture is gone, so it can't be put back.", 409, "SOURCE_MISSING");
        } else if (!(await storage.storeFor(item.from).headObject(item.key).catch(() => null))) {
          await storage.uploadBuffer(item.key, await fetchPicture(item.after.url), imageContentType(item.key), { provider: item.from });
        }
        await repoint(item.caseId, item.after.url, item.before.url);
      } else {
        const have = await storage.storeFor(item.from).headObject(item.key).catch(() => null);
        if (!have) await copyKey(item.key, item.to, item.from, item.asset === "pdf" ? "application/pdf" : imageContentType(item.key));
        await storage.setLocation(item.key, item.from);
      }
      item.state = "undone";
      undone += 1;
    } catch (error) {
      problems.push(`${item.label}: ${error.message}`);
      clog.error("migration_undo_failed", { jobId: String(id), key: item.key || undefined, ...errorFields(error) });
    }
  }
  job.state = problems.length ? job.state : "rolled_back";
  job.note = problems.length ? `Could not undo: ${problems.slice(0, 3).join("; ")}` : "";
  await job.save();
  clog.info("migration_rolled_back", { jobId: String(id), undone, problems: problems.length });
  return { job, undone, problems };
};

export const migrationSummary = (job) => {
  const by = (s) => job.items.filter((i) => i.state === s).length;
  return {
    id: String(job._id), from: job.from, to: job.to, state: job.state, deleteSource: job.deleteSource, by: job.by, note: job.note,
    total: job.items.length, done: by("done"), failed: by("failed"), todo: by("todo"), undone: by("undone"),
    bytes: job.items.filter((i) => i.state === "done").reduce((n, i) => n + (i.bytes || 0), 0),
    caseCount: new Set(job.items.map((i) => String(i.caseId))).size,
    createdAt: job.createdAt, startedAt: job.startedAt, finishedAt: job.finishedAt,
  };
};
