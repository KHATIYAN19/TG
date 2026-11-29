import mongoose from "mongoose";

import { KIDS } from "../../config/kids.js";

const { Schema } = mongoose;

export const OTP_PURPOSES = Object.freeze({ SIGNUP: "signup", LOGIN: "login", RESET: "reset", GOOGLE: "google" });

/*
  One pending emailed-code challenge, addressed by a random challengeId.

  A signup lives HERE until the code is correct, so unverified people never occupy an account.
  Each challenge carries its own password hash: someone else starting a signup with your email
  cannot change what YOUR code will create.

  purpose "google" has no code: it holds a Google-verified identity while a new person finishes signing up.

  codeHash = null is a "decoy" (e.g. forgot-password for an unknown email). It answers exactly
  like a real one and can never succeed, so the API does not reveal who has an account.
*/
const kidsOtpSchema = new Schema(
  {
    challengeId: { type: String, required: true, unique: true },
    purpose: { type: String, enum: Object.values(OTP_PURPOSES), required: true },
    email: { type: String, required: true, lowercase: true, trim: true },
    user: { type: Schema.Types.ObjectId, ref: "KidsUser", default: null },
    authVersion: { type: Number, default: 0 },

    signup: { name: String, passwordHash: String, countryCode: String, mobile: String, googleId: String },

    codeHash: { type: String, default: null },
    attempts: { type: Number, default: 0 },
    sends: { type: Number, default: 1 },
    lastSentAt: { type: Date, default: Date.now },

    expiresAt: { type: Date, required: true },
  },
  { timestamps: true, collection: `${KIDS.slug}_otps` }
);

kidsOtpSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export default mongoose.models.KidsOtp || mongoose.model("KidsOtp", kidsOtpSchema);
