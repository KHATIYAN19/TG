import CaseFileSettings, { onSettingsWrite } from "../../models/caseFiles/CaseFileSettings.js";
import { DEFAULT_OFFER, DEFAULT_PRICE_PAISE } from "./pricing.js";
import { DEFAULT_DELIVERY, DELIVERY_MODES } from "../../config/caseShipping.js";

/*
  The settings row is read on almost every request (the shop, checkout, mail, payments) and rarely changes.
  One copy is kept for a few seconds, and an admin's save clears it (forgetSettings), so a read costs no database round trip.
*/
const TTL_MS = 5000;
let cached = null; // { at, value, pending }

export const forgetSettings = () => { cached = null; };
onSettingsWrite(forgetSettings);

export const savedSettings = async () => {
  if (cached?.value && Date.now() - cached.at < TTL_MS) return cached.value;
  if (cached?.pending) return cached.pending;
  const pending = CaseFileSettings.findOne({ key: "main" }).lean().then((value) => {
    const row = value || {};
    cached = { at: Date.now(), value: row };
    return row;
  }).catch((error) => {
    cached = null;
    throw error;
  });
  cached = { at: 0, value: cached?.value, pending };
  return pending;
};

const clamp = (n, min, max, fallback) => (Number.isFinite(Number(n)) ? Math.min(max, Math.max(min, Number(n))) : fallback);

/** The delivery settings with every missing value filled in. */
export const deliveryFrom = (saved) => {
  const d = saved?.delivery || {};
  const pkg = { ...DEFAULT_DELIVERY.package, ...(d.package || {}) };
  return {
    mode: DELIVERY_MODES.includes(d.mode) ? d.mode : DEFAULT_DELIVERY.mode,
    shippingPaise: clamp(d.shippingPaise, 0, 10_000_000, 0),
    freeAbovePaise: clamp(d.freeAbovePaise, 0, 10_000_000, 0),
    includePdf: d.includePdf !== false,
    autoBook: d.autoBook === true,
    pickupLocation: String(d.pickupLocation || "").slice(0, 80),
    pickupPincode: /^[1-9]\d{5}$/.test(String(d.pickupPincode || "")) ? String(d.pickupPincode) : "",
    package: { weightKg: clamp(pkg.weightKg, 0.05, 50, 0.5), lengthCm: clamp(pkg.lengthCm, 1, 200, 30), breadthCm: clamp(pkg.breadthCm, 1, 200, 22), heightCm: clamp(pkg.heightCm, 0.5, 200, 3) },
    emailBuyer: d.emailBuyer !== false,
    remindAfterHours: clamp(d.remindAfterHours, 0, 720, 24),
  };
};

export const deliverySettings = async () => deliveryFrom(await savedSettings());

/** The admin's price and offer; the defaults until something is saved. */
export const shopSettings = async () => {
  const saved = await savedSettings();
  return {
    defaultPricePaise: saved?.defaultPricePaise || DEFAULT_PRICE_PAISE,
    offer: { ...DEFAULT_OFFER, ...(saved?.offer?.size ? saved.offer : {}) },
    delivery: deliveryFrom(saved),
  };
};

export const publicOffer = ({ enabled, size, type, amountPaise, repeat }) => ({ enabled, size, type, amountPaise, repeat });

/** What the shop page may know: no courier details. */
export const publicDelivery = (d) => ({ mode: d.mode, shippingPaise: d.mode === "physical" ? d.shippingPaise : 0, freeAbovePaise: d.mode === "physical" ? d.freeAbovePaise : 0, includePdf: d.includePdf });
