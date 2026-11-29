import { useEffect, useState } from "react";

import { ordersApi } from "../api/orders.js";
import { useAuth } from "../auth/AuthContext.jsx";
import { boughtOnThisDevice } from "../lib/orderKeys.js";

// One request per signed-in parent, shared by every card on the screen.
let cache = { user: null, request: null };
const fromAccount = (userId) => {
  if (cache.user !== userId) {
    cache = { user: userId, request: ordersApi.books().then((r) => r.slugs) };
    cache.request.catch(() => { cache = { user: null, request: null }; });
  }
  return cache.request;
};
export const forgetPurchased = () => { cache = { user: null, request: null }; };

/* Slugs of the books this visitor bought: from their account, and from orders made on this device. */
export function usePurchased() {
  const { status, user } = useAuth();
  const [slugs, setSlugs] = useState(() => new Set(boughtOnThisDevice()));

  useEffect(() => {
    let current = true;
    const here = boughtOnThisDevice();
    setSlugs(new Set(here));
    if (status === "authed") fromAccount(user.id).then((mine) => current && setSlugs(new Set([...mine, ...here])), () => {});
    return () => { current = false; };
  }, [status, user?.id]);

  return slugs;
}
