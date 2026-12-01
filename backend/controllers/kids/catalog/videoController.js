/*
  Video library.
    1. POST /videos                  -> part links (the file is sent in 8 MB parts, straight to the bucket)
    2. GET  /videos/:id/upload       -> resume: which parts S3 has, fresh links for the rest
    3. POST /videos/:id/complete     -> checks the parts, joins them, queues conversion
    4. GET  /videos/:id              -> status and progress until "ready"
*/
import crypto from "node:crypto";
import path from "node:path";

import { KIDS } from "../../../config/kids.js";
import { VIDEO } from "../../../config/kidsCatalog.js";
import KidsBook from "../../../models/kids/KidsBook.js";
import KidsBundle from "../../../models/kids/KidsBundle.js";
import KidsProduct from "../../../models/kids/KidsProduct.js";
import KidsVideo from "../../../models/kids/KidsVideo.js";
import { KidsError, handle } from "../../../services/kids/errors.js";
import {
  abortMultipartUpload, completeMultipartUpload, createMultipartUpload, headObject, keyPrefix, listParts, presignParts,
} from "../../../services/kids/storage/index.js";
import { escapeRegex } from "../../../services/kids/catalog/common.js";
import { videoView } from "../../../services/kids/video/playback.js";
import { kickVideoWorker, removeKeys } from "../../../services/kids/video/processor.js";
import { createVideoSchema, updateVideoSchema, listVideosSchema } from "./schemas.js";

const find = async (id) => {
  const video = await KidsVideo.findById(id);
  if (!video) throw new KidsError(404, "NOT_FOUND", "Video not found.");
  return video;
};

const usageOf = async (videoId) => {
  const filter = { "media.videos.video": videoId }; // trash included: restoring must not bring back a broken video
  const [books, bundles, products] = await Promise.all([
    KidsBook.find(filter).select("title status"),
    KidsBundle.find(filter).select("title status"),
    KidsProduct.find(filter).select("title status"),
  ]);
  const line = (type) => (d) => ({ type, id: String(d._id), title: d.title, status: d.status });
  return [...books.map(line("book")), ...bundles.map(line("bundle")), ...products.map(line("product"))];
};

const allPartNumbers = (count) => Array.from({ length: count }, (_, i) => i + 1);
const expectedSize = (video, number) =>
  number < video.upload.partCount ? video.upload.partSize : video.size - video.upload.partSize * (video.upload.partCount - 1);

export const createVideo = handle(async (req, res) => {
  const { fileName, contentType, size, title } = createVideoSchema.parse(req.body);

  const extension = VIDEO.types[contentType];
  if (!extension) throw new KidsError(400, "INVALID_FILE_TYPE", "Upload an MP4, MOV or WebM video.");
  if (size > VIDEO.maxBytes) {
    throw new KidsError(413, "FILE_TOO_LARGE", `Videos can be ${Math.round(VIDEO.maxBytes / 1048576)} MB at most.`);
  }

  const base = path.parse(fileName).name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "video";
  const sourceKey = [keyPrefix(), KIDS.slug, "catalog", "video", `${crypto.randomUUID()}-${base}${extension}`].filter(Boolean).join("/");

  const partSize = VIDEO.partSize;
  const partCount = Math.ceil(size / partSize);
  const uploadId = await createMultipartUpload(sourceKey, contentType);

  const video = await KidsVideo.create({
    title: title || "", fileName, contentType, size, sourceKey,
    upload: { uploadId, partSize, partCount }, createdBy: req.kidsUser._id,
  });

  res.status(201).json({
    success: true,
    video: await videoView(video),
    upload: {
      partSize, partCount, expiresIn: VIDEO.partUrlSeconds,
      parts: await presignParts(sourceKey, uploadId, allPartNumbers(partCount), VIDEO.partUrlSeconds),
    },
  });
});

const uploadingOnly = (video) => {
  if (video.status !== "uploading") throw new KidsError(409, "INVALID_STATE", "This video has already been uploaded.");
};

/* Resume after a dropped connection, a closed tab, or expired links. */
export const getVideoUpload = handle(async (req, res) => {
  const video = await find(req.params.id);
  uploadingOnly(video);
  const { uploadId, partSize, partCount } = video.upload;

  const stored = (await listParts(video.sourceKey, uploadId)).filter((p) => p.size === expectedSize(video, p.partNumber));
  const have = new Set(stored.map((p) => p.partNumber));
  const missing = allPartNumbers(partCount).filter((n) => !have.has(n));

  res.json({
    success: true,
    upload: {
      partSize, partCount, expiresIn: VIDEO.partUrlSeconds,
      uploadedParts: [...have],
      parts: await presignParts(video.sourceKey, uploadId, missing, VIDEO.partUrlSeconds), // only what is left to send
    },
  });
});

export const completeVideo = handle(async (req, res) => {
  const video = await find(req.params.id);

  // Pressing it twice (or retrying after a lost answer) is fine.
  if (video.status === "uploading") {
    const { uploadId, partCount } = video.upload;
    // S3's own list is used, so the browser never has to be believed (or even read ETags).
    const parts = await listParts(video.sourceKey, uploadId);
    const byNumber = new Map(parts.map((p) => [p.partNumber, p]));
    const missing = allPartNumbers(partCount).filter((n) => byNumber.get(n)?.size !== expectedSize(video, n));
    if (missing.length || parts.length !== partCount) {
      throw new KidsError(409, "UPLOAD_INCOMPLETE", "Some parts have not arrived. Resume the upload.", { missingParts: missing });
    }

    await completeMultipartUpload(video.sourceKey, uploadId, [...parts].sort((a, b) => a.partNumber - b.partNumber));
    const object = await headObject(video.sourceKey);
    if (object?.size !== video.size) {
      await removeKeys([video.sourceKey]);
      await KidsVideo.deleteOne({ _id: video._id });
      throw new KidsError(400, "UPLOAD_MISMATCH", "The uploaded file does not match. Please upload it again.");
    }

    await KidsVideo.updateOne({ _id: video._id, status: "uploading" }, { $set: { status: "queued" }, $unset: { "upload.uploadId": 1 } });
    kickVideoWorker();
  }

  res.json({ success: true, message: "Upload complete. The video is being prepared.", video: await videoView(await find(video._id)) });
});

export const listVideos = handle(async (req, res) => {
  const { status, search, page, limit } = listVideosSchema.parse(req.query);
  const filter = { ...(status && { status }) };
  if (search) {
    const pattern = new RegExp(escapeRegex(search), "i");
    filter.$or = [{ title: pattern }, { fileName: pattern }];
  }
  const [videos, total] = await Promise.all([
    KidsVideo.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit),
    KidsVideo.countDocuments(filter),
  ]);
  res.json({ success: true, videos: await Promise.all(videos.map(videoView)), total, page, pages: Math.ceil(total / limit) });
});

export const getVideo = handle(async (req, res) => {
  const video = await find(req.params.id);
  res.json({ success: true, video: await videoView(video), usedIn: await usageOf(video._id) });
});

export const updateVideo = handle(async (req, res) => {
  const { title } = updateVideoSchema.parse(req.body);
  const video = await find(req.params.id);
  video.title = title;
  await video.save();
  res.json({ success: true, video: await videoView(video) });
});

export const retryVideo = handle(async (req, res) => {
  const video = await KidsVideo.findOneAndUpdate(
    { _id: req.params.id, status: "failed" },
    { $set: { status: "queued", tries: 0, progress: 0, error: "" } },
    { new: true }
  );
  if (!video) throw new KidsError(409, "INVALID_STATE", "Only a failed video can be retried.");
  kickVideoWorker();
  res.json({ success: true, video: await videoView(video) });
});

export const deleteVideo = handle(async (req, res) => {
  const video = await find(req.params.id);
  const usedIn = await usageOf(video._id);
  if (usedIn.length) {
    throw new KidsError(409, "VIDEO_IN_USE", "Remove this video from these books and bundles first.", { usedIn });
  }

  if (video.status === "uploading") {
    await abortMultipartUpload(video.sourceKey, video.upload.uploadId).catch((e) => console.error("[kids video] abort:", e.message));
  }
  await KidsVideo.deleteOne({ _id: video._id }); // a conversion in progress notices and cleans up after itself
  await removeKeys([video.sourceKey, ...video.outputKeys]);
  res.json({ success: true, message: "Video deleted." });
});
