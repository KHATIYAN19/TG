import mongoose from "mongoose";

import { KIDS } from "../../config/kids.js";

const { Schema } = mongoose;

/* One review per book per email address. `email` is private and never leaves the server (except to admins). */
const schema = new Schema(
  {
    // The id of what was reviewed: a book, or (kind "product") a product. Ids never clash between the two,
    // so one unique index serves both and old reviews need no change.
    book: { type: Schema.Types.ObjectId, required: true },
    kind: { type: String, enum: ["book", "product"], default: "book" },
    email: { type: String, required: true, lowercase: true, trim: true },
    user: { type: Schema.Types.ObjectId, ref: "KidsUser", default: null }, // null = written by a guest buyer
    orderId: { type: String, default: null }, // the guest order it was written from
    name: { type: String, required: true, trim: true }, // shown publicly: "Asha P."
    rating: { type: Number, required: true, min: 1, max: 5 },
    comment: { type: String, default: "", trim: true, maxlength: 1000 },
    verified: { type: Boolean, default: false }, // this email paid for this book
    hidden: { type: Boolean, default: false }, // switched off by an admin
    // An admin may edit the comment, and (for test purchases only) the stars. What the buyer gave is kept,
    // and the shop says the review was edited.
    originalComment: { type: String, default: undefined },
    originalRating: { type: Number, default: undefined },
    editedByStore: { type: Boolean, default: false },
  },
  // Two admins changing one review at once: the second is refused, so the book's totals are adjusted only once.
  { timestamps: true, optimisticConcurrency: true, collection: `${KIDS.slug}_reviews` }
);
schema.index({ book: 1, email: 1 }, { unique: true });
schema.index({ book: 1, hidden: 1, createdAt: -1 });
schema.index({ createdAt: -1 });

export default mongoose.models.KidsReview || mongoose.model("KidsReview", schema);
