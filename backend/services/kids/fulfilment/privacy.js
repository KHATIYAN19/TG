/* Keeps where a parcel really comes from away from buyers. */
import { ALWAYS_HIDDEN } from "../../../config/kidsFulfilment.js";
import { KidsError } from "../errors.js";

/* "Mee-sho" and "MEE SHO" count too. */
const plain = (text) => String(text || "").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

export const hiddenWords = (settings, parcel) =>
  [...ALWAYS_HIDDEN, ...(settings?.fulfilment?.hiddenWords || []), parcel?.supplier?.name]
    .map(plain)
    .filter((word) => word.length >= 3);

export const leaks = (text, words) => {
  const value = plain(text);
  return Boolean(value) && words.some((word) => value.includes(word));
};

/* For anything staff type that a buyer will read: refuse, so they know and can reword it. */
export const assertSafe = (fields, words) => {
  for (const [path, value] of Object.entries(fields)) {
    if (value && leaks(value, words)) {
      const message = "Buyers can see this, so it can't name the supplier or booking service.";
      throw new KidsError(400, "VALIDATION_ERROR", message, { issues: [{ path, message }] });
    }
  }
};

/* For anything shown to a buyer: drop it silently if it gives the source away. */
export const safeOr = (text, words, fallback = "") => (leaks(text, words) ? fallback : text || fallback);
