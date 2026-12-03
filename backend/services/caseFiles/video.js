/*
  VIDEOS FOR THE /cases ROW. An upload is turned into HLS (what Instagram, YouTube and Netflix use):
    master.m3u8            the manifest: lists the qualities, the player picks one for the connection
    v360|v540|v720/index.m3u8 + seg_000.ts ...   4-second pieces, so playback starts after the first piece only
  Everything is stored through services/caseFiles/storage.js, so it follows the admin's storage choice.
  One video is processed at a time; the upload request returns at once and the video turns "ready" when done.
*/
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import ffmpegPath from "ffmpeg-static";
import CaseVideo from "../../models/caseFiles/CaseVideo.js";
import * as store from "./storage.js";
import { uploadCaseImage } from "./files.js";
import { clog, errorFields } from "./logger.js";

export const VIDEO_FOLDER = (id) => `${[store.keyPrefix(), "case-files", "video", String(id)].filter(Boolean).join("/")}/`;
export const MAX_VIDEO_BYTES = 500 * 1024 * 1024;

const LADDER = [
  { name: "v360", short: 360, bitrate: 800_000 },
  { name: "v540", short: 540, bitrate: 1_600_000 },
  { name: "v720", short: 720, bitrate: 3_000_000 },
];
const AUDIO_BITRATE = 96_000;

const run = (args, { loose = false } = {}) =>
  new Promise((resolve, reject) => {
    const child = spawn(ffmpegPath, ["-hide_banner", "-y", ...args], { stdio: ["ignore", "ignore", "pipe"] });
    let log = "";
    child.stderr.on("data", (d) => (log = (log + d).slice(-20_000)));
    child.on("error", reject);
    child.on("close", (code) => (code === 0 || loose ? resolve(log) : reject(new Error(`ffmpeg exited ${code}: ${log.slice(-600)}`))));
  });

/* ffmpeg prints the facts of a file when run without an output. */
const probe = async (file) => {
  const log = await run(["-i", file, "-t", "0.1", "-f", "null", "-"], { loose: true });
  const dur = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(log);
  const dim = /Video:.*?,\s*(\d{2,5})x(\d{2,5})/.exec(log);
  if (!dur || !dim) throw new Error("This doesn't look like a video file.");
  const rotated = /rotate\s*:\s*(90|270)|displaymatrix: rotation of (-?90|-?270)/.test(log);
  const [w, h] = [Number(dim[1]), Number(dim[2])];
  return {
    durationSec: Math.round((Number(dur[1]) * 3600 + Number(dur[2]) * 60 + Number(dur[3])) * 10) / 10,
    width: rotated ? h : w,
    height: rotated ? w : h,
    hasAudio: /Stream #\d+:\d+.*Audio:/.test(log),
  };
};

const CONTENT_TYPES = { ".m3u8": "application/vnd.apple.mpegurl", ".ts": "video/mp2t" };

/* Runs one at a time: transcoding is CPU heavy. */
let queue = Promise.resolve();
export const enqueueTranscode = (job) => {
  queue = queue.then(job, job);
  return queue;
};

export const transcode = async ({ id, sourcePath, coverBuffer }) => {
  const work = await fs.mkdtemp(path.join(os.tmpdir(), "cfvid-"));
  const stored = [];
  try {
    const info = await probe(sourcePath);
    const portrait = info.height >= info.width;
    const sourceShort = Math.min(info.width, info.height);
    let steps = LADDER.filter((r) => r.short <= sourceShort + 8);
    if (!steps.length) steps = [{ ...LADDER[0], short: sourceShort - (sourceShort % 2) }];

    for (const step of steps) {
      const dir = path.join(work, step.name);
      await fs.mkdir(dir);
      const scale = portrait ? `scale=${step.short}:-2` : `scale=-2:${step.short}`;
      await run([
        "-i", sourcePath, "-map", "0:v:0", ...(info.hasAudio ? ["-map", "0:a:0"] : []),
        "-vf", `${scale},format=yuv420p`,
        "-c:v", "libx264", "-preset", "veryfast", "-profile:v", "main",
        "-b:v", String(step.bitrate), "-maxrate", String(Math.round(step.bitrate * 1.1)), "-bufsize", String(step.bitrate * 2),
        "-force_key_frames", "expr:gte(t,n_forced*4)", "-sc_threshold", "0",
        ...(info.hasAudio ? ["-c:a", "aac", "-b:a", String(AUDIO_BITRATE), "-ac", "2"] : ["-an"]),
        "-f", "hls", "-hls_time", "4", "-hls_playlist_type", "vod", "-hls_flags", "independent_segments",
        "-hls_segment_filename", path.join(dir, "seg_%03d.ts"), path.join(dir, "index.m3u8"),
      ]);
    }

    const outW = (s) => (portrait ? s.short : Math.round((s.short * info.width) / info.height / 2) * 2);
    const outH = (s) => (portrait ? Math.round((s.short * info.height) / info.width / 2) * 2 : s.short);
    const master = ["#EXTM3U", "#EXT-X-VERSION:3", "#EXT-X-INDEPENDENT-SEGMENTS"];
    for (const s of steps) {
      master.push(`#EXT-X-STREAM-INF:BANDWIDTH=${s.bitrate + (info.hasAudio ? AUDIO_BITRATE : 0)},RESOLUTION=${outW(s)}x${outH(s)},CODECS="avc1.4d401f${info.hasAudio ? ",mp4a.40.2" : ""}"`, `${s.name}/index.m3u8`);
    }
    await fs.writeFile(path.join(work, "master.m3u8"), master.join("\n") + "\n");

    // a cover picture: the admin's, or a frame from the video
    let cover = coverBuffer;
    if (!cover?.length) {
      const frame = path.join(work, "frame.jpg");
      await run(["-ss", String(Math.min(1, info.durationSec / 2)), "-i", sourcePath, "-frames:v", "1", "-q:v", "3", frame]);
      cover = await fs.readFile(frame);
    }
    const coverUrl = await uploadCaseImage(cover);

    // upload everything, a few files at a time
    const rels = ["master.m3u8"];
    for (const s of steps) {
      for (const name of await fs.readdir(path.join(work, s.name))) rels.push(`${s.name}/${name}`);
    }
    const folder = VIDEO_FOLDER(id);
    let next = 0;
    const worker = async () => {
      while (next < rels.length) {
        const rel = rels[next++];
        const key = folder + rel;
        await store.uploadBuffer(key, await fs.readFile(path.join(work, rel)), CONTENT_TYPES[path.extname(rel)] || "application/octet-stream");
        stored.push(key);
      }
    };
    await Promise.all(Array.from({ length: 6 }, worker));

    await CaseVideo.updateOne(
      { _id: id },
      { $set: { status: "ready", error: "", coverUrl, durationSec: info.durationSec, width: info.width, height: info.height, files: stored, renditions: steps.map((s) => ({ name: s.name, height: s.short, bandwidth: s.bitrate })) } }
    );
    clog.info("video_ready", { id: String(id), files: stored.length, durationSec: info.durationSec });
  } catch (error) {
    clog.error("video_failed", { id: String(id), ...errorFields(error) });
    await Promise.allSettled(stored.map((k) => store.deleteObject(k)));
    await CaseVideo.updateOne({ _id: id }, { $set: { status: "failed", error: String(error.message || error).slice(0, 300) } });
  } finally {
    await fs.rm(work, { recursive: true, force: true }).catch(() => {});
    await fs.rm(sourcePath, { force: true }).catch(() => {});
  }
};

export const deleteVideoFiles = async (video) => {
  await Promise.allSettled((video.files || []).map((k) => store.deleteObject(k)));
};
