import mongoose from "mongoose";

/* A buyer's review. Starts hidden: nothing reaches /cases until the admin publishes it. email never leaves the admin. */
const schema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 60 },
    email: { type: String, required: true, trim: true, lowercase: true, maxlength: 120 },
    stars: { type: Number, required: true, min: 1, max: 5 },
    comment: { type: String, required: true, trim: true, maxlength: 600 },
    confirmed: { type: Boolean, default: false }, // ticked "all the information is correct"
    published: { type: Boolean, default: false, index: true },
    sortOrder: { type: Number, default: 0 },
  },
  { timestamps: true, versionKey: false, collection: "case_file_reviews" }
);

export default mongoose.models.CaseReview || mongoose.model("CaseReview", schema);
