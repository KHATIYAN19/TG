import { useId, useState } from "react";
import { Link } from "react-router-dom";
import toast from "react-hot-toast";
import { ArrowSquareOut, ArrowsClockwise, EnvelopeSimple, MapPin, Receipt, ShoppingBag, Star, Truck } from "@phosphor-icons/react";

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
import { Card, CardFoot, CardStatus } from "./OrderCard.jsx";
import { CartCancellations, CartLines } from "./CartItems.jsx";
import Parcels from "./Parcels.jsx";
import { Address, Amount, Box, money, OrderId, Thumbs } from "./OrderParts.jsx";
import { day, STAGES, stageOf, statusLine, TRACK } from "./orderStatus.js";
import PayNowButton from "./PayNowButton.jsx";
import Returns, { hasOpenReturn } from "./Returns.jsx";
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
  The card shows where it is and what to do next; "Details" opens everything else.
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
    toast.success("Your order is placed. We'll email you when it is sent.");
    update(result.order);
  };
  const review = async (fields) =>
    orderKey
      ? (await checkoutApi.review(order.orderId, orderKey, { slug: item.bookSlug, ...fields })).review
      : (await reviewsApi.save({ slug: item.bookSlug, ...fields })).review;

  // On its way = the tracker and parcels are what the buyer came for. Afterwards they move into the details.
  const moving = !cancelled && !removed && delivery && stage !== "delivered";
  const parcels = !cancelled && !removed && delivery?.parcels?.length > 0 && <Parcels delivery={delivery} />;
  const courier = !cancelled && delivery?.courier && (
    <div className="space-y-2.5 rounded-2xl bg-surface-2 p-3">
      <p className="flex min-w-0 items-center gap-3"><Truck size={24} weight="duotone" className="shrink-0 text-primary" aria-hidden="true" />
        <span className="min-w-0"><strong>{delivery.courier}</strong><span className="block break-all text-sm text-muted">Tracking number {delivery.trackingNumber}</span></span>
      </p>
      {/^https:\/\//.test(delivery.trackingUrl || "") && <a href={delivery.trackingUrl} target="_blank" rel="noopener noreferrer" className="flex min-h-11 items-center justify-center gap-1.5 rounded-full bg-primary px-4 font-display font-semibold text-on-primary hover:bg-primary-hover">Track parcel <ArrowSquareOut size={16} weight="bold" aria-hidden="true" /><span className="sr-only"> (new tab)</span></a>}
    </div>
  );
  const canAsk = !removed && order.items.some((i) => i.returnOptions);
  const returns = !removed && (delivery?.status === "delivered" || order.returns?.length > 0 || order.items.some((i) => i.returnOptions))
    && <Returns order={order} orderKey={orderKey} onChange={update} />;
  // A request still being worked on stays in view.
  const returnsOnTop = hasOpenReturn(order);

  // One extra button at most: whatever is most useful for this order now. It opens the details.
  // Cancelling is never one of these: it stays inside the details.
  const extra = toRate > 0 ? { Icon: Star, text: "Rate", variant: "sun" }
    : canAsk && !returnsOnTop ? { Icon: ArrowsClockwise, text: "Return", variant: "outline" }
      : null;
  // The tracker starts once there is something to track.
  const tracked = delivery && !removed && !cancelled && TRACK.some((s) => s.step === delivery.status);

  return (
    <Card>
      <CardStatus {...look} heading={Heading} text={parcelOnly ? "The items we were going to send have been cancelled." : statusLine(order)} />

      <div className="space-y-3 p-3 sm:space-y-4 sm:p-5">
        {/* What was bought, when and for how much. Tapping it opens the details too. */}
        <button type="button" aria-expanded={open} aria-controls={panel} onClick={() => setOpen((o) => !o)} className="flex w-full items-center gap-3 text-left">
          <Thumbs items={order.items} />
          <span className="min-w-0 flex-1">
            <span className="line-clamp-2 break-words text-[0.95rem] font-extrabold leading-snug">{names.slice(0, 2).join(", ")}{names.length > 2 ? ` and ${names.length - 2} more` : ""}</span>
            <span className="mt-0.5 block text-sm text-muted">{day(order.paidAt || order.createdAt)} · {cart ? `${count} item${count === 1 ? "" : "s"}` : `Printed book × ${item.quantity}`}</span>
          </span>
          <span className="shrink-0 self-start text-right">
            <span className="block font-display text-lg font-bold leading-tight">{money(order.amountPaise)}</span>
            <span className="block text-[0.68rem] font-extrabold uppercase tracking-wide text-muted">{order.status === "paid" ? "Paid" : "Total"}</span>
          </span>
        </button>

        {moving && tracked && <Tracker delivery={delivery} />}

        {removed && <Alert>This order was closed. Please contact support.</Alert>}
        {unpaid && <PayNowButton orderId={order.orderId} orderKey={orderKey} onPaid={onPaid} />}

        {delivery && !removed && !cancelled && editing && delivery.canAddAddress && (
          <div className="border-t border-line pt-3 sm:rounded-2xl sm:border-2 sm:border-primary/20 sm:p-5">
            <AddressForm order={order} onSave={save} onCancel={openForm ? undefined : () => setEditing(false)} />
          </div>
        )}
        {waiting && !removed && !editing && (
          <Button type="button" variant="buy" size="lg" block onClick={() => setEditing(true)}><MapPin size={22} weight="fill" aria-hidden="true" /> Add delivery address</Button>
        )}

        {moving && parcels}
        {moving && courier}

        {downloads.length > 0 && !removed && (
          <section aria-label="Your printable books" className="space-y-2.5 rounded-2xl bg-grape-soft p-2.5 sm:p-4">
            <h3 className="px-1 text-base font-semibold">Your printable books are ready</h3>
            {downloads.map((i) => (
              <div key={i.lineId} className="space-y-1.5">
                <p className="break-words px-1 text-sm font-extrabold">{i.title}</p>
                <Files files={i.files} getLink={(fileId) => (orderKey ? checkoutApi.download(order.orderId, orderKey, fileId) : ordersApi.download(order.orderId, fileId))} />
              </div>
            ))}
          </section>
        )}

        {cancelled && !(cart && order.status === "paid") && <Cancelled cancellation={order.cancellation} refund={order.refund} />}
        {cart && cancelled && order.refund?.amountPaise > 0 && (
          <p className="rounded-2xl bg-sun-soft p-3 text-sm">
            <strong>Refund {rupees(order.refund.amountPaise)}.</strong> {REFUND_TEXT[order.refund.status]?.join(". ")}
          </p>
        )}
        {returnsOnTop && returns}

        <CardFoot open={open} panel={panel} onToggle={() => setOpen((o) => !o)}
          extra={extra && (
            <Button type="button" variant={extra.variant} size="sm" className="!min-h-11" onClick={() => setOpen(true)}>
              <extra.Icon size={18} weight={extra.variant === "sun" ? "fill" : "duotone"} aria-hidden="true" /> {extra.text}
            </Button>
          )} />

        <div id={panel} className={open ? "pop space-y-3 sm:space-y-4" : "hidden"}>
          {!moving && tracked && <Tracker delivery={delivery} />}
          {!moving && parcels}
          {!moving && courier}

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

          {!returnsOnTop && returns}
          {cart && <CartCancellations order={order} />}

          <Box title="Payment summary" Icon={Receipt}>
            <dl className="space-y-1.5">
              <Amount label="Items">{rupees(order.subtotalPaise)}</Amount>
              {order.discountPaise > 0 && <Amount label={`Coupon ${order.couponCode}`} tone="text-success">− {rupees(order.discountPaise)}</Amount>}
              <Amount label="Delivery">{money(order.shippingPaise)}</Amount>
              <Amount label={order.status !== "paid" ? (cancelled ? "Order total" : "To pay") : "Paid"} strong>{money(order.amountPaise)}</Amount>
            </dl>
            <div className="mt-3 flex items-center justify-between gap-3 rounded-xl bg-surface-2 px-3 py-2">
              <span className="shrink-0 text-sm text-muted">Order ID</span>
              <OrderId id={order.orderId} />
            </div>
            {order.emailStatus && <p className="mt-2 flex items-center gap-2 text-sm text-muted"><EnvelopeSimple size={18} weight="duotone" className="shrink-0" aria-hidden="true" />{order.emailStatus === "sent" ? "Latest update emailed. Check spam too." : "An email is on its way."}</p>}
          </Box>

          {delivery?.address && (
            <Box title="Delivery address" Icon={MapPin}>
              <Address a={delivery.address} />
            </Box>
          )}

          {/* Cancelling sits last: easy to find, hard to tap by mistake. */}
          {order.canCancel && !removed && (
            <div className="space-y-2 border-t border-line pt-3">
              {cart && order.status === "paid"
                ? <CancelItems order={order} orderKey={orderKey} onDone={afterCancel} />
                : <CancelOrder order={order} orderKey={orderKey} onDone={afterCancel} />}
              {!cart && <p className="text-sm text-muted">{printedCancelPolicy(order.cancellationFeePaise)}</p>}
            </div>
          )}
          {cart && order.status === "paid" && !cancelled && delivery?.status !== "delivered" && !order.canCancel && order.cancelPolicy?.blocked && <p className="text-sm text-muted">{order.cancelPolicy.blocked}</p>}
        </div>
      </div>
    </Card>
  );
}
