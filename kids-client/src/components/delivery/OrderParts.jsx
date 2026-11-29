/* The building blocks of an order card. */
import { useState } from "react";
import { Check, Copy, Package } from "@phosphor-icons/react";

import { rupees } from "../../lib/money.js";

export function OrderId({ id }) {
  const [copied, setCopied] = useState(false);
  return (
    <button type="button" title="Copy order ID" aria-label={`Copy order ID ${id}`} onClick={() => navigator.clipboard?.writeText(id).then(() => setCopied(true), () => {})}
      className="flex min-w-0 max-w-full items-center gap-1.5 text-left font-mono text-sm font-bold hover:text-primary">
      <span className="truncate">{id}</span>
      {copied ? <Check size={14} weight="bold" className="shrink-0 text-success" aria-hidden="true" /> : <Copy size={14} weight="bold" className="shrink-0" aria-hidden="true" />}
    </button>
  );
}

export const Meta = ({ label, children, className = "" }) => (
  <div className={`min-w-0 ${className}`}>
    <p className="text-[0.68rem] font-extrabold uppercase tracking-wider text-muted">{label}</p>
    <div className="font-extrabold">{children}</div>
  </div>
);

/* Up to four pictures of what is in the order. */
export function Thumbs({ items }) {
  const shown = items.slice(0, 4);
  const more = items.length - shown.length;
  return (
    <ul aria-hidden="true" className="flex gap-2">
      {shown.map((item, i) => (
        <li key={item.lineId || item.bookSlug || i} className={`relative grid h-16 w-16 shrink-0 grid-cols-1 grid-rows-1 place-items-center rounded-2xl border border-line bg-sky-soft sm:h-20 sm:w-20 ${item.activeQuantity === 0 ? "opacity-40 grayscale" : ""}`}>
          {item.cover?.url
            ? <img src={item.cover.variants?.[0]?.url || item.cover.url} alt="" loading="lazy" className="h-full w-full rounded-2xl object-contain p-1" />
            : <Package size={26} weight="duotone" className="text-primary" />}
          {item.quantity > 1 && <span className="absolute -right-1.5 -top-1.5 grid h-6 min-w-6 place-items-center rounded-full bg-primary px-1 text-xs font-extrabold text-on-primary">{item.quantity}</span>}
        </li>
      ))}
      {more > 0 && <li className="grid h-16 w-16 shrink-0 place-items-center rounded-2xl bg-surface-2 font-display text-lg font-bold sm:h-20 sm:w-20">+{more}</li>}
    </ul>
  );
}

export const Box = ({ title, Icon, children, action }) => (
  <section aria-label={title} className="rounded-2xl border border-line p-4">
    <div className="mb-2 flex items-center justify-between gap-2">
      <h3 className="flex items-center gap-2 text-base font-semibold">{Icon && <Icon size={20} weight="duotone" className="text-primary" aria-hidden="true" />}{title}</h3>
      {action}
    </div>
    {children}
  </section>
);

export const Amount = ({ label, children, strong, tone = "" }) => (
  <div className={`flex justify-between gap-3 ${strong ? "mt-1 border-t border-dashed border-field-line/50 pt-2 text-lg font-extrabold" : "text-sm"} ${tone}`}>
    <dt>{label}</dt><dd className="font-extrabold">{children}</dd>
  </div>
);

export const money = (paise) => (paise ? rupees(paise) : "Free");

export const Address = ({ a }) => (
  <address className="break-words text-sm not-italic leading-6">
    <strong>{a.fullName}</strong><br />
    {a.line1}<br />{a.line2}<br />
    {a.landmark && <>Near {a.landmark}<br /></>}
    {a.city}, {a.state} – {a.pincode}<br />
    Mobile: {a.phone}{a.altPhone && `, ${a.altPhone}`}
  </address>
);
