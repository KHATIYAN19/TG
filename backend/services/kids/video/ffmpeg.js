/* Thin, defensive wrapper around ffmpeg for admin-uploaded videos. */
import { spawn } from "node:child_process";
import fs from "node:fs/promises";

import ffmpegPath from "ffmpeg-static";

import { VIDEO } from "../../../config/kidsCatalog.js";

/* A file that will never convert (not retried). */
export class BadVideo extends Error {}

export const runFfmpeg = (args, { timeoutMs = 30 * 60_000, cwd } = {}) =>
  new Promise((resolve, reject) => {
    const child = spawn(ffmpegPath, ["-hide_banner", "-nostdin", "-y", ...args], { cwd, stdio: ["ignore", "ignore", "pipe"] });
    let log = "";
    child.stderr.on("data", (d) => { log = (log + d).slice(-20000); });
    const timer = setTimeout(() => child.kill("SIGKILL"), timeoutMs);
    child.on("error", (error) => { clearTimeout(timer); reject(error); });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(log);
      else reject(Object.assign(new Error(`ffmpeg exited ${code}: ${log.slice(-400)}`), { log }));
    });
  });

/*
  The declared type cannot be trusted. ffmpeg also reads playlist formats that can point at local files
  or internal URLs, so we check the first bytes, then FORCE that container and allow only local file access.
*/
export const inputArgs = async (file) => {
  const handle = await fs.open(file, "r");
  const head = Buffer.alloc(12);
  try { await handle.read(head, 0, 12, 0); } finally { await handle.close(); }

  let format = null;
  if (["ftyp", "moov", "mdat", "wide", "free"].includes(head.toString("latin1", 4, 8))) format = "mov"; // MP4 and MOV
  else if (head.readUInt32BE(0) === 0x1a45dfa3) format = "matroska"; // WebM
  if (!format) throw new BadVideo("This is not an MP4, MOV or WebM video.");
  return ["-protocol_whitelist", "file", "-f", format, "-i", file];
};

export const probe = async (input) => {
  // With no output ffmpeg exits with an error but still prints what is inside.
  const log = await runFfmpeg(input, { timeoutMs: 60_000 }).catch((e) => e.log || "");
  const duration = /Duration: (\d+):(\d+):(\d+(?:\.\d+)?)/.exec(log);
  const video = /Stream #\d+:\d+[^\n]*: Video: [^\n]*?[ ,](\d{2,5})x(\d{2,5})[ ,\[\n]/.exec(log);
  if (!duration || !video) throw new BadVideo("No playable video was found in this file.");

  const seconds = Number(duration[1]) * 3600 + Number(duration[2]) * 60 + Number(duration[3]);
  if (!(seconds > 0)) throw new BadVideo("The video has no length.");
  if (seconds > VIDEO.maxSeconds + 1) throw new BadVideo(`Videos can be ${VIDEO.maxSeconds / 60} minutes long at most.`);

  // Phones often store portrait video sideways with a rotation note; ffmpeg turns it while converting.
  const turned = /rotation of -?(90|270)(\.0+)? degrees|rotate\s*:\s*-?(90|270)\b/.test(log);
  const [width, height] = [Number(video[1]), Number(video[2])];
  return {
    duration: seconds,
    width: turned ? height : width,
    height: turned ? width : height,
    hasAudio: /Stream #\d+:\d+[^\n]*: Audio: /.test(log),
  };
};

const even = (n) => Math.max(2, Math.round(n / 2) * 2);

/* The quality levels for a source: never upscaled. The "p" number is the SHORT side, so portrait works too. */
export const ladderFor = ({ width, height }) => {
  const short = Math.min(width, height);
  const levels = VIDEO.ladder.filter(([size]) => size <= short);
  const largest = levels.at(-1)?.[0] || 0;
  // Keep the source's own quality when it sits well between two levels.
  if (short < 1080 && short > largest * 1.15) {
    const kbps = VIDEO.ladder.find(([size]) => size >= short)?.[1] || 5000;
    levels.push([Math.floor(short / 2) * 2, kbps]);
  }
  if (!levels.length) levels.push([Math.max(2, Math.floor(short / 2) * 2), VIDEO.ladder[0][1]]);

  return levels.map(([size, kbps]) => {
    const portrait = height > width;
    const long = even((Math.max(width, height) * size) / short);
    return { name: `${size}p`, width: portrait ? size : long, height: portrait ? long : size, kbps };
  });
};

/* One quality level -> index.m3u8 + seg_00000.ts ... inside `dir`. */
export const encodeLevel = (input, dir, level, hasAudio) => {
  const s = VIDEO.segmentSeconds;
  return runFfmpeg([
    ...input,
    "-map", "0:v:0", ...(hasAudio ? ["-map", "0:a:0"] : []), "-sn", "-dn", "-map_metadata", "-1",
    "-vf", `scale=${level.width}:${level.height}:flags=lanczos,setsar=1`,
    "-c:v", "libx264", "-preset", "veryfast", "-profile:v", "main", "-pix_fmt", "yuv420p",
    "-crf", "23", "-maxrate", `${level.kbps}k`, "-bufsize", `${level.kbps * 2}k`,
    // A keyframe exactly at every cut, in every level, so the player can switch level between pieces.
    "-force_key_frames", `expr:gte(t,n_forced*${s})`, "-sc_threshold", "0",
    ...(hasAudio ? ["-c:a", "aac", "-b:a", "128k", "-ac", "2", "-ar", "48000"] : []),
    "-f", "hls", "-hls_time", String(s), "-hls_playlist_type", "vod", "-hls_flags", "independent_segments",
    "-hls_segment_filename", "seg_%05d.ts", "index.m3u8",
  ], { cwd: dir });
};

export const readSegments = async (playlistFile) => {
  const lines = (await fs.readFile(playlistFile, "utf8")).split("\n");
  const segments = [];
  for (let i = 0; i < lines.length; i += 1) {
    const match = /^#EXTINF:([\d.]+),/.exec(lines[i]);
    if (match) segments.push({ duration: Number(match[1]), file: lines[i + 1].trim() });
  }
  return segments;
};
