import mongoose from "mongoose";

import { KIDS } from "../../config/kids.js";

export const STORAGE_PROVIDERS = ["aws", "gcs", "cloudinary"];

/*
  WHERE A STORED FILE IS. Books, orders and videos keep only a file's key; this says which storage holds it.
  A key with no row is in the AWS bucket (everything uploaded before there was a choice).

  Keys are never rewritten when a file moves, so a server that doesn't read this collection keeps working
  from the AWS originals, and a move is undone by removing its rows.
*/
const schema = new mongoose.Schema(
  {
    _id: { type: String }, // the file's key
    provider: { type: String, enum: STORAGE_PROVIDERS, required: true },
    // Set when the file was copied here: the original is still there.
    copiedFrom: { type: String, enum: [...STORAGE_PROVIDERS, null], default: null },
  },
  { timestamps: true, versionKey: false, collection: `${KIDS.slug}_file_locations` }
);

export default mongoose.models.KidsFileLocation || mongoose.model("KidsFileLocation", schema);
