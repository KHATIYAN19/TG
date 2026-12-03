import mongoose from "mongoose";

/* A short video shown in the row on /cases. The source is transcoded to HLS; `files` lists every stored object so delete can remove them. */
const schema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 120 },
    coverUrl: { type: String, default: "" },
    status: { type: String, enum: ["processing", "ready", "failed"], default: "processing", index: true },
    error: { type: String, default: "" },
    published: { type: Boolean, default: true },
    sortOrder: { type: Number, default: 0 },
    durationSec: { type: Number, default: 0 },
    width: { type: Number, default: 0 },
    height: { type: Number, default: 0 },
    renditions: [{ name: String, height: Number, bandwidth: Number, _id: false }],
    files: [{ type: String }],
  },
  { timestamps: true, versionKey: false, collection: "case_file_videos" }
);

export default mongoose.models.CaseVideo || mongoose.model("CaseVideo", schema);
