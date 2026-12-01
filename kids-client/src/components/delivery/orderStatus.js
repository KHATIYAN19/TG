/* What to call each state of a delivered order, and how it looks. */
import { SHIP_LINE } from "../../config/delivery.js";
import { CheckCircle, CreditCard, Cube, House, MapPin, Package, Truck, XCircle } from "@phosphor-icons/react";

export const day = (d) => new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

export const stageOf = (order) => {
  if (Boolean(order.cancellation) || order.delivery?.status === "cancelled") return "cancelled";
  if (order.status !== "paid") return "unpaid";
  return order.delivery?.status || "placed";
};

export const STAGES = {
  unpaid: { label: "Payment pending", title: "Finish your payment", Icon: CreditCard, tone: "bg-sun-soft", dot: "bg-sun text-on-accent" },
  awaiting_address: { label: "Address needed", title: "Where should we send it?", Icon: MapPin, tone: "bg-coral-soft", dot: "bg-sale text-on-cta" },
  placed: { label: "Order placed", title: "We're getting your order ready", Icon: Package, tone: "bg-sky-soft", dot: "bg-primary text-on-primary" },
  packed: { label: "Packed", title: "Your parcel is packed", Icon: Cube, tone: "bg-sky-soft", dot: "bg-primary text-on-primary" },
  shipped: { label: "On the way", title: "Your parcel is on the way", Icon: Truck, tone: "bg-grape-soft", dot: "bg-primary text-on-primary" },
  delivered: { label: "Delivered", title: "Delivered. Enjoy!", Icon: House, tone: "bg-mint-soft", dot: "bg-cta text-on-cta" },
  cancelled: { label: "Cancelled", title: "This order was cancelled", Icon: XCircle, tone: "bg-surface-2", dot: "bg-muted text-surface" },
};

export const statusLine = (order) => {
  const stage = stageOf(order);
  const d = order.delivery;
  return {
    unpaid: "This order isn't paid yet. Pay to place it.",
    awaiting_address: "Payment received. Add your delivery address so we can send it.",
    placed: `${SHIP_LINE}. We'll email you when it is on its way.`,
    packed: "It will be handed to the courier soon.",
    shipped: d?.courier ? `Sent with ${d.courier}${d.shippedAt ? ` on ${day(d.shippedAt)}` : ""}.` : "It is with the courier.",
    delivered: d?.deliveredAt ? `Delivered on ${day(d.deliveredAt)}.` : "Your order has arrived.",
    cancelled: `${order.cancellation?.by === "store" ? "We cancelled it" : "Cancelled"}${order.cancellation?.at ? ` on ${day(order.cancellation.at)}` : ""}.`,
  }[stage];
};

export const TRACK = [
  { step: "placed", label: "Placed", Icon: CheckCircle, at: "placedAt" },
  { step: "packed", label: "Packed", Icon: Cube },
  { step: "shipped", label: "Shipped", Icon: Truck, at: "shippedAt" },
  { step: "delivered", label: "Delivered", Icon: House, at: "deliveredAt" },
];
