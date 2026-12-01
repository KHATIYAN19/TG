/* Keeps the cart within what can be had while the shopper is elsewhere in the shop. */
import { useCallback, useEffect } from "react";

import { checkoutApi } from "../api/checkout.js";
import { useAuth } from "../auth/AuthContext.jsx";
import { cart, useCart } from "../lib/cart.js";
import { useLiveRefresh } from "./useLiveRefresh.js";

export function useCartSync(pathname) {
  const { items } = useCart();
  const { status } = useAuth();
  // The cart pages price the cart themselves; after paying, the stock just taken is the buyer's own.
  const enabled = items.length > 0 && status !== "loading" && !/^\/(cart|payment)(\/|$)/.test(pathname);
  const key = JSON.stringify(items);

  const check = useCallback(() => {
    checkoutApi.cartQuote({ items: JSON.parse(key) }, status === "authed").then(
      (quote) => cart.sync(quote.lines),
      () => {} // tried again on the next round
    );
  }, [key, status]);

  useEffect(() => {
    if (!enabled) return undefined;
    const timer = setTimeout(check, 500);
    return () => clearTimeout(timer);
  }, [check, enabled, pathname]);
  useLiveRefresh(check, enabled);
}
