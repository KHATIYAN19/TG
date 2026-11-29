/*
  The cart, kept on this device. It holds only WHAT and HOW MANY: names, prices and totals always
  come from the server, so nothing stored here can change what is charged.
*/
import { useSyncExternalStore } from "react";

const STORE = "kids.cart";
const PENDING = "kids.cartOrder"; // an order started from this cart, so it is emptied once that order is paid
const MAX_LINES = 30;

const read = () => {
  try {
    const found = JSON.parse(localStorage.getItem(STORE));
    return Array.isArray(found?.items) ? { items: found.items, couponCode: found.couponCode || "" } : null;
  } catch { return null; }
};

let state = read() || { items: [], couponCode: "" };
const listeners = new Set();

const commit = (next) => {
  state = next;
  try { localStorage.setItem(STORE, JSON.stringify(next)); } catch { /* storage blocked: the cart lasts while the page is open */ }
  listeners.forEach((fn) => fn());
};

// Another tab changed the cart.
if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => {
    if (e.key !== STORE) return;
    state = read() || { items: [], couponCode: "" };
    listeners.forEach((fn) => fn());
  });
}

const same = (a, b) => a.kind === b.kind && a.slug === b.slug;

export const cart = {
  add(item, quantity = 1) {
    const found = state.items.find((i) => same(i, item));
    if (!found && state.items.length >= MAX_LINES) return false;
    commit({
      ...state,
      items: found
        ? state.items.map((i) => (same(i, item) ? { ...i, quantity: i.quantity + quantity } : i))
        : [...state.items, { kind: item.kind, slug: item.slug, quantity }],
    });
    return true;
  },
  setQuantity(item, quantity) {
    if (quantity < 1) return this.remove(item);
    return commit({ ...state, items: state.items.map((i) => (same(i, item) ? { ...i, quantity } : i)) });
  },
  remove(item) { commit({ ...state, items: state.items.filter((i) => !same(i, item)) }); },
  setCoupon(couponCode) { commit({ ...state, couponCode }); },
  clear() { commit({ items: [], couponCode: "" }); },
  started(orderId) { try { localStorage.setItem(PENDING, orderId); } catch { /* storage blocked */ } },
  /* Empties the cart when the order made from it (or its restart) has been paid. */
  paid(orderIds) {
    try {
      const pending = localStorage.getItem(PENDING);
      if (!pending || !orderIds.includes(pending)) return;
      localStorage.removeItem(PENDING);
      this.clear();
    } catch { /* storage blocked */ }
  },
};

const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
export const useCart = () => useSyncExternalStore(subscribe, () => state);
export const useCartCount = () => useCart().items.reduce((t, i) => t + i.quantity, 0);
export const useInCart = (kind, slug) => useCart().items.find((i) => i.kind === kind && i.slug === slug)?.quantity || 0;
