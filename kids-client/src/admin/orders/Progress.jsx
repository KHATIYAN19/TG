/* Where a printed order is: five steps, each with an icon and, once reached, its date. */
import { Check, CreditCard, House, MapPin, Package, Truck } from "@phosphor-icons/react";

import { date } from "../ui/index.jsx";

const STEPS = [
  ["awaiting_address", "Paid", CreditCard, (o) => o.payment.paidAt],
  ["placed", "Address added", MapPin, (o) => o.delivery.placedAt],
  ["packed", "Packed", Package, () => null],
  ["shipped", "Shipped", Truck, (o) => o.delivery.shippedAt],
  ["delivered", "Delivered", House, (o) => o.delivery.deliveredAt],
];

export default function Progress({ order }) {
  const reached = STEPS.findIndex(([s]) => s === order.delivery.status);
  if (reached < 0) return null;
  const finished = order.delivery.status === "delivered";
  return (
    <div className="card overflow-x-auto px-4 py-5">
      <ol aria-label="Delivery progress" className="grid min-w-[32rem] grid-cols-5">
        {STEPS.map(([id, label, Icon, when], i) => {
          const done = i < reached || (finished && i === reached);
          const here = i === reached && !finished;
          return (
            <li key={id} aria-current={i === reached ? "step" : undefined} className="relative flex flex-col items-center text-center">
              {i > 0 && <span aria-hidden="true" className={`absolute right-1/2 top-5 h-0.5 w-full -translate-y-1/2 ${i <= reached ? "bg-primary" : "bg-line"}`} />}
              <span className={`relative grid h-10 w-10 place-items-center rounded-full border-2 ${done ? "border-primary bg-primary text-on-primary" : here ? "border-primary bg-surface text-primary ring-4 ring-primary/15" : "border-line bg-surface text-muted"}`}>
                {done ? <Check size={18} weight="bold" aria-hidden="true" /> : <Icon size={18} weight="duotone" aria-hidden="true" />}
              </span>
              <span className={`mt-2 text-[13px] ${i <= reached ? "font-semibold" : "text-muted"}`}>{label}</span>
              <span className="text-xs text-muted">{i <= reached && when(order) ? date(when(order)) : here ? "Now" : " "}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
