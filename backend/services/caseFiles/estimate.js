/*
  "HOW LONG TO MY PINCODE?" The buyer types a pincode; Shiprocket's serviceability API says which couriers reach it and in how many days.
  Only a range of days is returned (never a courier's name or price). Answers are kept in memory (6 h; 10 min when Shiprocket couldn't answer),
  so a popular pincode costs one Shiprocket call, and a slow answer never holds up the page for long.
*/
import * as sr from "../kids/fulfilment/shiprocketClient.js";
import { deliverySettings } from "./settings.js";
import { clog, errorFields } from "./logger.js";

const GOOD_MS = 6 * 3600_000;
const BAD_MS = 10 * 60_000;
const MAX = 3000;
const cache = new Map(); // "pickup>delivery" -> { at, ttl, value }
const pending = new Map();
let pickupPin = null; // { at, name, value }

/* Where parcels leave from: the admin's pincode, else the chosen pickup place's own pincode from Shiprocket. */
const pickupPincode = async () => {
  const settings = await deliverySettings();
  if (settings.pickupPincode) return settings.pickupPincode;
  const name = settings.pickupLocation || process.env.SHIPROCKET_PICKUP_LOCATION || "";
  if (pickupPin && pickupPin.name === name && Date.now() - pickupPin.at < 3600_000) return pickupPin.value;
  const places = await sr.pickupLocations();
  const place = (name && places.find((p) => p.name === name)) || (places.length === 1 ? places[0] : null);
  const value = /^[1-9]\d{5}$/.test(place?.pincode || "") ? place.pincode : "";
  pickupPin = { at: Date.now(), name, value };
  return value;
};

const shape = (list) => {
  if (!list.length) return { ok: true, serviceable: false };
  const days = list.map((c) => c.days).filter((d) => Number.isFinite(d) && d > 0).sort((a, b) => a - b);
  const etds = list.map((c) => String(c.etd || "")).filter(Boolean);
  const fastest = days[0] || null;
  // a range from the quickest to a typical option: not one lucky courier, not the slowest
  const slow = days.length ? days[Math.min(days.length - 1, Math.ceil(days.length / 2))] : null;
  return { ok: true, serviceable: true, minDays: fastest, maxDays: slow && fastest && slow >= fastest ? slow : fastest, etd: etds[0] || "" };
};

export const estimateFor = async (deliveryPincode) => {
  const settings = await deliverySettings();
  if (settings.mode !== "physical") return { ok: false, reason: "NOT_DELIVERED", message: "Home delivery isn't on for this shop." };
  if (!sr.shiprocketConfigured()) return { ok: false, reason: "UNAVAILABLE", message: "We can't estimate delivery time right now." };
  let from;
  try { from = await pickupPincode(); } catch (error) { clog.warn("estimate_pickup_failed", errorFields(error)); return { ok: false, reason: "UNAVAILABLE", message: "We can't estimate delivery time right now." }; }
  if (!from) return { ok: false, reason: "UNAVAILABLE", message: "We can't estimate delivery time right now." };

  const key = `${from}>${deliveryPincode}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < hit.ttl) return hit.value;
  if (pending.has(key)) return pending.get(key);
  const job = (async () => {
    try {
      const list = await sr.courierRates({ pickupPincode: from, deliveryPincode, weightKg: settings.package.weightKg });
      const value = shape(list);
      if (cache.size > MAX) cache.clear();
      cache.set(key, { at: Date.now(), ttl: GOOD_MS, value });
      return value;
    } catch (error) {
      clog.warn("estimate_failed", { deliveryPincode, ...errorFields(error) });
      // a "no courier" refusal is an answer; anything else is only "try later"
      const value = error instanceof sr.ShiprocketError && error.sure && error.status !== 401 && error.status !== 403 ? { ok: true, serviceable: false } : { ok: false, reason: "UNAVAILABLE", message: "We couldn't check just now. Please try again in a moment." };
      cache.set(key, { at: Date.now(), ttl: value.ok ? GOOD_MS : BAD_MS, value });
      return value;
    } finally {
      pending.delete(key);
    }
  })();
  pending.set(key, job);
  return job;
};
