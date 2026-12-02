import mongoose from "mongoose";

/* A downloadable murder-mystery case sold on /case-files. Money is stored in paise. */
const text = (max, extra = {}) => ({ type: String, trim: true, maxlength: max, default: "", ...extra });

/* Every case sells exactly these two PDFs. The names buyers see are fixed. */
export const FILE_KINDS = { case: "Case file", solution: "Hints & solution" };

const fileSchema = new mongoose.Schema({
  kind: { type: String, enum: Object.keys(FILE_KINDS), required: true },
  title: text(120, { required: true }),
  source: { type: String, enum: ["upload", "link"], required: true },
  key: text(1024), // private S3 key (source "upload")
  url: text(2000), // external https link (source "link")
  fileName: text(200),
  size: { type: Number, default: 0, min: 0 },
});

const imageSchema = new mongoose.Schema({ url: text(2000, { required: true }), alt: text(200) }, { _id: false });

const caseFileSchema = new mongoose.Schema(
  {
    slug: { type: String, required: true, unique: true, trim: true, lowercase: true, maxlength: 80 },
    caseNumber: text(20),
    title: text(120, { required: true }),
    tagline: text(200),
    place: text(80),
    year: text(20),
    level: { type: Number, min: 1, max: 5, default: 3 },
    levelName: text(30),
    players: text(30),
    duration: text(30),
    age: text(10),
    tone: text(7, { default: "#1f4e5f" }),
    story: [{ type: String, trim: true, maxlength: 3000 }],
    victim: { name: text(120), detail: text(300) },
    suspects: [{ _id: false, name: text(120), role: text(80), note: text(300) }],
    exhibit: { label: text(40), title: text(160), lines: [{ type: String, maxlength: 300 }] },
    objectives: [{ type: String, trim: true, maxlength: 200 }],
    contents: [{ _id: false, title: text(120), text: text(400) }],

    // Optional sections of the case page. Each shows only when filled in, so every case can tell its own story.
    scene: text(700),
    buyLine: text(160), // the line above the buy buttons
    stages: [{ _id: false, title: text(120), text: text(300) }], // evidence envelopes, opened in order
    peek: [{ type: String, trim: true, maxlength: 120 }], // "🎥 CCTV stills from the lobby"
    included: [{ type: String, trim: true, maxlength: 200 }], // replaces the longer "contents" list on the page
    playSteps: [{ type: String, trim: true, maxlength: 200 }], // replaces the general how-to-play steps
    goodFor: text(300),
    images: [imageSchema], // public pictures; the first one is the cover
    files: [fileSchema], // what the buyer downloads. NEVER send key/url to the public.
    pricePaise: { type: Number, default: 0, min: 0 },
    mrpPaise: { type: Number, default: 0, min: 0 },
    status: { type: String, enum: ["draft", "published", "archived"], default: "draft", index: true },
    sortOrder: { type: Number, default: 0 },
    bestseller: { type: Boolean, default: false }, // shows the Bestseller badge on the shop
    salesCount: { type: Number, default: 0 },
  },
  { timestamps: true, collection: "case_files" }
);

export default mongoose.models.CaseFile || mongoose.model("CaseFile", caseFileSchema);
