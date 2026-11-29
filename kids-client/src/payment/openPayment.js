/* Opens the payment window for an order the server has started, and says how it ended. */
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
export const openPayment = async ({ checkout, description, prefill, verify }) => {
  const outcome = await runCheckout({
    checkout,
    name: PRODUCT.name,
    description,
    theme: brandColor(),
    prefill,
    onPaid: async (proof) => {
      // Money may have moved: whatever happens here, go to the result page, which asks again.
      await verify(proof).catch(() => {});
      return { status: "paid" };
    },
  });
  if (outcome.status !== "dismissed") return outcome;
  // A UPI payment can finish after the window is closed, so check before saying it wasn't paid.
  const check = await verify().catch(() => null);
  return check?.state === "paid" ? { status: "paid" } : outcome;
};
