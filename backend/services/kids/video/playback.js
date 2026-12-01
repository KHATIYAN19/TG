import jwt from "jsonwebtoken";

import { KIDS, kidsSecret } from "../../../config/kids.js";
import { VIDEO } from "../../../config/kidsCatalog.js";
import { createDownloadUrl, isStorageConfigured } from "../storage/index.js";

/*
  Video players cannot send an Authorization header, so a playlist link carries its own short-lived pass
  for ONE video. Its audience differs from sign-in tokens, so neither can be used as the other.
  Whoever shows a video (admin screen today, storefront later) decides who gets a pass.
*/
const audience = `${KIDS.slug}-video`;

export const playbackToken = (videoId) =>
  jwt.sign({ v: String(videoId) }, kidsSecret, { algorithm: "HS256", audience, expiresIn: VIDEO.playbackSeconds });

export const checkPlaybackToken = (token, videoId) => {
  try {
    return jwt.verify(String(token), kidsSecret, { algorithms: ["HS256"], audience }).v === String(videoId);
  } catch {
    return false;
  }
};

/* Path only: the website puts the API's address in front. */
export const playlistPath = (videoId) => `/api/${KIDS.slug}/media/videos/${videoId}/master.m3u8?token=${playbackToken(videoId)}`;

export const masterPlaylist = (video, token) =>
  [
    "#EXTM3U",
    "#EXT-X-VERSION:6",
    "#EXT-X-INDEPENDENT-SEGMENTS",
    // Start on a middle-light level (quick first frame); the player moves up or down from there.
    ...[...video.renditions]
      .sort((a, b) => Math.abs(Math.min(a.width, a.height) - 480) - Math.abs(Math.min(b.width, b.height) - 480))
      .flatMap((r) => [
        `#EXT-X-STREAM-INF:BANDWIDTH=${r.bandwidth},AVERAGE-BANDWIDTH=${r.averageBandwidth},RESOLUTION=${r.width}x${r.height}`,
        `${r.name}.m3u8?token=${encodeURIComponent(token)}`,
      ]),
    "",
  ].join("\n");

export const levelPlaylist = async (rendition) => {
  // Links must outlive the pass, so a paused video can still be finished.
  const links = await Promise.all(
    rendition.segments.map((s) => createDownloadUrl(`${rendition.folder}/${s.file}`, { stable: true, ttl: VIDEO.playbackSeconds }))
  );
  return [
    "#EXTM3U",
    "#EXT-X-VERSION:6",
    "#EXT-X-PLAYLIST-TYPE:VOD",
    "#EXT-X-INDEPENDENT-SEGMENTS",
    `#EXT-X-TARGETDURATION:${Math.ceil(Math.max(...rendition.segments.map((s) => s.duration)))}`,
    "#EXT-X-MEDIA-SEQUENCE:0",
    ...rendition.segments.flatMap((s, i) => [`#EXTINF:${s.duration.toFixed(6)},`, links[i].url]),
    "#EXT-X-ENDLIST",
    "",
  ].join("\n");
};

/* A video as the admin (and later the storefront) sees it. */
export const videoView = async (video) => {
  const ready = video.status === "ready";
  const poster = ready && video.poster?.key
    ? {
        url: isStorageConfigured() ? (await createDownloadUrl(video.poster.key, { stable: true, ttl: 3600 })).url : null,
        width: video.poster.width, height: video.poster.height, placeholder: video.poster.placeholder,
      }
    : null;
  return {
    id: String(video._id), title: video.title, fileName: video.fileName, size: video.size,
    status: video.status, progress: video.progress, error: video.error || null,
    duration: video.duration || null, width: video.width || null, height: video.height || null,
    qualities: video.renditions.map((r) => r.name),
    poster,
    hlsUrl: ready ? playlistPath(video._id) : null,
    createdAt: video.createdAt,
  };
};
