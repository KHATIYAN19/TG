import mongoose from "mongoose";

import { CA_PRODUCT } from "../../config/ca/product.js";

const { Schema } = mongoose;

export const CA_OTP_PURPOSES = Object.freeze({ SIGNUP: "signup", LOGIN: "login", RESET: "reset" });

/*
  One pending emailed-code challenge, addressed by a random challengeId.

  A sign-up lives HERE until the code is correct, so unverified people never occupy an account.
  Each challenge carries its own password hash: someone else starting a sign-up with your email
  cannot change what YOUR code will create.

  codeHash = null is a "decoy" (e.g. forgot-password for an unknown email). It answers exactly
  like a real one and can never succeed, so the API does not reveal who has an account.
*/
const caOtpSchema = new Schema(
  {
    challengeId: { type: String, required: true, unique: true },
    purpose: { type: String, enum: Object.values(CA_OTP_PURPOSES), required: true },
    email: { type: String, required: true, lowercase: true, trim: true },
    name: { type: String, trim: true }, // greeting in the email, kept for resends
    user: { type: Schema.Types.ObjectId, ref: "CaUser", default: null },
    authVersion: { type: Number, default: 0 },

    signup: { name: String, passwordHash: String, countryCode: String, mobile: String },

    codeHash: { type: String, default: null },
    attempts: { type: Number, default: 0 },
    sends: { type: Number, default: 1 },
    lastSentAt: { type: Date, default: Date.now },

    expiresAt: { type: Date, required: true },
  },
  { timestamps: true, collection: `${CA_PRODUCT.slug}_otps` }
);

caOtpSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
caOtpSchema.index({ email: 1, purpose: 1 });

export default mongoose.models.CaOtp || mongoose.model("CaOtp", caOtpSchema);
