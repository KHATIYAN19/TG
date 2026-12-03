import CaseVideo from "../../models/caseFiles/CaseVideo.js";
import * as store from "../../services/caseFiles/storage.js";
import { VIDEO_FOLDER, enqueueTranscode, transcode, deleteVideoFiles } from "../../services/caseFiles/video.js";
import { clog, errorFields } from "../../services/caseFiles/logger.js";
import { imageKind } from "../../services/caseFiles/files.js";
import fs from "node:fs/promises";

const fail = (res, status, message) => res.status(status).json({ success: false, message });
const STALE_MS = 60 * 60 * 1000;

const manifestUrl = (req, id) => `${req.protocol}://${req.get("host")}/api/case-files/videos/${id}/file/master.m3u8`;
const view = (v) => ({ id: String(v._id), title: v.title, coverUrl: v.coverUrl, status: v.status, error: v.error, published: v.published, sortOrder: v.sortOrder, durationSec: v.durationSec, width: v.width, height: v.height, createdAt: v.createdAt });

/* ---------------- public ---------------- */

export const listPublic = async (req, res) => {
  const rows = await CaseVideo.find({ status: "ready", published: true }).sort({ sortOrder: 1, createdAt: -1 }).limit(30).lean();
  res.set("Cache-Control", "public, max-age=60, stale-while-revalidate=300");
  res.json({ success: true, data: rows.map((v) => ({ id: String(v._id), title: v.title, coverUrl: v.coverUrl, durationSec: v.durationSec, width: v.width, height: v.height, src: `/api/case-files/videos/${v._id}/file/master.m3u8` })) });
};

/* master.m3u8, v540/index.m3u8, v540/seg_003.ts: only these shapes, only inside this video's folder. */
export const videoFile = async (req, res) => {
  const { id, dir, name } = req.params;
  const rel = dir ? `${dir}/${name}` : name;
  if (!/^[a-f0-9]{24}$/.test(id) || !/^(master\.m3u8|v\d{3}\/(index\.m3u8|seg_\d{3,5}\.ts))$/.test(rel)) return res.status(404).end();
  const playlist = rel.endsWith(".m3u8");
  try {
    const body = await store.getObjectStream(VIDEO_FOLDER(id) + rel);
    res.set({
      "Content-Type": playlist ? "application/vnd.apple.mpegurl" : "video/mp2t",
      // the files of a finished video never change
      "Cache-Control": playlist ? "public, max-age=300" : "public, max-age=31536000, immutable",
      "Cross-Origin-Resource-Policy": "cross-origin",
      "X-Content-Type-Options": "nosniff",
    });
    body.on("error", () => res.destroy());
    return body.pipe(res);
  } catch (error) {
    if (error?.status === 404 || error?.name === "NoSuchKey" || error?.$metadata?.httpStatusCode === 404) return res.status(404).end();
    clog.error("video_file_failed", { id, rel, ...errorFields(error) });
    return res.status(502).end();
  }
};

/* ---------------- admin ---------------- */

export const listAdmin = async (req, res) => {
  await CaseVideo.updateMany({ status: "processing", createdAt: { $lt: new Date(Date.now() - STALE_MS) } }, { $set: { status: "failed", error: "Processing was interrupted. Delete it and upload again." } });
  const rows = await CaseVideo.find({}).sort({ sortOrder: 1, createdAt: -1 }).lean();
  res.json({ success: true, data: rows.map(view) });
};

export const uploadVideo = async (req, res) => {
  const video = req.files?.video?.[0];
  const cover = req.files?.cover?.[0];
  const drop = () => Promise.allSettled([video && fs.rm(video.path, { force: true }), cover && fs.rm(cover.path, { force: true })]);
  try {
    const title = String(req.body?.title || "").trim();
    if (!video) return void (await drop(), fail(res, 400, "Choose a video file."));
    if (!title) return void (await drop(), fail(res, 400, "Give the video a title."));
    let coverBuffer = null;
    if (cover) {
      coverBuffer = await fs.readFile(cover.path);
      if (!imageKind(coverBuffer)) return void (await drop(), fail(res, 400, "The cover must be a JPEG, PNG or WebP picture."));
    }
    const last = await CaseVideo.findOne({}).sort({ sortOrder: -1 }).select("sortOrder").lean();
    const row = await CaseVideo.create({ title, sortOrder: (last?.sortOrder ?? -1) + 1 });
    if (cover) await fs.rm(cover.path, { force: true });
    enqueueTranscode(() => transcode({ id: row._id, sourcePath: video.path, coverBuffer })); // returns at once
    return res.status(202).json({ success: true, data: view(row) });
  } catch (error) {
    await drop();
    clog.error("video_upload_failed", errorFields(error));
    return fail(res, 500, "The video couldn't be saved. Please try again.");
  }
};

export const updateVideo = async (req, res) => {
  const patch = {};
  if (typeof req.body.title === "string" && req.body.title.trim()) patch.title = req.body.title.trim().slice(0, 120);
  if (typeof req.body.published === "boolean") patch.published = req.body.published;
  if (Number.isFinite(Number(req.body.sortOrder))) patch.sortOrder = Number(req.body.sortOrder);
  const row = await CaseVideo.findByIdAndUpdate(req.params.id, { $set: patch }, { new: true }).lean();
  return row ? res.json({ success: true, data: view(row) }) : fail(res, 404, "That video no longer exists.");
};

export const deleteVideo = async (req, res) => {
  const row = await CaseVideo.findByIdAndDelete(req.params.id).lean();
  if (!row) return fail(res, 404, "That video no longer exists.");
  await deleteVideoFiles(row);
  return res.json({ success: true });
};

/* The admin's order: ids from first to last. Writes a clean 0..n-1 sequence. */
export const reorderVideos = async (req, res) => {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(String).filter((id) => /^[a-f0-9]{24}$/.test(id)) : [];
  if (!ids.length || new Set(ids).size !== ids.length) return fail(res, 400, "Send each video once.");
  await CaseVideo.bulkWrite(ids.map((id, i) => ({ updateOne: { filter: { _id: id }, update: { $set: { sortOrder: i } } } })));
  return res.json({ success: true });
};
