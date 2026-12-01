import mongoose from "mongoose";

import { KIDS } from "../../config/kids.js";

/*
  THE RECORD OF EVERY EMAIL THE STORE SENDS (see services/kids/emails/log.js).
  One document per email, holding every try to send it. It is a history: what is still to be sent for an
  order is decided by order.email, and for an account notice by `status` and `nextAttemptAt` here.

  waiting  not tried yet            retrying  a try failed, another is coming
  sending  being sent now           sent      the mail service accepted it
  failed   no more tries            stopped   an admin ended the retries
  replaced a newer email about the same order took its place before it was sent
*/
export const MAIL_LOG_STATUSES = ["waiting", "sending", "retrying", "sent", "failed", "stopped", "replaced"];

const { Schema } = mongoose;

const attemptSchema = new Schema(
  {
    n: Number,
    at: Date,
    endedAt: Date,
    durationMs: Number,
    trigger: { type: String, enum: ["auto", "admin"], default: "auto" },
    by: String, // the admin who asked for it
    outcome: { type: String, enum: ["sending", "sent", "failed", "interrupted"] },
    provider: String,
    messageId: String,
    error: String,
    errorCode: String,
    attached: { type: Number, default: 0 }, // files that went with this try
    attachedBytes: { type: Number, default: 0 },
    note: String,
  },
  { _id: false }
);

const schema = new Schema(
  {
    ref: { type: String, required: true }, // an order email's request id, or a random id
    category: { type: String, enum: ["order", "account"], required: true },
    kind: { type: String, default: "other" }, // login_code, welcome, purchase, shipped ...
    status: { type: String, enum: MAIL_LOG_STATUSES, required: true },

    to: { type: String, required: true },
    name: String,
    from: String,
    replyTo: String,
    subject: String,

    orderId: String,
    about: String, // copied from order.email.about, so the same email can be asked for again
    attachFiles: Boolean,

    // The latest message, with private links hidden. Codes are never saved at all.
    html: String,
    text: String,
    secret: { type: Boolean, default: false }, // carries a code: no body is kept
    files: [{ _id: false, name: String, size: Number, attached: Boolean }],

    attempts: { type: [attemptSchema], default: [] },
    attemptCount: { type: Number, default: 0 },
    lastError: String,
    sentAt: Date,
    nextAttemptAt: Date,
    nextBy: String, // an admin asked for the next try
    requestedBy: String, // an admin asked for this email
    resendOf: String, // ref of the email this one repeats

    handledAt: Date, // an admin has dealt with a failure
    handledBy: String,
    imported: Boolean, // sent before the log existed: its tries weren't recorded
    fromDevelopment: Boolean, // account emails: which kind of server made it, so only that kind retries it
  },
  { timestamps: true, collection: `${KIDS.slug}_emails` }
);

schema.index({ ref: 1 }, { unique: true });
schema.index({ createdAt: -1 });
schema.index({ status: 1, handledAt: 1, createdAt: -1 });
schema.index({ orderId: 1, createdAt: -1 });
schema.index({ to: 1, createdAt: -1 });
schema.index({ category: 1, status: 1, nextAttemptAt: 1 });

export default mongoose.models.KidsEmailLog || mongoose.model("KidsEmailLog", schema);
