import { CheckCircle, Tag, Truck } from "@phosphor-icons/react";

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
      <p className="flex items-center gap-3 rounded-3xl bg-mint-soft p-4 font-extrabold">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-cta text-on-cta"><CheckCircle size={26} weight="fill" aria-hidden="true" /></span>
        Yay! Your delivery is free.
      </p>
    );
  }
  if (!abovePaise || !shortPaise) return null;
  const percent = Math.min(100, Math.round(((abovePaise - shortPaise) / abovePaise) * 100));
  return (
    <div className="rounded-3xl bg-sky-soft p-4">
      <p className="font-extrabold">Add <span className="text-primary">{rupees(shortPaise)}</span> more to get free delivery</p>
      <div role="progressbar" aria-label="Towards free delivery" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} className="relative mt-4 h-3 rounded-full bg-surface">
        <div className="h-full rounded-full bg-cta transition-[width] duration-500" style={{ width: `${percent}%` }} />
        <span aria-hidden="true" className="absolute top-1/2 grid h-9 w-9 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-surface text-cta shadow-card transition-[left] duration-500" style={{ left: `${Math.min(94, Math.max(6, percent))}%` }}><Truck size={20} weight="fill" /></span>
      </div>
    </div>
  );
}

/* Offers the shop advertises: apply the ones earned, or see how much more is needed. */
export function CartOffers({ quote, busy }) {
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
                  : <Button type="button" size="sm" variant={o.eligible ? "sun" : "outline"} disabled={busy || !o.eligible} onClick={() => cart.setCoupon(o.code)} aria-label={`Apply ${o.code}`}>Apply</Button>}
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
