/* Opens the payment window for an order the server has started, and says how it ended. */
import toast from "react-hot-toast";

import { PRODUCT } from "../config/product.js";
import { runCheckout } from "./checkoutRunner.js";

/* The payment window takes the theme's own button color. */
const brandColor = () => {
  const parts = getComputedStyle(document.documentElement).getPropertyValue("--primary").trim().split(/\s+/).map(Number);
  return `#${parts.map((n) => n.toString(16).padStart(2, "0")).join("")}`;
};

/*
  verify(proof?) asks our server about the order.
  Returns { status: "paid" | "failed" | "dismissed" | "redirect", message? }.
*/
const TOAST = { id: "payment" };

/* Only the server's answer counts as paid, so nothing else is announced as a success. */
const announce = (outcome, confirmed) => {
  if (confirmed) toast.success("Payment received.", TOAST);
  else if (outcome.status === "paid") toast("Confirming your payment…", TOAST);
  else if (outcome.status === "failed") toast.error(outcome.message, TOAST);
  else if (outcome.status === "dismissed") toast("Payment not completed.", TOAST);
};

export const openPayment = async ({ checkout, description, prefill, verify }) => {
  let confirmed = false;
  const outcome = await runCheckout({
    checkout,
    name: PRODUCT.name,
    description,
    theme: brandColor(),
    prefill,
    onPaid: async (proof) => {
      // Money may have moved: whatever happens here, go to the result page, which asks again.
      confirmed = (await verify(proof).catch(() => null))?.state === "paid";
      return { status: "paid" };
    },
  });
  if (outcome.status !== "dismissed") {
    announce(outcome, confirmed);
    return outcome;
  }
  // A UPI payment can finish after the window is closed, so check before saying it wasn't paid.
  const check = await verify().catch(() => null);
  const result = check?.state === "paid" ? { status: "paid" } : outcome;
  announce(result, result.status === "paid");
  return result;
};
