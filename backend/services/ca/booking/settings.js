import { DEFAULT_BOOKING_SETTINGS } from "../../../config/ca/booking.js";
import mongoose from "mongoose";

import { CA_PRODUCT } from "../../../config/ca/product.js";

/* Stored beside the guidance settings, as the document "booking". */
const schema = new mongoose.Schema(
  {
    _id: { type: String, default: "booking" },
    bookingEnabled: Boolean,
    holdMinutes: Number,
    closeMinutesBefore: Number,
    cancellationEnabled: Boolean,
    cancelCutoffHours: Number,
    cancelFeeType: String,
    cancelFeeValue: Number,
    autoRefund: Boolean,
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "CaUser" },
  },
  { timestamps: true, collection: `${CA_PRODUCT.slug}_settings` }
);
const CaBookingSettings = mongoose.models.CaBookingSettings || mongoose.model("CaBookingSettings", schema);

const merge = (saved) =>
  Object.fromEntries(Object.entries(DEFAULT_BOOKING_SETTINGS).map(([k, fallback]) => [k, saved?.[k] ?? fallback]));

/* Read on every check, so an admin's change applies to the very next request. */
export const getBookingSettings = async () => merge(await CaBookingSettings.findById("booking").lean());

export const saveBookingSettings = async (changes, adminId) =>
  merge(
    await CaBookingSettings.findByIdAndUpdate("booking", { $set: { ...changes, updatedBy: adminId } }, { upsert: true, new: true }).lean()
  );
