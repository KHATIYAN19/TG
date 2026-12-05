/* Display copy of backend/services/caseFiles/pricing.js. Keep them the same: the server decides what is charged. */
export const MAX_CART = 10;
const MIN_CHARGE_PAISE = 100;

export const offerGroups = (count, offer) => {
  if (!offer?.enabled || offer.size < 2) return 0;
  const groups = Math.floor(count / offer.size);
  return offer.repeat ? groups : Math.min(groups, 1);
};

/* The delivery charge of a physical order: free once the order (after the offer) reaches `freeAbovePaise`. */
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

/* One line that describes the offer, or "" when there is none. */
export const offerTitle = (offer, rupees) => {
  if (!offer?.enabled) return "";
  if (offer.type === "amount") return `Buy ${offer.size} cases, get ${rupees(offer.amountPaise)} off`;
  return `Buy ${offer.size - 1} cases, get 1 free`;
};
