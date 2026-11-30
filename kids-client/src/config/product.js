/* The one support address shown to buyers. Change it here, or set VITE_SUPPORT_EMAIL (backend: KIDS_SUPPORT_EMAIL). */
export const SUPPORT_EMAIL = import.meta.env?.VITE_SUPPORT_EMAIL?.trim() || "help@thedoodle.in";

/*
  The brand, in one place. Every screen reads it from here.
  The logo is drawn from components/brand/art.js: changing the name needs a new drawing there too,
  and the same name in index.html, public/site.webmanifest and backend/config/kids.js.
*/
export const PRODUCT = Object.freeze({
  name: "thedoodle",
  domain: "thedoodle.in",
  url: "https://thedoodle.in",
  tagline: "Books and playful things for curious kids",
});
