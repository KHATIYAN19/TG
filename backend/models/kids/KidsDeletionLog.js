import mongoose from "mongoose";

import { KIDS } from "../../config/kids.js";

/*
  What is left after an admin deletes an order for good: enough to match the gateway's statement,
  and who did it. No name, email, phone or address.
*/
const schema = new mongoose.Schema(
  {
    orderId: { type: String, required: true },
    kind: String,
    status: String,
    amountPaise: Number,
    gateway: String,
    mode: String,
    gatewayOrderId: String,
    paymentId: String,
    refundStatus: String,
    refundPaise: Number,
    orderCreatedAt: Date,
    deletedBy: { type: mongoose.Schema.Types.ObjectId, ref: "KidsUser" },
    deletedByName: String,
  },
  { timestamps: true, collection: `${KIDS.slug}_deletion_logs` }
);
schema.index({ createdAt: -1 });

export default mongoose.models.KidsDeletionLog || mongoose.model("KidsDeletionLog", schema);
