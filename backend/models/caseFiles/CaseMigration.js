import mongoose from "mongoose";
import { STORAGE_PROVIDERS } from "./CaseFileLocation.js";

export const MIGRATION_STATES = ["planned", "running", "done", "failed", "cancelled", "rolled_back"];

/* One thing to move: a PDF or a picture of one case. `before` is what it was, so a rollback can put it back. */
const item = new mongoose.Schema(
  {
    caseId: { type: mongoose.Schema.Types.ObjectId, index: false },
    caseTitle: String,
    asset: { type: String, enum: ["pdf", "image"] },
    label: String, // "Case file", "Hints & solution", "Picture 2"
    key: String, // storage key (a picture on Cloudinary has none until it moves)
    from: String,
    to: String,
    bytes: { type: Number, default: 0 },
    state: { type: String, enum: ["todo", "done", "failed", "skipped", "undone"], default: "todo" },
    error: { type: String, default: "" },
    before: mongoose.Schema.Types.Mixed, // { url } of a picture before it was re-pointed
    after: mongoose.Schema.Types.Mixed, // { key, url }
    doneAt: Date,
  },
  { _id: true }
);

const schema = new mongoose.Schema(
  {
    from: { type: String, enum: [...STORAGE_PROVIDERS, "any"], required: true },
    to: { type: String, enum: STORAGE_PROVIDERS, required: true },
    caseIds: [mongoose.Schema.Types.ObjectId], // empty = every case
    deleteSource: { type: Boolean, default: false }, // remove the old copy once the new one is verified
    state: { type: String, enum: MIGRATION_STATES, default: "planned", index: true },
    items: [item],
    by: { type: String, default: "" },
    startedAt: Date,
    finishedAt: Date,
    heartbeatAt: Date, // a running job that stops beating is picked up again by another process
    note: { type: String, default: "" },
  },
  { timestamps: true, collection: "case_file_migrations" }
);

export default mongoose.models.CaseMigration || mongoose.model("CaseMigration", schema);
