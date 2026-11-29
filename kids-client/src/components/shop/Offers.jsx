/* Today's offers as coupon tickets, plus the free-delivery ticket. */
import { useState } from "react";
import { Check, Copy, Truck } from "@phosphor-icons/react";

import { rupees } from "../../lib/money.js";

const TONES = ["bg-sun-soft", "bg-grape-soft", "bg-coral-soft", "bg-sky-soft"];

function Code({ code }) {
  const [copied, setCopied] = useState(false);
  return (
    <button type="button" aria-label={`Copy coupon code ${code}`} onClick={() => navigator.clipboard?.writeText(code).then(() => setCopied(true), () => {})}
      className="inline-flex min-h-9 items-center gap-2 rounded-xl border-2 border-dashed border-primary/40 bg-surface px-3 font-mono text-sm font-bold tracking-wider text-primary">
      {code} {copied ? <Check size={14} weight="bold" aria-hidden="true" /> : <Copy size={14} weight="bold" aria-hidden="true" />}
    </button>
  );
}

export default function ShopOffers({ info, compact }) {
  const free = info?.delivery.freeAbovePaise;
  const showFree = free > 0 && info.delivery.chargePaise > 0;
  if (!info || (!showFree && !info.offers.length)) return null;
  return (
    <ul aria-label="Offers" className={compact ? "space-y-3" : "grid gap-3 lg:grid-cols-3"}>
      {showFree && (
        <li className="ticket flex items-center gap-4 rounded-2xl bg-mint-soft px-6 py-4">
          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-surface text-cta"><Truck size={26} weight="duotone" aria-hidden="true" /></span>
          <div className="min-w-0">
            <p className="font-display text-lg font-semibold leading-tight">Free delivery</p>
            <p className="text-sm text-muted">On cart orders above {rupees(free)}. Below that, {rupees(info.delivery.chargePaise)}.</p>
          </div>
        </li>
      )}
      {info.offers.map((o, i) => (
        <li key={o.code} className={`ticket flex flex-col justify-center gap-2 rounded-2xl px-6 py-4 ${TONES[i % TONES.length]}`}>
          <p className="text-sm font-extrabold leading-snug">{o.text}</p>
          <div><Code code={o.code} /></div>
        </li>
      ))}
    </ul>
  );
}
