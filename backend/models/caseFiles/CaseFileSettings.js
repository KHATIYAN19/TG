import mongoose from "mongoose";

const schema = new mongoose.Schema(
  {
    key: { type: String, default: "main", unique: true },
    gateway: { type: String, enum: ["razorpay", "cashfree", ""], default: "" },
    defaultPricePaise: Number, // pre-filled on new cases
    // Where NEW uploads go (services/caseFiles/storage.js). Files already stored stay where they are. Older servers ignore this.
    storage: { provider: { type: String, enum: ["aws", "gcs", "cloudinary", ""], default: "" } },
    // Which service sends case emails; "" follows the server's CASES_MAIL_PROVIDER. fallback: try the other configured services when one fails.
    mail: { provider: { type: String, enum: ["ses", "resend", "mailtrap", ""], default: "" }, fallback: { type: Boolean, default: false } },
    reviewLimit: { type: Number, default: 6, min: 1, max: 50 }, // how many published reviews /cases shows
    reviewAutoPublish: { type: Boolean, default: false }, // true: a new review goes live at once; false: it waits for the admin
    mailLogImportedAt: Date, // set once the order histories were copied into the mail log
    // Home delivery (config/caseShipping.js DEFAULT_DELIVERY): mode "digital" | "physical", delivery charge, courier defaults.
    delivery: mongoose.Schema.Types.Mixed,
    offer: { enabled: Boolean, size: Number, type: { type: String, enum: ["free", "amount"] }, amountPaise: Number, repeat: Boolean },
  },
  { timestamps: true, collection: "case_file_settings" }
);

/* Any write to the row tells services/caseFiles/settings.js to forget its short-lived copy. */
let onWrite = () => {};
export const onSettingsWrite = (fn) => { onWrite = fn; };
schema.post(["updateOne", "updateMany", "findOneAndUpdate", "replaceOne"], () => onWrite());

export default mongoose.models.CaseFileSettings || mongoose.model("CaseFileSettings", schema);
