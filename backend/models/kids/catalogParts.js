/* Schema pieces shared by kids books and bundles. */
import mongoose from "mongoose";

import { STATUSES } from "../../config/kidsCatalog.js";

const { Schema } = mongoose;

/* A file in private S3. Only the key is stored; links are signed when needed. */
export const assetSchema = new Schema({
  key: { type: String, required: true },
  fileName: { type: String, default: "" },
  contentType: { type: String, default: "" },
  size: { type: Number, default: 0 },
  alt: { type: String, default: "" }, // images: description for screen readers
  title: { type: String, default: "" }, // digital files: e.g. "Colour edition (PDF)"
  // images only: what the picture shows (cover, inside, lifestyle, back). Pages pick pictures by this, never by position.
  role: { type: String, enum: ["cover", "inside", "lifestyle", "back", "contents"], default: undefined },
  // images only: true = a real photograph of the product (not an illustration). Printed books show only these.
  photo: { type: Boolean, default: undefined },
  // images only: carries thedoodle text or logo on a resold third-party product, so the shop does not show it (until a clean photo replaces it).
  branded: { type: Boolean, default: undefined },
  // images only: real size (stops the page jumping), a tiny blurred stand-in, and lighter copies
  width: { type: Number, default: undefined },
  height: { type: Number, default: undefined },
  placeholder: { type: String, default: undefined },
  variants: { type: [{ _id: false, width: Number, height: Number, key: String }], default: undefined },
});

/* A video attached to a book or bundle: a pointer into the video library, in display order. */
export const videoRefSchema = new Schema(
  { video: { type: Schema.Types.ObjectId, ref: "KidsVideo", required: true }, title: { type: String, trim: true, default: "" } },
  { _id: false }
);

export const one = () => ({ type: assetSchema, default: undefined });
export const paise = () => ({ type: Number, min: 0, default: 0 });
export const text = () => ({ type: String, trim: true, default: "" });
export const list = () => ({ type: [String], default: [] });
const adminRef = () => ({ type: Schema.Types.ObjectId, ref: "KidsUser", default: null });

export const lifecycleFields = () => ({
  status: { type: String, enum: STATUSES, default: "draft" },
  publishedAt: { type: Date, default: null },
  deletedAt: { type: Date, default: null }, // set = in the trash
  deletedBy: adminRef(),
  createdBy: adminRef(),
  updatedBy: adminRef(),
  stats: { unitsSold: { type: Number, default: 0 } }, // the order system will update this
});

export const seoFields = () => ({ metaTitle: text(), metaDescription: text() });
