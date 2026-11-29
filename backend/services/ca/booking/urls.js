import { BACKEND_URL } from "../../../config/urls.js";
import { CaError } from "../errors.js";

const clean = (v) => String(v || "").trim().replace(/\/+$/, "");

/* Where students are sent back after paying, and where emails point. Read at call time. */
export const siteUrl = () => {
  const url = clean(process.env.CA_FRONTEND_URL) || (process.env.NODE_ENV === "production" ? "" : "http://localhost:5175");
  if (!url) throw new CaError(503, "PAYMENTS_UNAVAILABLE", "Booking is not set up yet. Please try again later.");
  return url;
};

/* The gateways send the browser and their webhooks here. CA_BACKEND_URL if CA is served elsewhere. */
export const backendUrl = () => clean(process.env.CA_BACKEND_URL) || BACKEND_URL;
