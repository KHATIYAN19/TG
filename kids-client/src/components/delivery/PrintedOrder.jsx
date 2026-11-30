import { useId, useState } from "react";
import { Link } from "react-router-dom";
import toast from "react-hot-toast";
import { ArrowSquareOut, CaretDown, EnvelopeSimple, MapPin, PencilSimple, Receipt, ShoppingBag, Star, Truck } from "@phosphor-icons/react";

import { checkoutApi, reviewsApi } from "../../api/checkout.js";
import Files from "../library/Files.jsx";
import { ordersApi } from "../../api/orders.js";
import { rupees } from "../../lib/money.js";
import { printedCancelPolicy } from "../../lib/policy.js";
import ItemReview from "../reviews/ItemReview.jsx";
import Alert from "../ui/Alert.jsx";
import Button from "../ui/Button.jsx";
import AddressForm from "./AddressForm.jsx";
import CancelItems from "./CancelItems.jsx";
import CancelOrder from "./CancelOrder.jsx";
import { CartCancellations, CartLines } from "./CartItems.jsx";
import Parcels from "./Parcels.jsx";
import { Address, Amount, Box, Meta, money, OrderId, Thumbs } from "./OrderParts.jsx";
import { day, STAGES, stageOf, statusLine } from "./orderStatus.js";
import PayNowButton from "./PayNowButton.jsx";
import Returns from "./Returns.jsx";
import Tracker from "./Tracker.jsx";

const REFUND_TEXT = {
  pending: ["Refund due", "Our team will start your refund. We'll email you when it does."],
  processing: ["Refund started", "Banks usually take 5 to 7 working days."],
  refunded: ["Refunded", "It was sent back the way you paid. Your bank may take a few days to show it."],
};

/* The single printed-book button's cancellation: one fee, one refund. (Cart orders list each step instead.) */
function Cancelled({ cancellation, refund }) {
  if (!cancellation?.paid) return null;
  const [title, text] = REFUND_TEXT[refund?.status] || [];
  return (
    <dl className="space-y-1 rounded-2xl bg-sun-soft p-4">
      <Amount label="Cancellation fee">{cancellation.feePaise ? rupees(cancellation.feePaise) : "None"}</Amount>
      <Amount label="Refund amount" strong>{rupees(refund?.amountPaise || 0)}</Amount>
      {title ? (
        <div className="pt-2 text-sm">
          <p className="font-extrabold">{title}{refund.refundedAt ? ` on ${day(refund.refundedAt)}` : ""}</p>
          <p>{text}</p>
          {refund.reference && <p className="break-all">Refund reference <strong>{refund.reference}</strong></p>}
        </div>
      ) : <p className="text-sm">There is nothing to refund.</p>}
    </dl>
  );
}

/*
  One order that is delivered (a printed book, or a whole cart), wherever it has got to.
  The card shows where it is and what to do next; "Order details" opens everything else.
  With orderKey it works without an account; otherwise it uses the signed-in buyer.
  onPaid(orderId) is called after a saved order is paid.
*/
export default function PrintedOrder({ order: given, orderKey, onChange, onPaid, openForm = false, defaultOpen = false, heading: Heading = "h2" }) {
  const [order, setOrder] = useState(given);
  const [editing, setEditing] = useState(openForm);
  const [open, setOpen] = useState(defaultOpen);
  const panel = useId();
  const { delivery } = order;
  const item = order.items[0];
  const cart = Boolean(order.isCart);
  const stage = stageOf(order);
  // The parcel was cancelled but printable books remain: the order itself is not cancelled.
  const parcelOnly = stage === "cancelled" && !order.cancellation;
  const look = parcelOnly ? { ...STAGES.cancelled, label: "Parcel cancelled", title: "Your printable books are still yours" } : STAGES[stage];
  const cancelled = stage === "cancelled";
  const downloads = order.status === "paid" ? order.items.filter((i) => i.printable && i.files.length) : [];
  const unpaid = stage === "unpaid";
  const waiting = stage === "awaiting_address";
  const removed = order.access === "removed";
  const count = order.items.reduce((t, i) => t + i.quantity, 0);
  const toRate = order.items.filter((i) => i.canReview).length;
  const names = cart ? order.items.map((i) => i.title) : [item.title];

  const update = (next) => { setOrder(next); onChange?.(next); };
  const afterCancel = (next) => { update(next); setEditing(false); };
  const save = async (address) => {
    const result = await (orderKey ? checkoutApi.address(order.orderId, orderKey, address) : ordersApi.address(order.orderId, address));
    setEditing(false);
    toast.success(waiting ? "Your order is placed. We'll email you when it is sent." : "Address updated.");
    update(result.order);
  };
  const review = async (fields) =>
    orderKey
      ? (await checkoutApi.review(order.orderId, orderKey, { slug: item.bookSlug, ...fields })).review
      : (await reviewsApi.save({ slug: item.bookSlug, ...fields })).review;

  return (
    <article className="card overflow-hidden">
      <div className="grid grid-cols-2 gap-x-4 gap-y-2 border-b border-line bg-surface-2/70 px-4 py-3 sm:grid-cols-[auto_auto_1fr] sm:gap-x-10 sm:px-6">
        <Meta label={order.status === "paid" ? "Ordered on" : "Started on"}>{day(order.paidAt || order.createdAt)}</Meta>
        <Meta label={order.status === "paid" ? "Paid" : "Total"}>{money(order.amountPaise)}</Meta>
        <Meta label="Order ID" className="col-span-2 sm:col-span-1 sm:justify-self-end"><OrderId id={order.orderId} /></Meta>
      </div>

      <div className="space-y-5 p-4 sm:p-6">
        <div className={`flex items-start gap-4 rounded-2xl p-4 ${look.tone}`}>
          <span className={`grid h-12 w-12 shrink-0 place-items-center rounded-full ${look.dot}`}><look.Icon size={26} weight="fill" aria-hidden="true" /></span>
          <div className="min-w-0">
            <p className="text-xs font-extrabold uppercase tracking-wider text-muted">{look.label}</p>
            <Heading className="text-xl font-semibold leading-snug">{look.title}</Heading>
            <p className="text-sm">{parcelOnly ? "The items we were going to send have been cancelled." : statusLine(order)}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
          <Thumbs items={order.items} />
          <div className="min-w-0 flex-1 basis-52">
            <p className="line-clamp-2 font-extrabold">{names.slice(0, 2).join(", ")}{names.length > 2 ? ` and ${names.length - 2} more` : ""}</p>
            <p className="text-sm text-muted">{cart ? `${count} item${count === 1 ? "" : "s"}` : `Printed book × ${item.quantity}`}</p>
          </div>
        </div>

        {delivery && !removed && !cancelled && <Tracker delivery={delivery} />}

        {downloads.length > 0 && !removed && (
          <section aria-label="Your printable books" className="space-y-3 rounded-2xl bg-gradient-to-br from-grape-soft via-sun-soft to-mint-soft p-4">
            <h3 className="text-base font-semibold">Your printable books are ready</h3>
            {downloads.map((i) => (
              <div key={i.lineId} className="space-y-2">
                <p className="break-words text-sm font-extrabold">{i.title}</p>
                <Files files={i.files} getLink={(fileId) => (orderKey ? checkoutApi.download(order.orderId, orderKey, fileId) : ordersApi.download(order.orderId, fileId))} />
              </div>
            ))}
          </section>
        )}

        {removed && <Alert>This order was closed. Please contact support.</Alert>}

        {unpaid && <PayNowButton orderId={order.orderId} orderKey={orderKey} onPaid={onPaid} />}

        {delivery && !removed && !cancelled && editing && delivery.canEditAddress && (
          <div className="rounded-2xl border-2 border-primary/20 p-4 sm:p-5">
            {stage === "packed" && <p className="mb-4 rounded-2xl bg-sun-soft p-3 text-sm font-bold">Your parcel is already packed. Please change the address only if you must.</p>}
            <AddressForm order={order} onSave={save} onCancel={openForm && waiting ? undefined : () => setEditing(false)} />
          </div>
        )}
        {waiting && !removed && !editing && (
          <Button type="button" variant="buy" size="lg" block onClick={() => setEditing(true)}><MapPin size={22} weight="fill" aria-hidden="true" /> Add delivery address</Button>
        )}

        {!cancelled && !removed && delivery?.parcels?.length > 0 && <Parcels delivery={delivery} />}

        {!cancelled && delivery?.courier && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line p-4">
            <p className="flex min-w-0 items-center gap-3"><Truck size={26} weight="duotone" className="shrink-0 text-primary" aria-hidden="true" />
              <span className="min-w-0"><strong>{delivery.courier}</strong><span className="block break-all text-sm text-muted">Tracking number {delivery.trackingNumber}</span></span>
            </p>
            {/^https:\/\//.test(delivery.trackingUrl || "") && <a href={delivery.trackingUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 items-center gap-1.5 rounded-full bg-primary px-4 font-display font-semibold text-on-primary hover:bg-primary-hover">Track parcel <ArrowSquareOut size={16} weight="bold" aria-hidden="true" /><span className="sr-only"> (new tab)</span></a>}
          </div>
        )}

        {cancelled && !(cart && order.status === "paid") && <Cancelled cancellation={order.cancellation} refund={order.refund} />}
        {!removed && (delivery?.status === "delivered" || order.returns?.length > 0 || order.items.some((i) => i.returnOptions)) && <Returns order={order} orderKey={orderKey} onChange={update} />}
        {cart && <CartCancellations order={order} />}

        <div className="flex flex-wrap items-center gap-3 border-t border-line pt-4">
          <Button type="button" variant="outline" size="sm" aria-expanded={open} aria-controls={panel} onClick={() => setOpen((o) => !o)}>
            <Receipt size={18} weight="duotone" aria-hidden="true" /> {open ? "Hide details" : "Order details"} <CaretDown size={14} weight="bold" className={open ? "rotate-180" : ""} aria-hidden="true" />
          </Button>
          {toRate > 0 && !open && <Button type="button" variant="sun" size="sm" onClick={() => setOpen(true)}><Star size={18} weight="fill" aria-hidden="true" /> Rate your {toRate === 1 ? "item" : "items"}</Button>}
          {order.canCancel && !removed && (
            <div className="ml-auto [&>button]:!w-auto [&>div>button]:!w-auto">
              {cart && order.status === "paid"
                ? <CancelItems order={order} orderKey={orderKey} onDone={afterCancel} />
                : <CancelOrder order={order} orderKey={orderKey} onDone={afterCancel} />}
            </div>
          )}
        </div>
        {!cart && order.canCancel && !removed && <p className="text-sm text-muted">{printedCancelPolicy(order.cancellationFeePaise)}</p>}
        {cart && order.status === "paid" && !cancelled && delivery?.status !== "delivered" && !order.canCancel && order.cancelPolicy?.blocked && <p className="text-sm text-muted">{order.cancelPolicy.blocked}</p>}

        <div id={panel} className={open ? "pop grid items-start gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]" : "hidden"}>
          <Box title="Items" Icon={ShoppingBag}>
            {cart ? (
              <CartLines key={order.items.map((i) => `${i.activeQuantity}${i.canReview}`).join()} order={order} orderKey={orderKey} />
            ) : (
              <div className="space-y-3">
                <div className="flex justify-between gap-3">
                  <p className="min-w-0 break-words font-extrabold">{item.slug ? <Link to={`/books/${item.slug}`} className="hover:text-primary">{item.title}</Link> : item.title}<span className="block text-sm font-semibold text-muted">{rupees(item.unitPricePaise)} × {item.quantity}</span></p>
                  <p className="font-display text-lg font-bold">{rupees(item.unitPricePaise * item.quantity)}</p>
                </div>
                {(item.canReview || item.review) && <ItemReview review={item.review} onSave={review} />}
              </div>
            )}
          </Box>
          <div className="space-y-4">
            <Box title="Payment summary" Icon={Receipt}>
              <dl className="space-y-1.5">
                <Amount label="Items">{rupees(order.subtotalPaise)}</Amount>
                {order.discountPaise > 0 && <Amount label={`Coupon ${order.couponCode}`} tone="text-success">− {rupees(order.discountPaise)}</Amount>}
                <Amount label="Delivery">{money(order.shippingPaise)}</Amount>
                <Amount label={order.status !== "paid" ? (cancelled ? "Order total" : "To pay") : "Paid"} strong>{money(order.amountPaise)}</Amount>
              </dl>
              {order.emailStatus && <p className="mt-3 flex items-center gap-2 text-sm text-muted"><EnvelopeSimple size={18} weight="duotone" aria-hidden="true" />{order.emailStatus === "sent" ? "Latest update emailed. Check spam too." : "An email is on its way."}</p>}
            </Box>
            {delivery?.address && !editing && (
              <Box title="Delivery address" Icon={MapPin} action={delivery.canEditAddress && !cancelled && !removed && (
                <Button type="button" variant="ghost" size="sm" onClick={() => setEditing(true)}><PencilSimple size={16} weight="bold" aria-hidden="true" /> Change</Button>
              )}>
                <Address a={delivery.address} />
                {!delivery.canEditAddress && delivery.status === "shipped" && <p className="mt-1 text-xs text-muted">The parcel has been sent, so the address can't be changed now.</p>}
                {!delivery.canEditAddress && delivery.parcels?.length > 0 && ["placed", "packed"].includes(delivery.status) && <p className="mt-1 text-xs text-muted">Your parcel is being prepared. To change the address, please contact support.</p>}
              </Box>
            )}
          </div>
        </div>
      </div>
    </article>
  );
}
