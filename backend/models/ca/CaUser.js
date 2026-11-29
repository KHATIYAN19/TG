import mongoose from "mongoose";

import { CA_PRODUCT } from "../../config/ca/product.js";
import { CA_DEFAULT_ROLE, CA_ROLE_KEYS, CA_STATUSES, effectiveStatus, getRole, permissionsFor } from "../../config/ca/roles.js";

const { Schema } = mongoose;

/* CA guidance accounts (every role). Separate from every other user
   collection on purpose: the same email may have an account on each product. */
const caUserSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 80 },
    email: { type: String, required: true, lowercase: true, trim: true, maxlength: 120 },
    countryCode: { type: String, trim: true, default: undefined },
    mobile: { type: String, trim: true, default: undefined },

    passwordHash: { type: String, required: true, select: false },

    // The allowed values come from the role registry, so a new role works without touching this file.
    role: { type: String, enum: CA_ROLE_KEYS, default: CA_DEFAULT_ROLE, required: true },
    status: { type: String, enum: Object.values(CA_STATUSES), default: CA_STATUSES.ACTIVE, required: true },

    // Internal: why an admin last changed the status. Never sent to the account holder.
    statusReason: { type: String, trim: true, maxlength: 300, default: "" },
    statusChangedAt: { type: Date, default: null },
    statusChangedBy: { type: Schema.Types.ObjectId, ref: "CaUser", default: null },
    suspendedUntil: { type: Date, default: null },

    // How the account was made.
    signupMethod: { type: String, enum: ["email", "google", "invite", "cli"], default: "email" },

    /* Per-account hosting rules set by an admin (see services/ca/guidance/access.js).
       null = follow the platform setting. The role must still allow hosting. */
    hosting: {
      canCreate: { type: Boolean, default: null },
      requiresReview: { type: Boolean, default: null },
      allowPaid: { type: Boolean, default: null },
      maxOpenSessions: { type: Number, default: null },
    },

    /* The CA record shown to students INSTEAD OF a name (config/ca/guide.js). Validated by
       controllers/ca/guidance/guideSchemas.js. null until the guide fills it in. */
    guideProfile: { type: Schema.Types.Mixed, default: null },

    // Private notes between admins.
    adminNotes: {
      type: [{
        text: { type: String, required: true, maxlength: 1000 },
        by: { type: Schema.Types.ObjectId, ref: "CaUser" },
        byName: String,
        at: Date,
      }],
      select: false,
      default: [],
    },

    // Google account "sub" id, set once the person signs up with or links Google.
    googleId: { type: String, default: null },
    googleLinkedAt: { type: Date, default: null },

    /* Bumped on password change / reset / block. A session only works while its number matches,
       so even a login that was racing the change is cut off. */
    authVersion: { type: Number, default: 0 },

    // Browsers that may skip the login code.
    trustedDevices: {
      type: [{ _id: false, hash: String, expiresAt: Date }],
      select: false,
      default: [],
    },

    emailVerifiedAt: { type: Date, default: null },
    termsAcceptedAt: { type: Date, default: null },
    passwordChangedAt: { type: Date, default: null },
    lastLoginAt: { type: Date, default: null },
  },
  { timestamps: true, collection: `${CA_PRODUCT.slug}_users` }
);

caUserSchema.index({ email: 1 }, { unique: true });
caUserSchema.index({ role: 1, status: 1, createdAt: -1 });
caUserSchema.index({ createdAt: -1 });
// One Google account maps to at most one CA account.
caUserSchema.index({ googleId: 1 }, { unique: true, partialFilterExpression: { googleId: { $type: "string" } } });

/* The only shape of a user that ever leaves the server.
   The frontend should show/hide features using `permissions`, not `role`. */
caUserSchema.methods.toSafeObject = function () {
  return {
    id: String(this._id),
    name: this.name,
    email: this.email,
    countryCode: this.countryCode || null,
    mobile: this.mobile || null,
    role: this.role,
    roleLabel: getRole(this.role)?.label || this.role,
    status: effectiveStatus(this),
    permissions: permissionsFor(this),
    emailVerifiedAt: this.emailVerifiedAt,
    googleLinked: Boolean(this.googleId),
    lastLoginAt: this.lastLoginAt,
    createdAt: this.createdAt,
  };
};

export default mongoose.models.CaUser || mongoose.model("CaUser", caUserSchema);
