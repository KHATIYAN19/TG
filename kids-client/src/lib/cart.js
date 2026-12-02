/*
  The cart, kept on this device. It holds only WHAT and HOW MANY: names, prices and totals always
  come from the server, so nothing stored here can change what is charged.

  `limits` is the most of each item the server last said can be had (0 = sold out), and `notes` says
  why a quantity was lowered. Quantities never go above the limit.

  The best coupon the cart has earned is applied by itself. A code the buyer chose is left alone
  (`couponByHand`), removing a coupon stops this (`autoOff`), and codes the server turned down for this
  buyer aren't tried again (`refused`).
*/
import { useSyncExternalStore } from "react";
import toast from "react-hot-toast";

import { trackAddToCart } from "./metaPixel.js";
import { rupees } from "./money.js";

const STORE = "kids.cart";
const PENDING = "kids.cartOrder"; // an order started from this cart, so it is emptied once that order is paid
const MAX_LINES = 30;

const EMPTY = { items: [], couponCode: "", couponByHand: false, autoOff: false, refused: [], limits: {}, notes: {} };

const read = () => {
  try {
    const found = JSON.parse(localStorage.getItem(STORE));
    if (!Array.isArray(found?.items)) return null;
    const couponCode = found.couponCode || "";
    return {
      items: found.items, couponCode, couponByHand: found.couponByHand ?? Boolean(couponCode), autoOff: Boolean(found.autoOff),
      refused: found.refused || [], limits: found.limits || {}, notes: found.notes || {},
    };
  } catch { return null; }
};

let state = read() || EMPTY;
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
    state = read() || EMPTY;
    listeners.forEach((fn) => fn());
  });
}

const same = (a, b) => a.kind === b.kind && a.slug === b.slug;
const keyOf = ({ kind, slug }) => `${kind}:${slug}`;
const without = (object, key) => { const { [key]: _, ...rest } = object; return rest; };

/* One cart toast at a time, so tapping + several times doesn't stack messages. */
const say = (text) => toast.success(text, { id: "cart" });
const warn = (text) => toast.error(text, { id: "cart" });

/* The lowest of what the page showing the item allows and what the server last said. */
const capFor = (item, max) => Math.min(max ?? Infinity, state.limits[keyOf(item)] ?? Infinity);
const noMore = (cap) => warn(cap > 0 ? `Only ${cap} available.` : "Sold out.");

export const cart = {
  add(item, quantity = 1, max) {
    const found = state.items.find((i) => same(i, item));
    if (!found && state.items.length >= MAX_LINES) {
      warn("Your cart is full.");
      return false;
    }
    const cap = capFor(item, max);
    const had = found?.quantity || 0;
    const next = Math.min(had + quantity, cap);
    if (next <= had) {
      noMore(cap);
      return false;
    }
    commit({
      ...state,
      items: found
        ? state.items.map((i) => (same(i, item) ? { ...i, quantity: next } : i))
        : [...state.items, { kind: item.kind, slug: item.slug, quantity: next }],
      notes: without(state.notes, keyOf(item)),
    });
    trackAddToCart({ id: item.slug }); // Meta pixel
    if (next < had + quantity) warn(`Only ${cap} available, so your cart has ${next}.`);
    else say(found ? "Cart updated." : "Added to cart.");
    return true;
  },
  setQuantity(item, quantity, max) {
    if (quantity < 1) return this.remove(item);
    const had = state.items.find((i) => same(i, item))?.quantity || 0;
    const cap = capFor(item, max);
    // Going down is always allowed; going up stops at the limit.
    const next = quantity > had ? Math.max(had, Math.min(quantity, cap)) : quantity;
    if (next === had) return noMore(cap);
    commit({ ...state, items: state.items.map((i) => (same(i, item) ? { ...i, quantity: next } : i)), notes: without(state.notes, keyOf(item)) });
    return say("Cart updated.");
  },
  remove(item) {
    const key = keyOf(item);
    commit({ ...state, items: state.items.filter((i) => !same(i, item)), limits: without(state.limits, key), notes: without(state.notes, key) });
    say("Removed from cart.");
  },
  /*
    Applies what the server says can be had (the lines of a cart quote): a quantity above the limit is
    lowered to it. A sold-out line keeps its place, shows 0 and comes back if stock does.
  */
  sync(lines) {
    const limits = { ...state.limits };
    const notes = { ...state.notes };
    let { items } = state;
    let message = "";
    let changed = false;
    for (const line of lines) {
      const key = keyOf(line);
      const item = items.find((i) => same(i, line));
      // An answer about an older quantity is out of date: the next one will say.
      if (!item || item.quantity !== line.quantity || typeof line.maxQuantity !== "number") continue;
      const limit = line.maxQuantity;
      const name = line.title || "an item";
      if (limits[key] !== limit) {
        if (limit === 0) {
          message = `${name} is sold out.`;
          delete notes[key];
        }
        limits[key] = limit;
        changed = true;
      }
      if (limit > 0 && item.quantity > limit) {
        const why = line.problem?.code === "QUANTITY_LIMIT" ? `You can order up to ${limit}` : `Only ${limit} available now`;
        notes[key] = `${why}, so we changed your quantity from ${item.quantity} to ${limit}.`;
        message = `${name}: ${notes[key]}`;
        items = items.map((i) => (same(i, line) ? { ...i, quantity: limit } : i));
        changed = true;
      }
    }
    if (!changed) return;
    commit({ ...state, items, limits, notes });
    if (message) warn(message);
  },
  setCoupon(couponCode) {
    commit({ ...state, couponCode, couponByHand: Boolean(couponCode), autoOff: !couponCode, refused: state.refused.filter((c) => c !== couponCode) });
    // Whether a new code works is only known once the cart is priced again; the cart page shows that.
    if (!couponCode) say("Coupon removed.");
  },
  /* Drops a typed code that didn't work. The buyer turned nothing down, so the best coupon may apply again. */
  dismissCoupon() { commit({ ...state, couponCode: "", couponByHand: false, autoOff: false }); },
  /* Takes the server's answer to a quote asked with `asked` and applies the coupon that saves the most. */
  autoCoupon(quote, asked) {
    const current = state.couponCode;
    if (state.autoOff || (state.couponByHand && current) || asked !== current || !state.items.length) return;
    let { refused } = state;
    // Earned by the cart's total, yet turned down: it can't be used by this buyer.
    if (quote.couponError && quote.offers.some((o) => o.code === current && o.eligible)) refused = [...new Set([...refused, current])];
    const usable = quote.offers.filter((o) => o.eligible && o.savesPaise > 0 && !refused.includes(o.code));
    const best = usable.reduce((a, b) => (!a || b.savesPaise > a.savesPaise || (b.savesPaise === a.savesPaise && b.code === current) ? b : a), null);
    const couponCode = best?.code || "";
    if (couponCode === current && refused === state.refused) return;
    commit({ ...state, couponCode, couponByHand: false, refused });
    if (best && couponCode !== current) say(`${couponCode} applied. You save ${rupees(best.savesPaise)}.`);
  },
  /* An order was refused over a coupon the cart applied by itself: drop it so the next best can be tried. */
  refuseCoupon(code) {
    if (state.couponByHand || state.couponCode !== code) return;
    commit({ ...state, couponCode: "", refused: [...new Set([...state.refused, code])] });
  },
  clear() { commit(EMPTY); },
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
/* Sold-out items count as 0. */
export const useCartCount = () => {
  const { items, limits } = useCart();
  return items.reduce((t, i) => t + (limits[keyOf(i)] === 0 ? 0 : i.quantity), 0);
};
export const useCartLimit = (kind, slug) => useCart().limits[`${kind}:${slug}`];
export const useInCart = (kind, slug) => useCart().items.find((i) => i.kind === kind && i.slug === slug)?.quantity || 0;
