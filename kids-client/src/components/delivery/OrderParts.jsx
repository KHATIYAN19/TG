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

/* The pictures of what is in the order, overlapped so they never crowd the words beside them. */
export function Thumbs({ items }) {
  const shown = items.slice(0, items.length > 3 ? 2 : 3);
  const more = items.length - shown.length;
  const frame = "relative grid h-14 w-14 shrink-0 grid-cols-1 grid-rows-1 place-items-center rounded-xl border-2 border-surface sm:h-16 sm:w-16";
  return (
    <span aria-hidden="true" className="flex shrink-0 -space-x-9 sm:-space-x-8">
      {shown.map((item, i) => (
        <span key={item.lineId || item.bookSlug || i} style={{ zIndex: shown.length - i }} className={`${frame} bg-sky-soft shadow-card ${item.activeQuantity === 0 ? "grayscale" : ""}`}>
          {item.cover?.url
            ? <img src={item.cover.variants?.[0]?.url || item.cover.url} alt="" loading="lazy" className="h-full w-full rounded-[0.6rem] object-contain p-0.5" />
            : <Package size={24} weight="duotone" className="text-primary" />}
        </span>
      ))}
      {more > 0 && <span className={`${frame} bg-surface-2 pl-4 font-display font-bold`}>+{more}</span>}
    </span>
  );
}

/* A part of the order's details: a plain divided section on a phone, a box on wider screens. */
export const Box = ({ title, Icon, children, action }) => (
  <section aria-label={title} className="border-t border-line pt-3 sm:rounded-2xl sm:border sm:p-4">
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
