/*
  Converts queued videos, one at a time per server. The job lives in MongoDB, so a restart or a second
  server never loses it or does it twice: a job whose lock has run out is simply picked up again.

  Cloud Run note: this runs after the request has been answered, so the service needs
  "CPU always allocated" (and an instance kept running) or conversion will crawl or stall.
  KIDS_VIDEO_WORKER_ENABLED=false turns the worker off on a server.
*/
import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import sharp from "sharp";

import { VIDEO } from "../../../config/kidsCatalog.js";
import KidsVideo from "../../../models/kids/KidsVideo.js";
import { deleteObject, downloadToFile, uploadBuffer, uploadFile } from "../storage/index.js";
import { BadVideo, encodeLevel, inputArgs, ladderFor, probe, readSegments, runFfmpeg } from "./ffmpeg.js";

const LOCK_MS = 5 * 60_000;
const HEARTBEAT_MS = 60_000;

class LostJob extends Error {} // deleted, or taken over by another server

export const removeKeys = async (keys) => {
  for (const key of keys) {
    await deleteObject(key).catch((error) => console.error("[kids video] cleanup failed:", key, error.message));
  }
};

const pool = async (items, size, work) => {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) await work(items[next++]);
  }));
};

const claim = () =>
  KidsVideo.findOneAndUpdate(
    {
      tries: { $lt: VIDEO.maxTries },
      $or: [{ status: "queued" }, { status: "processing", "lock.until": { $lt: new Date() } }],
    },
    {
      $set: { status: "processing", progress: 1, error: "", lock: { token: crypto.randomUUID(), until: new Date(Date.now() + LOCK_MS) } },
      $inc: { tries: 1 },
    },
    { new: true, sort: { createdAt: 1 } }
  );

const convert = async (video) => {
  const mine = { _id: video._id, "lock.token": video.lock.token };
  const update = async (fields) => {
    const result = await KidsVideo.updateOne(mine, { $set: { ...fields, "lock.until": new Date(Date.now() + LOCK_MS) } });
    if (!result.matchedCount) throw new LostJob();
  };

  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "kidsvideo-"));
  const made = [];
  const heartbeat = setInterval(() => update({}).catch(() => {}), HEARTBEAT_MS);
  // A fresh folder per run, so a retry never mixes pieces with an earlier attempt.
  const base = `${video.sourceKey}.hls/${crypto.randomUUID().slice(0, 8)}`;

  try {
    const source = path.join(dir, "source");
    await downloadToFile(video.sourceKey, source);
    const input = await inputArgs(source);
    const info = await probe(input);
    await update({ duration: info.duration, width: info.width, height: info.height, progress: 5 });

    const levels = ladderFor(info);
    const renditions = [];
    for (const [index, level] of levels.entries()) {
      const out = path.join(dir, level.name);
      await fs.mkdir(out);
      await encodeLevel(input, out, level, info.hasAudio);
      const segments = await readSegments(path.join(out, "index.m3u8"));
      if (!segments.length) throw new BadVideo("The video could not be converted.");

      const folder = `${base}/${level.name}`;
      let peak = 0;
      let bytes = 0;
      await pool(segments, 4, async (segment) => {
        const file = path.join(out, segment.file);
        const key = `${folder}/${segment.file}`;
        made.push(key);
        const size = await uploadFile(key, file, "video/mp2t", { like: video.sourceKey });
        bytes += size;
        peak = Math.max(peak, (size * 8) / Math.max(segment.duration, 1));
      });
      const seconds = segments.reduce((total, s) => total + s.duration, 0);
      renditions.push({
        name: level.name, width: level.width, height: level.height, folder, segments,
        bandwidth: Math.ceil(peak), averageBandwidth: Math.ceil((bytes * 8) / seconds),
      });
      await fs.rm(out, { recursive: true, force: true }); // frees disk before the next level
      await update({ progress: 5 + Math.round(((index + 1) / levels.length) * 90) });
    }

    const frame = path.join(dir, "poster.png");
    await runFfmpeg(["-ss", String(Math.min(1, info.duration / 2)), ...input, "-frames:v", "1", frame], { timeoutMs: 120_000 });
    const image = await sharp(frame).resize({ width: 1280, height: 1280, fit: "inside", withoutEnlargement: true }).webp({ quality: 80 }).toBuffer({ resolveWithObject: true });
    const tiny = await sharp(image.data).resize({ width: 24 }).webp({ quality: 40 }).toBuffer();
    const posterKey = `${base}/poster.webp`;
    made.push(posterKey);
    await uploadBuffer(posterKey, image.data, "image/webp", { like: video.sourceKey });

    const previous = video.outputKeys || [];
    await update({
      status: "ready", progress: 100, renditions, outputKeys: made,
      poster: { key: posterKey, width: image.info.width, height: image.info.height, placeholder: `data:image/webp;base64,${tiny.toString("base64")}` },
    });
    await removeKeys(previous);
  } catch (error) {
    await removeKeys(made);
    if (error instanceof LostJob) return;

    const permanent = error instanceof BadVideo;
    console.error(`[kids video] ${video._id} failed:`, String(error.message).slice(0, 500));
    await KidsVideo.updateOne(mine, {
      $set: {
        status: permanent || video.tries >= VIDEO.maxTries ? "failed" : "queued",
        error: permanent ? error.message : "Conversion failed. It will be tried again, or press Retry.",
        progress: 0,
        "lock.until": new Date(0),
      },
    });
  } finally {
    clearInterval(heartbeat);
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
};

let working = null;

/* Converts everything waiting. Safe to call any time; only one loop runs per server. */
export const processQueuedVideos = () => {
  working ||= (async () => {
    // A job that died on its last try (server killed) would otherwise show "processing" for ever.
    await KidsVideo.updateMany(
      { status: "processing", "lock.until": { $lt: new Date() }, tries: { $gte: VIDEO.maxTries } },
      { $set: { status: "failed", error: "Conversion stopped unexpectedly. Press Retry." } }
    );
    for (let video = await claim(); video; video = await claim()) await convert(video);
  })()
    .catch((error) => console.error("[kids video] worker:", error.message))
    .finally(() => { working = null; });
  return working;
};

const enabled = () => process.env.KIDS_VIDEO_WORKER_ENABLED !== "false";

export const kickVideoWorker = () => { if (enabled()) processQueuedVideos(); };

export const startKidsVideoWorker = () => {
  if (!enabled()) return;
  setTimeout(kickVideoWorker, 15_000).unref();
  setInterval(kickVideoWorker, 60_000).unref();
};
