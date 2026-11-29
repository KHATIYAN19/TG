/*
  CA GUIDANCE PRODUCT: name and identifiers.

  name   what people SEE (emails, API messages, the frontend reads it from GET /api/ca/meta).
         Rename any time with CA_PRODUCT_NAME.
  slug   what the CODE uses (collections, cookies, Redis keys, /api/ca, token audience).
         Never change it after launch: it would orphan data and sign everyone out.
*/
const SLUG = "ca";
const DEFAULT_NAME = "Target Trek CA";

export const CA_PRODUCT = Object.freeze({
  slug: SLUG,
  get name() {
    return String(process.env.CA_PRODUCT_NAME || "").trim() || DEFAULT_NAME;
  },
});
