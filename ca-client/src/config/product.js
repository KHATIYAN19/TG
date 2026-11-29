/*
  Product settings and the words on the brand panel.
  The live product name comes from the API (CA_PRODUCT_NAME in the backend). This value is only
  used until the API answers, or if it cannot be reached.
*/
const env = import.meta.env;

export const PRODUCT = Object.freeze({
  fallbackName: env.VITE_PRODUCT_NAME?.trim() || "Target Trek CA",
  supportEmail: env.VITE_SUPPORT_EMAIL?.trim() || "supporttargettrek@gmail.com",
  termsUrl: env.VITE_TERMS_URL?.trim() || "https://www.targettrek.in/terms-of-service",
  privacyUrl: env.VITE_PRIVACY_URL?.trim() || "https://www.targettrek.in/privacy-policy",
});

export const BRAND_PANEL = Object.freeze({
  headline: "Ask your own questions at every step of your CA journey.",
  // `icon` is a key of ICONS in components/auth/BrandPanel.jsx
  stages: [
    { icon: "start", title: "Foundation", text: "Not sure where to begin? Ask a guide." },
    { icon: "study", title: "Intermediate", text: "Talk through your plan and your doubts." },
    { icon: "work", title: "Articleship", text: "Get answers before you choose." },
    { icon: "final", title: "Final", text: "Clear what is worrying you before the exam." },
  ],
  note: "Your details stay private and are never sold.",
});
