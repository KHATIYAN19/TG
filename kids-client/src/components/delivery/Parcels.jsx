/* A buyer's parcels: who is delivering each one, where it has got to, and its delivery code. */
import { useState } from "react";
import { ArrowSquareOut, CaretDown, CheckCircle, Copy, LockKey, Truck, WarningCircle } from "@phosphor-icons/react";

import { day } from "./orderStatus.js";

const STEPS = [["preparing", "Preparing"], ["packed", "Packed"], ["shipped", "Shipped"], ["in_transit", "On the way"], ["out_for_delivery", "Out for delivery"], ["delivered", "Delivered"]];
const TROUBLE = { delivery_failed: "bg-sun-soft", returning: "bg-coral-soft", returned: "bg-coral-soft", delayed: "bg-sun-soft" };
const when = (d) => new Date(d).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

function Copyable({ text, label }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" aria-label={label} title={done ? "Copied" : label} className="inline-grid h-8 w-8 shrink-0 place-items-center rounded-full hover:bg-surface-2"
      onClick={() => navigator.clipboard?.writeText(text).then(() => setDone(true), () => {})}>
      {done ? <CheckCircle size={16} weight="fill" className="text-success" aria-hidden="true" /> : <Copy size={16} weight="bold" aria-hidden="true" />}
    </button>
  );
}

function Parcel({ parcel, many }) {
  const [open, setOpen] = useState(false);
  const reached = STEPS.findIndex(([id]) => id === parcel.status);
  const trouble = TROUBLE[parcel.status];
  const updates = open ? parcel.updates : parcel.updates.slice(0, 1);

  return (
    <li className="space-y-3 rounded-2xl border border-line p-3 sm:p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="flex min-w-0 items-center gap-3">
          <Truck size={24} weight="duotone" className="shrink-0 text-primary" aria-hidden="true" />
          <span className="min-w-0">
            <strong className="block">{many ? `Parcel ${parcel.number} · ` : ""}{parcel.partner}</strong>
            <span className="block text-sm text-muted">{parcel.items.map((i) => `${i.title} × ${i.quantity}`).join(", ")}</span>
          </span>
        </p>
        <span className={`rounded-full px-3 py-1 text-sm font-extrabold ${trouble || (parcel.status === "delivered" ? "bg-mint-soft" : "bg-sky-soft")}`}>{parcel.label}</span>
      </div>

      {reached >= 0 ? (
        <div>
          <div role="progressbar" aria-label={`Progress: ${parcel.label}`} aria-valuemin={1} aria-valuemax={STEPS.length} aria-valuenow={reached + 1} className="grid grid-cols-6 gap-1">
            {STEPS.map(([id], i) => <span key={id} className={`h-2 rounded-full ${i <= reached ? "bg-cta" : "bg-line"}`} />)}
          </div>
          <p className="mt-1.5 text-sm text-muted">
            Step {reached + 1} of {STEPS.length}
            {parcel.deliveredAt ? ` · Delivered on ${day(parcel.deliveredAt)}` : parcel.expectedBy ? ` · Expected by ${day(parcel.expectedBy)}` : ""}
          </p>
        </div>
      ) : (
        <p className={`flex gap-2 rounded-2xl p-3 text-sm font-bold ${trouble}`}><WarningCircle size={20} weight="fill" className="shrink-0" aria-hidden="true" />{parcel.label}. Please keep your phone reachable, or contact us.</p>
      )}

      {parcel.deliveryCode && (
        <div className="flex items-center gap-2.5 rounded-2xl border-2 border-dashed border-primary bg-grape-soft p-3">
          <LockKey size={24} weight="duotone" className="shrink-0 text-primary" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-extrabold uppercase tracking-wider text-muted">Delivery code (OTP)</p>
            <p className="font-display text-3xl font-bold tracking-[0.2em]">{parcel.deliveryCode}</p>
            <p className="text-sm">Tell it to the delivery person only when your parcel is at your door.</p>
          </div>
          <Copyable text={parcel.deliveryCode} label="Copy delivery code" />
        </div>
      )}

      {parcel.note && <p className="rounded-2xl bg-sky-soft p-3 text-sm font-bold">{parcel.note}</p>}

      {(parcel.trackingNumber || parcel.trackingUrl) && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          {parcel.trackingNumber && <p className="flex min-w-0 items-center gap-1 text-sm"><span className="min-w-0 break-all">Tracking number <strong>{parcel.trackingNumber}</strong></span><Copyable text={parcel.trackingNumber} label="Copy tracking number" /></p>}
          {parcel.trackingUrl && <a href={parcel.trackingUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 sm:w-auto rounded-full bg-primary px-4 font-display font-semibold text-on-primary hover:bg-primary-hover">Track parcel <ArrowSquareOut size={16} weight="bold" aria-hidden="true" /><span className="sr-only"> (new tab)</span></a>}
        </div>
      )}

      {parcel.updates.length > 0 && (
        <div className="border-t border-line pt-3">
          <ol className="space-y-3">
            {updates.map((u, i) => (
              <li key={`${u.at}-${i}`} className="flex gap-3 text-sm">
                <span aria-hidden="true" className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${i === 0 ? "bg-cta" : "bg-line"}`} />
                <span className="min-w-0"><span className="block break-words font-bold">{u.text}</span><span className="text-muted">{when(u.at)}{u.location ? ` · ${u.location}` : ""}</span></span>
              </li>
            ))}
          </ol>
          {parcel.updates.length > 1 && (
            <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="link mt-3 inline-flex items-center gap-1 text-sm">
              {open ? "Show less" : `See full journey (${parcel.updates.length} updates)`} <CaretDown size={14} weight="bold" className={open ? "rotate-180" : ""} aria-hidden="true" />
            </button>
          )}
        </div>
      )}
    </li>
  );
}

export default function Parcels({ delivery }) {
  const many = delivery.parcels.length > 1;
  return (
    <section aria-label="Your parcels" className="space-y-3">
      {many && <h3 className="text-base font-semibold">Your order is coming in {delivery.parcels.length} parcels</h3>}
      <ul className="space-y-3">{delivery.parcels.map((p) => <Parcel key={p.number} parcel={p} many={many} />)}</ul>
      {delivery.moreToCome && <p className="text-sm text-muted">Some items aren't in a parcel yet. We'll add them here when they are ready.</p>}
    </section>
  );
}
