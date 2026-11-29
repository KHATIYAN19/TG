/* The server's price for what is in the cart, asked again whenever the cart changes. */
import { useCallback, useEffect, useRef, useState } from "react";

import { checkoutApi } from "../api/checkout.js";
import { useAuth } from "../auth/AuthContext.jsx";
import { useCart } from "../lib/cart.js";

export function useCartQuote(email) {
  const { items, couponCode } = useCart();
  const { status } = useAuth();
  const [state, setState] = useState({ loading: true, quote: null, error: null });
  const request = useRef(0);
  const key = JSON.stringify([items, couponCode]);

  const load = useCallback(() => {
    if (status === "loading") return undefined;
    const mine = ++request.current;
    setState((s) => ({ ...s, loading: true, error: null }));
    return checkoutApi
      .cartQuote({ items, ...(couponCode ? { couponCode } : {}), ...(email ? { email } : {}) }, status === "authed")
      .then(
        (quote) => { if (mine === request.current) setState({ loading: false, quote, error: null }); },
        (error) => { if (mine === request.current) setState((s) => ({ ...s, loading: false, error })); }
      );
  }, [key, status]); // eslint-disable-line react-hooks/exhaustive-deps

  // A short wait, so tapping + several times asks once.
  useEffect(() => {
    const timer = setTimeout(load, 250);
    return () => clearTimeout(timer);
  }, [load]);

  return { ...state, reload: load, items, couponCode };
}
