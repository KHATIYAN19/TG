import mongoose from "mongoose";

const schema = new mongoose.Schema(
  {
    key: { type: String, default: "main", unique: true },
    gateway: { type: String, enum: ["razorpay", "cashfree", ""], default: "" },
    defaultPricePaise: Number, // pre-filled on new cases
    offer: { enabled: Boolean, size: Number, type: { type: String, enum: ["free", "amount"] }, amountPaise: Number, repeat: Boolean },
  },
  { timestamps: true, collection: "case_file_settings" }
);

export default mongoose.models.CaseFileSettings || mongoose.model("CaseFileSettings", schema);
