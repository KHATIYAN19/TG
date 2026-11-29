import mongoose from "mongoose";

import { CA_PRODUCT } from "../../config/ca/product.js";

const { Schema } = mongoose;

/* One row per admin action. Rows are only ever added (permanent erasure masks personal data, nothing
   else edits them) and no API can delete them. Emails are copied in so a row stays readable. */
const caAuditLogSchema = new Schema(
  {
    action: { type: String, required: true },
    actor: { type: Schema.Types.ObjectId, ref: "CaUser", default: null },
    actorEmail: { type: String, default: "" },
    target: { type: Schema.Types.ObjectId, ref: "CaUser", default: null },
    targetEmail: { type: String, default: "" },
    session: { type: Schema.Types.ObjectId, ref: "CaGuidanceSession", default: null },
    reason: { type: String, default: "" },
    changes: { type: Schema.Types.Mixed, default: null }, // never passwords, tokens or codes
    ipAddress: String,
    userAgent: String,
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: `${CA_PRODUCT.slug}_audit_logs` }
);

caAuditLogSchema.index({ createdAt: -1 });
caAuditLogSchema.index({ target: 1, createdAt: -1 });
caAuditLogSchema.index({ actor: 1, createdAt: -1 });
caAuditLogSchema.index({ action: 1, createdAt: -1 });
caAuditLogSchema.index({ session: 1, createdAt: -1 });

export default mongoose.models.CaAuditLog || mongoose.model("CaAuditLog", caAuditLogSchema);
