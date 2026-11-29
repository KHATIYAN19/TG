import mongoose from "mongoose";

import { KIDS } from "../../config/kids.js";

const { Schema } = mongoose;

export const VIDEO_STATUSES = ["uploading", "queued", "processing", "ready", "failed"];

/*
  The video library.  uploading -> queued -> processing -> ready (or failed).
  The HLS playlists are not stored as files: they are written on request from `renditions`,
  so every piece can be given a fresh signed link while the bucket stays private.
*/
const schema = new Schema(
  {
    title: { type: String, trim: true, default: "" },
    fileName: { type: String, required: true },
    contentType: { type: String, required: true },
    size: { type: Number, required: true },
    sourceKey: { type: String, required: true },

    status: { type: String, enum: VIDEO_STATUSES, default: "uploading" },
    upload: { uploadId: String, partSize: Number, partCount: Number },

    duration: Number,
    width: Number,
    height: Number,
    renditions: {
      type: [{
        _id: false,
        name: String, width: Number, height: Number, bandwidth: Number, averageBandwidth: Number,
        folder: String,
        segments: [{ _id: false, file: String, duration: Number }],
      }],
      default: [],
    },
    poster: { key: String, width: Number, height: Number, placeholder: String },
    outputKeys: { type: [String], default: [] }, // everything the converter made, for clean-up

    progress: { type: Number, default: 0 }, // 0-100
    error: { type: String, default: "" },
    tries: { type: Number, default: 0 },
    // Which worker holds the job and until when, so two servers never convert the same video.
    lock: { token: String, until: Date },

    createdBy: { type: Schema.Types.ObjectId, ref: "KidsUser", required: true },
  },
  { timestamps: true, collection: `${KIDS.slug}_videos` }
);

schema.index({ status: 1, createdAt: 1 });

export default mongoose.models.KidsVideo || mongoose.model("KidsVideo", schema);
