/*
  The only place the website reads payment settings. It names a PREFERRED gateway
  (VITE_PAYMENT_GATEWAY = razorpay | cashfree). The backend holds the keys, decides which gateway
  really charges, and says whether it is in test or live mode.
*/
const wanted = String(import.meta.env.VITE_PAYMENT_GATEWAY || "").trim().toLowerCase().replace(/^"|"$/g, "");

export const preferredGateway = ["razorpay", "cashfree"].includes(wanted) ? wanted : undefined;
