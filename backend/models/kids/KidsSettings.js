import mongoose from "mongoose";

import { KIDS } from "../../config/kids.js";
import { STORAGE_PROVIDERS } from "./KidsFileLocation.js";

/* Which service sends the store's emails. "default" = what the server's KIDS_MAIL_PROVIDER says (Amazon SES if unset). */
export const MAIL_CHOICES = ["default", "ses", "resend", "mailtrap", "platform"];

const schema = new mongoose.Schema(
  {
    _id: { type: String, default: "store" }, // there is only ever this one document
    digitalSalesEnabled: { type: Boolean, default: true },
    physicalSalesEnabled: { type: Boolean, default: true },
    /* Where NEW uploads go (services/kids/storage). Files already stored stay where they are. */
    storage: {
      provider: { type: String, enum: STORAGE_PROVIDERS, default: "aws" },
    },
    /* The cart: several products and printed books in one payment. */
    shop: {
      cartEnabled: { type: Boolean, default: true },
      minOrderPaise: { type: Number, default: 0, min: 0 }, // 0 = no minimum
    },
    delivery: {
      chargePaise: { type: Number, default: 4900, min: 0 }, // one charge per cart order
      freeAbovePaise: { type: Number, default: 99900, min: 0 }, // items total from which delivery is free; 0 = never
    },
    /* Cancelling cart orders. A copy is kept on each order, so a change here affects new orders only. */
    cancellation: {
      buyerCanCancel: { type: Boolean, default: true },
      allowPartial: { type: Boolean, default: true },
      allowAfterShipping: { type: Boolean, default: true },
      feeType: { type: String, enum: ["none", "flat", "percent"], default: "none" }, // per unit, unless a product says otherwise
      feeValue: { type: Number, default: 0, min: 0 }, // paise per unit, or percent
      shippedFeePaise: { type: Number, default: 0, min: 0 }, // added once when cancelling after the parcel left
      refundDeliveryOnFullCancel: { type: Boolean, default: true }, // before shipping
      recoverDeliveryBelowFree: { type: Boolean, default: true }, // kept items drop under the free-delivery amount
      reclaimCouponBelowMinimum: { type: Boolean, default: true }, // kept items drop under the coupon's minimum
      allowAfterPacking: { type: Boolean, default: true },
      freeCancelHours: { type: Number, default: 0, min: 0 }, // no fee this soon after paying; 0 = no free window
      maxCancellations: { type: Number, default: 0, min: 0 }, // times a buyer may cancel on one order; 0 = no limit
      feeCapPaise: { type: Number, default: 0, min: 0 }, // most cancellation fee one order can lose; 0 = no cap
      requireReason: { type: Boolean, default: false },
      restoreCouponOnFullCancel: { type: Boolean, default: true },
      policyText: { type: String, default: "", trim: true, maxlength: 1000 },
    },
    /* Refunds and replacements after delivery. Days and fees are set on each product and book. */
    returns: {
      enabled: { type: Boolean, default: true },
      // Damaged or wrong items may be reported for this many days even where the item offers no return. 0 = off.
      faultReportDays: { type: Number, default: 0, min: 0 },
      waiveFeeForFault: { type: Boolean, default: true },
      reclaimCouponBelowMinimum: { type: Boolean, default: true },
      refundDeliveryOnFaultReturn: { type: Boolean, default: true }, // everything came back faulty
      policyText: { type: String, default: "", trim: true, maxlength: 1000 },
    },
    /* Sending orders in parcels. */
    fulfilment: {
      emailBuyer: { type: Boolean, default: true }, // when a courier update moves a parcel on
      defaultPartner: { type: String, default: "Delivery partner", trim: true, maxlength: 60 },
      hiddenWords: { type: [String], default: [] }, // never shown to buyers, besides the built-in ones
      pickupLocation: { type: String, default: "", trim: true, maxlength: 80 },
      package: {
        weightKg: { type: Number, default: 0.5, min: 0.01 }, lengthCm: { type: Number, default: 25, min: 1 },
        breadthCm: { type: Number, default: 20, min: 1 }, heightCm: { type: Number, default: 5, min: 1 },
      },
    },
    email: {
      sendAfterPurchase: { type: Boolean, default: true }, // email every download purchase by itself
      attachFiles: { type: Boolean, default: true }, // send a copy of the book in the email
      maxAttachmentMb: { type: Number, default: 15, min: 1, max: 20 }, // all attachments together; the rest are download buttons
      supportEmail: { type: String, default: "", trim: true },
      /* Which mail service sends them. Its keys are in the server's environment, never here. */
      provider: { type: String, enum: MAIL_CHOICES, default: "default" },
      // When that service refuses an email, try the other services that are set up before giving up.
      fallback: { type: Boolean, default: false },
    },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "KidsUser" },
  },
  { timestamps: true, collection: `${KIDS.slug}_settings` }
);

export default mongoose.models.KidsSettings || mongoose.model("KidsSettings", schema);

export const getStoreSettings = async () => {
  const Model = mongoose.models.KidsSettings;
  return (await Model.findById("store")) || new Model({ _id: "store" });
};
