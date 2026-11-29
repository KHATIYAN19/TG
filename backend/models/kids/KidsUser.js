import mongoose from "mongoose";

import { KIDS, KIDS_ROLES, KIDS_STATUSES } from "../../config/kids.js";

const { Schema } = mongoose;

/* Kids store accounts. Separate from the Target Trek `User` collection on purpose:
   the same email may have one account on each. Account holders are adults (parents / guardians). */
const kidsUserSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 80 },
    email: { type: String, required: true, lowercase: true, trim: true, maxlength: 120 },
    countryCode: { type: String, trim: true, default: undefined },
    mobile: { type: String, trim: true, default: undefined },

    passwordHash: { type: String, required: true, select: false },
    // false for Google-created accounts until they set a password with "Forgot password".
    hasPassword: { type: Boolean, default: true },

    // Google account "sub" id, once the person signs up with or links Google.
    googleId: { type: String, default: undefined, select: false },
    googleLinkedAt: { type: Date, default: null },

    role: { type: String, enum: Object.values(KIDS_ROLES), default: KIDS_ROLES.NORMAL, required: true },
    status: { type: String, enum: Object.values(KIDS_STATUSES), default: KIDS_STATUSES.ACTIVE, required: true },

    /* Bumped on password change / reset / block. A session only works while its number matches,
       so even a login that was racing the change is cut off. */
    authVersion: { type: Number, default: 0 },

    // Admin browsers that may skip the login code.
    trustedDevices: {
      type: [{ _id: false, hash: String, expiresAt: Date }],
      select: false,
      default: [],
    },

    emailVerifiedAt: { type: Date, default: null },
    adultConfirmedAt: { type: Date, default: null },
    passwordChangedAt: { type: Date, default: null },
    lastLoginAt: { type: Date, default: null },
  },
  { timestamps: true, collection: `${KIDS.slug}_users` }
);

kidsUserSchema.index({ email: 1 }, { unique: true });
kidsUserSchema.index({ googleId: 1 }, { unique: true, partialFilterExpression: { googleId: { $type: "string" } } });
kidsUserSchema.index({ role: 1, status: 1, createdAt: -1 });

/* The only shape of a user that ever leaves the server. */
kidsUserSchema.methods.toSafeObject = function () {
  return {
    id: String(this._id),
    name: this.name,
    email: this.email,
    countryCode: this.countryCode || null,
    mobile: this.mobile || null,
    role: this.role,
    status: this.status,
    hasPassword: this.hasPassword,
    googleLinked: Boolean(this.googleLinkedAt),
    emailVerifiedAt: this.emailVerifiedAt,
    lastLoginAt: this.lastLoginAt,
    createdAt: this.createdAt,
  };
};

export default mongoose.models.KidsUser || mongoose.model("KidsUser", kidsUserSchema);
