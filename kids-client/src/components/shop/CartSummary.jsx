import { Check, CheckCircle, Tag, Truck } from "@phosphor-icons/react";

import { cart } from "../../lib/cart.js";
import { rupees } from "../../lib/money.js";
import Button from "../ui/Button.jsx";

const Row = ({ label, children, tone = "" }) => (
  <div className={`flex justify-between gap-3 ${tone}`}><dt>{label}</dt><dd className="font-extrabold">{children}</dd></div>
);

/* "Add ₹320 more for free delivery", with a truck driving along a bar. */
export function DeliveryProgress({ quote }) {
  const { abovePaise, chargePaise, shortPaise, unlocked } = quote.freeDelivery;
  if (!chargePaise) return null;
  if (unlocked) {
    return (
      <p className="flex items-center gap-2 rounded-2xl bg-mint-soft px-3 py-2 text-sm font-extrabold">
        <CheckCircle size={20} weight="fill" className="shrink-0 text-cta" aria-hidden="true" />
        Yay! Your delivery is free.
      </p>
    );
  }
  if (!abovePaise || !shortPaise) return null;
  const percent = Math.min(100, Math.round(((abovePaise - shortPaise) / abovePaise) * 100));
  return (
    <div className="rounded-2xl bg-sky-soft px-3 py-2">
      <p className="text-sm font-extrabold">Add <span className="text-primary">{rupees(shortPaise)}</span> more to get free delivery</p>
      <div role="progressbar" aria-label="Towards free delivery" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} className="relative my-2 h-1.5 rounded-full bg-surface">
        <div className="h-full rounded-full bg-cta transition-[width] duration-500" style={{ width: `${percent}%` }} />
        <span aria-hidden="true" className="absolute top-1/2 grid h-5 w-5 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-surface text-cta shadow-card transition-[left] duration-500" style={{ left: `${Math.min(94, Math.max(6, percent))}%` }}><Truck size={13} weight="fill" /></span>
      </div>
    </div>
  );
}

/*
  The coupons as steps on one line: what is applied now, and how much more unlocks a bigger saving.
  A coupon worth no more than a cheaper one is left off the line.
*/
export function CouponProgress({ quote, busy, checking }) {
  const { subtotalPaise, discountPaise } = quote;
  const steps = [];
  for (const o of [...quote.offers].sort((a, b) => a.minOrderPaise - b.minOrderPaise || b.unlockSavesPaise - a.unlockSavesPaise)) {
    if (o.unlockSavesPaise > (steps.at(-1)?.unlockSavesPaise || 0)) steps.push(o);
  }
  if (!steps.length || !subtotalPaise) return null;

  const reached = (o) => subtotalPaise >= o.minOrderPaise;
  const applied = discountPaise > 0 ? quote.couponCode : null;
  const next = steps.find((o) => !reached(o) && o.unlockSavesPaise > discountPaise);
  // Earned but not applied: the buyer removed it.
  const ready = !applied && quote.offers.filter((o) => o.eligible && reached(o) && o.savesPaise > 0).sort((a, b) => b.savesPaise - a.savesPaise)[0];

  // Three steps at most fit a phone: the last one earned and the two after it.
  const earned = steps.filter(reached).length;
  const from = Math.max(0, Math.min(earned - 1, steps.length - 3));
  const shown = steps.slice(from, from + 3);
  // Steps are spaced evenly, and the bar fills in proportion between one and the next.
  const done = shown.filter(reached).length;
  const low = done ? shown[done - 1].minOrderPaise : 0;
  const part = done < shown.length ? (subtotalPaise - low) / (shown[done].minOrderPaise - low) : 0;
  const percent = Math.min(100, Math.round(((done + part) / shown.length) * 100));

  return (
    <div className="rounded-2xl bg-grape-soft px-3 py-2">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-bold leading-snug">
          {applied && <span className="font-extrabold text-success">{applied} applied, you save {rupees(discountPaise)}. </span>}
          {ready && <span className="font-extrabold">Save {rupees(ready.savesPaise)} with {ready.code}. </span>}
          {next && <>Add <span className="text-primary">{rupees(next.minOrderPaise - subtotalPaise)}</span> more to save {rupees(next.unlockSavesPaise)} with <span className="text-primary">{next.code}</span></>}
        </p>
        {ready && <Button type="button" size="sm" variant="sun" className="shrink-0" busy={checking === ready.code} disabled={busy} onClick={() => cart.setCoupon(ready.code)}>Apply</Button>}
      </div>
      <div role="progressbar" aria-label="Towards your next coupon" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} className="relative mx-2.5 mt-2.5 h-1.5 rounded-full bg-surface">
        <div className="h-full rounded-full bg-primary transition-[width] duration-500" style={{ width: `${percent}%` }} />
        {shown.map((o, i) => (
          <span key={o.code} aria-hidden="true" className={`absolute top-1/2 grid h-4 w-4 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 border-primary ${reached(o) ? "bg-primary text-on-primary" : "bg-surface"}`} style={{ left: `${((i + 1) / shown.length) * 100}%` }}>
            {reached(o) && <Check size={10} weight="bold" />}
          </span>
        ))}
      </div>
      <ol className="mr-2.5 mt-1.5 flex pl-2.5">
        {shown.map((o) => (
          <li key={o.code} className="flex-1 text-right text-[0.65rem] font-bold leading-tight text-muted">
            <span className="font-extrabold text-ink">{rupees(o.unlockSavesPaise)} off</span>{o.minOrderPaise ? ` at ${rupees(o.minOrderPaise)}` : ""}
          </li>
        ))}
      </ol>
    </div>
  );
}

/* Offers the shop advertises: apply the ones earned, or see how much more is needed. */
export function CartOffers({ quote, busy, checking }) {
  if (!quote.offers.length) return null;
  return (
    <section aria-label="Offers for your cart" className="space-y-3">
      <h2 className="flex items-center gap-2 text-lg font-semibold"><Tag size={22} weight="duotone" className="text-primary" aria-hidden="true" /> Offers for you</h2>
      <ul className="grid gap-3 sm:grid-cols-2">
        {quote.offers.map((o) => {
          const applied = quote.couponCode === o.code;
          return (
            <li key={o.code} className={`ticket flex flex-col gap-2 rounded-2xl border-2 border-dashed px-5 py-4 ${applied ? "border-cta bg-mint-soft" : o.eligible ? "border-primary/40 bg-grape-soft" : "border-line bg-surface"}`}>
              <div className="flex items-center justify-between gap-2">
                <span className="rounded-lg bg-surface px-2.5 py-1 font-mono text-sm font-bold tracking-wider text-primary">{o.code}</span>
                {applied
                  ? <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => cart.setCoupon("")}>Remove</Button>
                  : <Button type="button" size="sm" variant={o.eligible ? "sun" : "outline"} busy={checking === o.code} disabled={busy || !o.eligible} onClick={() => cart.setCoupon(o.code)} aria-label={`Apply ${o.code}`}>Apply</Button>}
              </div>
              <p className="text-sm font-bold">{o.text}</p>
              <p className={`text-sm font-extrabold ${applied || o.eligible ? "text-success" : "text-muted"}`}>
                {applied ? `Applied. You save ${rupees(quote.discountPaise)}.` : o.eligible ? `You can save ${rupees(o.savesPaise)}` : `Add ${rupees(o.shortPaise)} more to unlock`}
              </p>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function CartTotals({ quote }) {
  const count = quote.lines.reduce((t, l) => t + (l.problem ? 0 : l.quantity), 0);
  const saved = quote.mrpSavingPaise + quote.discountPaise;
  return (
    <dl aria-live="polite" className="space-y-2.5">
      <Row label={`Items (${count})`}>{rupees(quote.subtotalPaise)}</Row>
      {quote.discountPaise > 0 && <Row label={`Coupon ${quote.couponCode}`} tone="text-success">− {rupees(quote.discountPaise)}</Row>}
      {!quote.printableOnly && <Row label="Delivery">{quote.shippingPaise ? rupees(quote.shippingPaise) : <span className="text-success">Free</span>}</Row>}
      <div className="flex items-baseline justify-between border-t border-dashed border-field-line/50 pt-3">
        <dt className="font-display text-lg font-semibold">To pay</dt><dd className="font-display text-3xl font-bold">{rupees(quote.totalPaise)}</dd>
      </div>
      {saved > 0 && <p className="rounded-xl bg-mint-soft px-3 py-2 text-center text-sm font-extrabold text-success">You save {rupees(saved)} on this order</p>}
    </dl>
  );
}
