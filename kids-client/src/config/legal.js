/*
  The facts and promises printed on the policy pages. Check each one before launch.
  Business details are left out of the pages until they are filled in: they are never made up.
*/
const env = (key) => String(import.meta.env?.[key] || "").trim();

export const POLICY_UPDATED = "29 November 2026"; // change whenever a policy's meaning changes

export const BUSINESS = Object.freeze({
  legalName: env("VITE_LEGAL_NAME"),
  address: env("VITE_LEGAL_ADDRESS"),
  gstin: env("VITE_LEGAL_GSTIN"),
  phone: env("VITE_SUPPORT_PHONE"),
  grievanceOfficer: env("VITE_GRIEVANCE_OFFICER_NAME"),
});

export const PROMISES = Object.freeze({
  acknowledgeHours: 48, // complaints are acknowledged within this
  resolveDays: 30, // and resolved within this (E-Commerce Rules, 2020)
  refundStartDays: 7, // working days to send a refund once it is approved or due
  bankDays: "5 to 7", // working days a bank usually takes after that
});
