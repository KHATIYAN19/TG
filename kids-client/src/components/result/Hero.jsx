/* The top of the payment page: what happened, how much, and which order. */
import { Check, CheckCircle, CreditCard, Cube, House, MapPin, Truck, XCircle } from "@phosphor-icons/react";

import { money, OrderId } from "../delivery/OrderParts.jsx";
import { stageOf, statusLine } from "../delivery/orderStatus.js";

const WORDS = {
  awaiting_address: ["Payment successful!", "Check your order, then add your address.", CheckCircle],
  placed: ["Your order is placed!", null, CheckCircle],
  packed: ["Your parcel is packed", null, Cube],
  shipped: ["Your order is on the way", null, Truck],
  delivered: ["Delivered. Enjoy!", null, House],
  cancelled: ["Order cancelled", null, XCircle],
};

/* mine = opened later from My orders, where it is no longer news that a payment worked. */
export const heroWords = (order, mine) => {
  const stage = stageOf(order);
  if (stage === "unpaid") return ["Finish your payment", "This order isn't paid yet.", CreditCard];
  if (mine && stage === "awaiting_address") return ["Add your delivery address", "We can't send your order without it.", MapPin];
  if (mine && order.kind !== "physical" && stage !== "cancelled") {
    const open = order.items.some((i) => i.files.length);
    return [open ? "Ready to download" : "Your download order", open ? "Your files are below." : "Details are below.", CheckCircle];
  }
  if (order.kind !== "physical" && stage !== "cancelled") {
    const books = order.items.length === 1 ? "book is" : "books are";
    return [order.amountPaise ? "Payment successful!" : "It's yours!", `Your printable ${books} ready. Download below.`, CheckCircle];
  }
  const [title, text, Icon] = WORDS[stage] || WORDS.placed;
  // The parcel was cancelled but printable books remain: the order itself is not cancelled.
  if (stage === "cancelled" && !order.cancellation) return ["Parcel cancelled", "Your printable books are still yours.", Icon];
  return [title, text || statusLine(order), Icon];
};

/* Only while the address is still missing: the three steps, and where we are. */
function ToGo() {
  const steps = [["Paid", "done"], ["Address", "now"], ["Order placed", "next"]];
  return (
    <ol aria-label="Order steps" className="mt-2.5 flex items-center justify-center gap-1.5 text-xs font-extrabold">
      {steps.map(([label, state], i) => (
        <li key={label} aria-current={state === "now" ? "step" : undefined} className="flex items-center gap-1.5">
          {i > 0 && <span aria-hidden="true" className={`h-0.5 w-3 min-[360px]:w-5 rounded-full ${state === "next" ? "bg-field-line/50" : "bg-cta"}`} />}
          <span className={`flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 ${state === "done" ? "bg-cta text-on-cta" : state === "now" ? "bg-primary text-on-primary" : "bg-surface text-muted"}`}>
            {state === "done" ? <Check size={12} weight="bold" aria-hidden="true" /> : state === "now" ? <MapPin size={12} weight="fill" aria-hidden="true" /> : null}
            {label}
          </span>
        </li>
      ))}
    </ol>
  );
}

/*
  Short on a phone (icon beside the words, one-line ticket), so the downloads below are on the first screen.
  On wider screens it is centred and roomier.
*/
export default function Hero({ order, mine }) {
  const [title, text, Icon] = heroWords(order, mine);
  const cancelled = stageOf(order) === "cancelled" && Boolean(order.cancellation);
  const waiting = stageOf(order) === "awaiting_address";
  return (
    <header className={`relative overflow-hidden rounded-[1.75rem] p-3 sm:px-6 sm:pb-6 sm:pt-8 sm:text-center ${cancelled ? "bg-surface-2" : "bg-gradient-to-br from-mint-soft via-sky-soft to-grape-soft"}`}>
      {!cancelled && (
        <>
          <span aria-hidden="true" className="float absolute -left-10 -top-10 h-24 w-24 rounded-full bg-sun opacity-30" />
          <span aria-hidden="true" className="float-late absolute -right-8 -top-6 h-20 w-20 rounded-full bg-coral opacity-20" />
        </>
      )}
      <div className="relative">
        <div className="flex items-center gap-3 sm:block">
          <span className={`pop grid h-12 w-12 shrink-0 place-items-center rounded-full bg-surface shadow-soft sm:mx-auto sm:h-16 sm:w-16 ${cancelled ? "text-muted" : "text-success"}`}><Icon className="h-8 w-8 sm:h-10 sm:w-10" weight="fill" aria-hidden="true" /></span>
          <div className="min-w-0">
            <h1 className="text-[1.35rem] font-bold leading-tight sm:mt-3 sm:text-4xl">{title}</h1>
            <p className="mt-0.5 text-sm leading-snug sm:mx-auto sm:max-w-sm sm:text-base">{text}</p>
          </div>
        </div>
        {waiting && <ToGo />}
        {/* A little ticket with the two things worth keeping. */}
        <div className="mt-3 flex items-stretch rounded-2xl bg-surface text-left shadow-card sm:mt-5">
          <p className="shrink-0 px-3 py-2">
            <span className="block text-[0.68rem] font-extrabold uppercase tracking-wide text-muted">{order.status === "paid" ? "Paid" : "Total"}</span>
            <span className="block font-display text-xl font-bold leading-tight">{money(order.amountPaise)}</span>
          </p>
          <div className="min-w-0 flex-1 border-l border-dashed border-field-line/60 px-3 py-2">
            <span className="block text-[0.68rem] font-extrabold uppercase tracking-wide text-muted">Order ID</span>
            <OrderId id={order.orderId} />
          </div>
        </div>
      </div>
    </header>
  );
}
