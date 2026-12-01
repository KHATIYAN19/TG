/* Small pieces of an order, used on its page. */
import { useState } from "react";
import { Check, Copy } from "@phosphor-icons/react";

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
