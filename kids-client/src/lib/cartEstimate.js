/*
  The cart's new figures the moment a quantity changes, worked from the server's last quote so the page
  doesn't wait for the next one. The same sums as backend/services/kids/orders/cart.js. For display
  only: the server's answer replaces them, and it alone decides what is charged.
*/
const sum = (lines, of) => lines.reduce((t, l) => t + of(l), 0);

const discountFor = (rule, subtotalPaise) => {
  if (!rule || !subtotalPaise || subtotalPaise < rule.minOrderPaise) return 0;
  let off = rule.type === "percent" ? Math.floor((subtotalPaise * rule.value) / 100) : rule.value;
  if (rule.maxDiscountPaise) off = Math.min(off, rule.maxDiscountPaise);
  off = Math.min(off, subtotalPaise);
  // At least Rs 1 is left to pay unless the order is fully free.
  const left = subtotalPaise - off;
  return left > 0 && left < 100 ? Math.max(0, subtotalPaise - 100) : off;
};

export function estimateQuote(quote, items, couponCode) {
  if (!quote) return quote;
  let changed = false;
  const lines = [];
  for (const line of quote.lines) {
    const item = items.find((i) => i.kind === line.kind && i.slug === line.slug);
    if (!item) { changed = true; continue; } // just removed
    // What is wrong with a line is for the server to say again.
    if (line.problem || item.quantity === line.quantity) { lines.push(line); continue; }
    changed = true;
    lines.push({ ...line, quantity: item.quantity, totalPaise: line.unitPricePaise * item.quantity });
  }
  const couponRemoved = Boolean(quote.couponCode) && !couponCode;
  if (!changed && !couponRemoved) return quote;

  const good = lines.filter((l) => !l.problem);
  const shipped = good.filter((l) => l.kind !== "printable");
  const subtotalPaise = sum(good, (l) => l.totalPaise);
  const shippedPaise = sum(shipped, (l) => l.totalPaise);
  const { abovePaise } = quote.freeDelivery;
  // The quote's delivery charge is 0 when it had nothing to post; removing lines can only lead there.
  const chargePaise = shipped.length ? quote.freeDelivery.chargePaise : 0;
  const free = (shipped.length > 0 && shipped.every((l) => l.freeShipping)) || (abovePaise > 0 && shippedPaise >= abovePaise);
  const shippingPaise = free || !shippedPaise ? 0 : chargePaise;
  const couponCodeNow = couponRemoved ? null : quote.couponCode;
  const discountPaise = couponCodeNow ? discountFor(quote.couponRule, subtotalPaise) : 0;

  return {
    ...quote,
    lines,
    couponCode: couponCodeNow,
    subtotalPaise,
    discountPaise,
    shippingPaise,
    totalPaise: subtotalPaise - discountPaise + shippingPaise,
    mrpSavingPaise: sum(good, (l) => (Math.max(l.mrpPaise || 0, l.unitPricePaise) - l.unitPricePaise) * l.quantity),
    printableOnly: lines.length > 0 && lines.every((l) => l.kind === "printable"),
    freeDelivery: {
      abovePaise,
      chargePaise,
      shortPaise: shippingPaise && abovePaise ? Math.max(0, abovePaise - shippedPaise) : 0,
      unlocked: !shippingPaise && shippedPaise > 0,
    },
  };
}
