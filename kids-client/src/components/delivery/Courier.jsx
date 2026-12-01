/* The courier of an order sent in one go (orders sent in parcels show each parcel instead). */
import { ArrowSquareOut, Truck } from "@phosphor-icons/react";

export default function Courier({ delivery }) {
  if (!delivery?.courier) return null;
  return (
    <div className="space-y-2.5 rounded-2xl bg-surface-2 p-3">
      <p className="flex min-w-0 items-center gap-3"><Truck size={24} weight="duotone" className="shrink-0 text-primary" aria-hidden="true" />
        <span className="min-w-0"><strong>{delivery.courier}</strong><span className="block break-all text-sm text-muted">Tracking number {delivery.trackingNumber}</span></span>
      </p>
      {/^https:\/\//.test(delivery.trackingUrl || "") && <a href={delivery.trackingUrl} target="_blank" rel="noopener noreferrer" className="flex min-h-11 items-center justify-center gap-1.5 rounded-full bg-primary px-4 font-display font-semibold text-on-primary hover:bg-primary-hover">Track parcel <ArrowSquareOut size={16} weight="bold" aria-hidden="true" /><span className="sr-only"> (new tab)</span></a>}
    </div>
  );
}
