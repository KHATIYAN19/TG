/*
  The only place a case-files total is worked out. client/src/caseFiles/pricing.js mirrors it so the checkout can show
  the same numbers; what is charged always comes from here.

  The offer: for every `size` cases in one order, either the cheapest case is free ("free") or a set amount comes off
  ("amount"). With `repeat` off it applies once per order.
*/
export const DEFAULT_PRICE_PAISE = 39900;
export const DEFAULT_OFFER = { enabled: true, size: 3, type: "free", amountPaise: 39900, repeat: true };
export const MAX_CART = 10;
const MIN_CHARGE_PAISE = 100;

export const offerGroups = (count, offer) => {
  if (!offer?.enabled || offer.size < 2) return 0;
  const groups = Math.floor(count / offer.size);
  return offer.repeat ? groups : Math.min(groups, 1);
};

/* The delivery charge of a physical order. Free once the order (after the offer) reaches `freeAbovePaise`. */
export const shippingFor = (afterOfferPaise, delivery) =>
  !delivery || delivery.mode !== "physical" ? 0 : delivery.freeAbovePaise > 0 && afterOfferPaise >= delivery.freeAbovePaise ? 0 : delivery.shippingPaise || 0;

export const quote = (pricesPaise, offer, delivery) => {
  const subtotalPaise = pricesPaise.reduce((sum, p) => sum + p, 0);
  const groups = offerGroups(pricesPaise.length, offer);
  let discount = 0;
  if (groups) {
    discount = offer.type === "amount" ? groups * offer.amountPaise : [...pricesPaise].sort((a, b) => a - b).slice(0, groups).reduce((sum, p) => sum + p, 0);
  }
  const discountPaise = Math.max(0, Math.min(discount, subtotalPaise - MIN_CHARGE_PAISE));
  const shippingPaise = shippingFor(subtotalPaise - discountPaise, delivery);
  return { subtotalPaise, discountPaise, shippingPaise, totalPaise: subtotalPaise - discountPaise + shippingPaise };
};
