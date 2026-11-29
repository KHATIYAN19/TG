/* Everything that happened to an order, newest first: what the system recorded and what admins changed. */
import { ArrowUUpLeft, CreditCard, EnvelopeSimple, House, MapPin, PencilSimple, ShoppingCart, Truck, XCircle } from "@phosphor-icons/react";

import { rupees } from "../../lib/money.js";
import { dateTime, IconTile } from "../ui/index.jsx";

const events = (o) => {
  const { payment, delivery, cancellation, refund, email } = o;
  const list = [[o.createdAt, ShoppingCart, "gray", "Order created", [`by ${o.customer.name}`]]];
  const add = (at, ...row) => at && list.push([at, ...row]);
  add(payment.paidAt, CreditCard, "green", o.amountPaise ? `Payment of ${rupees(o.amountPaise)} received` : "Free order confirmed", payment.confirmedBy ? [`Confirmed by ${payment.confirmedBy}`] : []);
  add(delivery?.placedAt, MapPin, "accent", "Delivery address added", []);
  add(delivery?.shippedAt, Truck, "blue", "Shipped", delivery?.courier ? [`${delivery.courier} · ${delivery.trackingNumber}`] : []);
  add(delivery?.deliveredAt, House, "green", "Delivered", []);
  add(cancellation?.at, XCircle, "red", `Cancelled by ${cancellation?.by === "buyer" ? "the buyer" : "the store"}`, cancellation?.reason ? [cancellation.reason] : []);
  add(refund?.initiatedAt, ArrowUUpLeft, "blue", `Refund of ${rupees(refund?.amountPaise || 0)} started`, []);
  add(refund?.refundedAt, ArrowUUpLeft, "green", "Refund completed", []);
  add(email.sentAt, EnvelopeSimple, "gray", "Latest email sent to the buyer", []);
  for (const h of o.history) list.push([h.at, PencilSimple, "purple", `Edited by ${h.by}`, h.changes.map((c) => c.replace(/_/g, " "))]);
  // Newest first; for the same moment, keep the later step on top.
  return list.map((e, i) => [e, i]).sort(([a, i], [b, j]) => new Date(b[0]) - new Date(a[0]) || j - i).map(([e]) => e);
};

export default function Activity({ order }) {
  return (
    <ol>
      {events(order).map(([at, Icon, tone, title, lines], i, all) => (
        <li key={`${at}-${title}-${i}`} className="relative flex gap-3 pb-5 last:pb-0">
          {i < all.length - 1 && <span aria-hidden="true" className="absolute bottom-0 left-[1.1rem] top-9 w-px bg-line" />}
          <IconTile Icon={Icon} tone={tone} />
          <div className="min-w-0 pt-0.5">
            <p className="font-semibold">{title}</p>
            <p className="text-xs text-muted">{dateTime(at)}</p>
            {lines.length > 0 && <ul className="mt-1 text-[13px] text-muted">{lines.map((line) => <li key={line} className="break-words">{line}</li>)}</ul>}
          </div>
        </li>
      ))}
    </ol>
  );
}
