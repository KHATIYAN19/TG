import mongoose from "mongoose";

import { KIDS } from "../../config/kids.js";
import { FINANCE_TYPES } from "../../config/kidsFinance.js";

/* One line of the store's books, typed in by an admin. Days are India calendar days ("2026-12-01"). */
const schema = new mongoose.Schema(
  {
    type: { type: String, enum: Object.keys(FINANCE_TYPES), required: true },
    category: { type: String, required: true },
    title: { type: String, required: true, trim: true },
    amountPaise: { type: Number, required: true, min: 1 },
    day: { type: String, required: true },
    paidOn: { type: String, default: null }, // null = still to be paid (or received)
    method: { type: String, default: "" },
    party: { type: String, default: "", trim: true }, // who was paid, or who paid
    reference: { type: String, default: "", trim: true },
    note: { type: String, default: "", trim: true },
    deletedAt: { type: Date, default: null },
    createdByName: String,
    updatedByName: String,
    deletedByName: String,
  },
  { timestamps: true, collection: `${KIDS.slug}_finance_entries`, optimisticConcurrency: true }
);
schema.index({ deletedAt: 1, day: -1 });
schema.index({ deletedAt: 1, type: 1, day: -1 });

export default mongoose.models.KidsFinanceEntry || mongoose.model("KidsFinanceEntry", schema);
