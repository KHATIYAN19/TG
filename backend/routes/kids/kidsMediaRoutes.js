import express from "express";
import mongoose from "mongoose";

import KidsVideo from "../../models/kids/KidsVideo.js";
import { KidsError, handle } from "../../services/kids/errors.js";
import { checkPlaybackToken, levelPlaylist, masterPlaylist } from "../../services/kids/video/playback.js";

const playable = async (req) => {
  if (!checkPlaybackToken(req.query.token, req.params.id)) {
    throw new KidsError(403, "PLAYBACK_DENIED", "This video link has expired.");
  }
  const video = mongoose.isValidObjectId(req.params.id) ? await KidsVideo.findById(req.params.id) : null;
  if (video?.status !== "ready") throw new KidsError(404, "NOT_FOUND", "Video not found.");
  return video;
};

const send = (res, text) =>
  res.set({ "Content-Type": "application/vnd.apple.mpegurl", "Cache-Control": "private, max-age=300" }).send(text);

const router = express.Router();

router.get("/videos/:id/master.m3u8", handle(async (req, res) => {
  const video = await playable(req);
  send(res, masterPlaylist(video, req.query.token));
}));

router.get("/videos/:id/:level.m3u8", handle(async (req, res) => {
  const video = await playable(req);
  const rendition = video.renditions.find((r) => r.name === req.params.level);
  if (!rendition) throw new KidsError(404, "NOT_FOUND", "Quality not found.");
  send(res, await levelPlaylist(rendition));
}));

export default router;
