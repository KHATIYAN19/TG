/* The server's price for what is in the cart, asked again whenever the cart changes. */
import { useCallback, useEffect, useRef, useState } from "react";

import { checkoutApi } from "../api/checkout.js";
import { useAuth } from "../auth/AuthContext.jsx";
import { cart, useCart } from "../lib/cart.js";
import { estimateQuote } from "../lib/cartEstimate.js";
import { useLiveRefresh } from "./useLiveRefresh.js";

/* `live: false` pauses the checks made while the page stays open (during payment). */
export function useCartQuote(email, { live = true } = {}) {
  const { items, couponCode } = useCart();
  const { status } = useAuth();
  const [state, setState] = useState({ loading: true, quote: null, error: null });
  const request = useRef(0);
  const key = JSON.stringify([items, couponCode]);

  // `silent` is a background check: nothing on the page shows that it is happening, or that it failed.
  const load = useCallback(({ silent } = {}) => {
    if (status === "loading") return undefined;
    const mine = ++request.current;
    if (!silent) setState((s) => ({ ...s, loading: true, error: null }));
    return checkoutApi
      .cartQuote({ items, ...(couponCode ? { couponCode } : {}), ...(email ? { email } : {}) }, status === "authed")
      .then(
        (quote) => {
          if (mine !== request.current) return;
          setState({ loading: false, quote, error: null });
          cart.sync(quote.lines);
        },
        (error) => { if (mine === request.current) setState((s) => ({ ...s, loading: false, error: silent ? s.error : error })); }
      );
  }, [key, status]); // eslint-disable-line react-hooks/exhaustive-deps

  // The first price is asked at once; after that a very short wait, so tapping + several times asks once.
  const priced = Boolean(state.quote);
  useEffect(() => {
    const timer = setTimeout(load, priced ? 120 : 0);
    return () => clearTimeout(timer);
  }, [load]);

  useLiveRefresh(() => load({ silent: true }), live && items.length > 0);

  // Prices and totals follow a tap straight away; the server's figures replace them when they arrive.
  const quote = estimateQuote(state.quote, items, couponCode);

  return { ...state, quote, reload: load, items, couponCode };
}
