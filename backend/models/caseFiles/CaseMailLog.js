import mongoose from "mongoose";

export const MAIL_STATUSES = ["sent", "failed", "retrying", "sending"];

/*
  One row per email the cases store tries to send: what, to whom, through which service, every try and why one failed.
  Admins read it in the Mail tab. The order keeps its own short history too (CaseOrder.emailLog), which older servers read.
*/
const attempt = new mongoose.Schema(
  { at: Date, provider: String, ok: Boolean, error: String, problem: String, ms: Number, messageId: String },
  { _id: false }
);

const schema = new mongoose.Schema(
  {
    orderId: { type: String, index: true, default: "" },
    kind: { type: String, default: "auto" }, // auto | admin | gift | test | retry
    to: { type: String, index: true },
    subject: { type: String, default: "" },
    status: { type: String, enum: MAIL_STATUSES, default: "sending", index: true },
    provider: { type: String, default: "" }, // the service that accepted it, or the last one that tried
    messageId: { type: String, default: "" },
    tries: { type: Number, default: 0 },
    attempts: { type: [attempt], default: [] },
    cases: [String],
    attached: [String], // PDF names that went with the email
    skipped: { type: String, default: "" }, // why the PDFs were not attached, when they weren't
    error: { type: String, default: "" }, // the last error
    by: { type: String, default: "" }, // the admin who asked, if one did
    sentAt: Date,
    nextTryAt: Date,
    deletedAt: { type: Date, default: null, index: true }, // hidden from the list; kept until removed for good
  },
  { timestamps: true, collection: "case_file_mail_log" }
);

schema.index({ createdAt: -1 });
schema.index({ status: 1, createdAt: -1 });

export default mongoose.models.CaseMailLog || mongoose.model("CaseMailLog", schema);
