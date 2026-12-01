/*
  ONE ORDER ON THE PAYMENT PAGE, in the order a parent needs it:
    what happened → their downloads → where the parcel is → everything they bought and paid
    → the delivery address, which places the order → anything else.
  Nothing is folded away. Used after paying, and for an order opened from My orders.
*/
import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import { ArrowDown, ArrowUUpLeft, DownloadSimple, EnvelopeSimple, MapPin, ShoppingBag, Truck } from "@phosphor-icons/react";

import { checkoutApi } from "../../api/checkout.js";
import { ordersApi } from "../../api/orders.js";
import { downloadsPath } from "../../lib/download.js";
import { rupees } from "../../lib/money.js";
import { printedCancelPolicy, PRINTABLE_FINAL } from "../../lib/policy.js";
import { AlreadyPaid } from "../checkout/PaymentStatus.jsx";
import AddressForm from "../delivery/AddressForm.jsx";
import CancelItems from "../delivery/CancelItems.jsx";
import CancelOrder from "../delivery/CancelOrder.jsx";
import { CartCancellations, CartLines } from "../delivery/CartItems.jsx";
import { Address, Amount, money } from "../delivery/OrderParts.jsx";
import { day, stageOf, TRACK } from "../delivery/orderStatus.js";
import Parcels from "../delivery/Parcels.jsx";
import PayNowButton from "../delivery/PayNowButton.jsx";
import RefundSummary from "../delivery/RefundSummary.jsx";
import Returns from "../delivery/Returns.jsx";
import Tracker from "../delivery/Tracker.jsx";
import Courier from "../delivery/Courier.jsx";
import Downloads, { InAppNotice } from "../library/Downloads.jsx";
import { downloadGroups, fileSources } from "../library/downloadData.jsx";
import Alert from "../ui/Alert.jsx";
import Button from "../ui/Button.jsx";
import Hero from "./Hero.jsx";

const ADDRESS_ID = "delivery-address";

/* Every part of the page looks the same: a soft card with its own heading. */
function Section({ title, text, Icon, tone = "bg-grape-soft text-primary", children, id, className = "" }) {
  return (
    <section id={id} aria-label={title} className={`scroll-mt-24 rounded-3xl border border-line bg-surface p-3.5 shadow-card sm:p-6 ${className}`}>
      <div className="mb-3 flex items-center gap-3">
        <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-full ${tone}`}><Icon size={22} weight="fill" aria-hidden="true" /></span>
        <div className="min-w-0">
          <h2 className="text-lg font-semibold leading-tight">{title}</h2>
          {text && <p className="text-sm leading-snug text-muted">{text}</p>}
        </div>
      </div>
      {children}
    </section>
  );
}

/*
  On a phone, while the address form is still below: one button that takes the buyer to it. It waits until
  they have scrolled past the top, so it never covers the downloads they came for, and steps aside as soon
  as the form is on screen.
*/
const PAST_TOP = 240;

function ToAddress() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const look = () => {
      const form = document.getElementById(ADDRESS_ID);
      setShow(Boolean(form) && window.scrollY > PAST_TOP && form.getBoundingClientRect().top > window.innerHeight - 140);
    };
    look();
    window.addEventListener("scroll", look, { passive: true });
    window.addEventListener("resize", look);
    return () => { window.removeEventListener("scroll", look); window.removeEventListener("resize", look); };
  }, []);
  if (!show) return null;
  const go = () => {
    const form = document.getElementById(ADDRESS_ID);
    form.scrollIntoView({ behavior: "smooth", block: "start" });
    form.querySelector("input")?.focus({ preventScroll: true });
  };
  return (
    <div className="pop fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-20 border-t border-line bg-surface/95 px-3 py-2.5 shadow-soft backdrop-blur md:hidden">
      <Button type="button" variant="buy" size="lg" block onClick={go}>
        <MapPin size={22} weight="fill" aria-hidden="true" /> Add delivery address <ArrowDown size={18} weight="bold" aria-hidden="true" />
      </Button>
    </div>
  );
}

/*
  order      what the server says now
  orderKey   opens it without signing in
  onChange(next, moved)  moved = the order took a step (address saved, cancelled): go back to the top
  onPaid(orderId)        after "Complete payment"
  hero       false while the payment itself is still being checked
  children   shown after the address, before the quiet parts (e.g. how to come back later)
*/
export default function OrderResult({ order, orderKey, onChange, onPaid, saveReview, hero = true, mine = false, children }) {
  const stage = stageOf(order);
  const parcel = order.kind === "physical";
  const { delivery } = order;
  const cancelled = stage === "cancelled";
  const removed = order.access === "removed";
  const paid = order.status === "paid";
  const unpaid = stage === "unpaid";
  const addressNeeded = paid && !removed && !cancelled && Boolean(delivery?.canAddAddress);
  const groups = paid && !removed ? downloadGroups(order) : [];
  const hasDownloads = groups.some((g) => g.files.length || g.note);
  const fileCount = groups.reduce((t, g) => t + g.files.length, 0);
  // The tracker starts once there is something to track.
  const tracked = delivery && !removed && !cancelled && TRACK.some((s) => s.step === delivery.status);
  const parcels = tracked && delivery.parcels?.length > 0;
  const units = order.items.reduce((t, i) => t + i.quantity, 0);
  const discount = parcel ? order.discountPaise : Math.max(0, (order.subtotalPaise || 0) - order.amountPaise);
  const cart = Boolean(order.isCart);
  const returnable = !removed && (delivery?.status === "delivered" || order.returns?.length > 0 || order.items.some((i) => i.returnOptions));

  const save = async (address) => {
    const result = await (orderKey ? checkoutApi.address(order.orderId, orderKey, address) : ordersApi.address(order.orderId, address));
    toast.success("Your order is placed. We'll email you when it is sent.");
    onChange(result.order, true);
  };

  return (
    <div className="space-y-3 sm:space-y-4">
      {hero && <Hero order={order} mine={mine} />}
      {removed && <Alert>This order was closed. Please contact support.</Alert>}

      {hasDownloads && (
        <Section title={order.items.length > 1 && !parcel ? "Your downloads" : "Your printable books"} Icon={DownloadSimple} tone="bg-cta text-on-cta"
          text={fileCount ? `${fileCount} file${fileCount === 1 ? "" : "s"} · download and print${parcel && !cancelled ? " now, no need to wait for the parcel" : " any time"}` : undefined}>
          <div className="space-y-3">
            {fileCount > 0 && <InAppNotice orderId={order.orderId} orderKey={orderKey} />}
            <Downloads groups={groups} {...fileSources(order.orderId, orderKey)} titles={order.items.length > 1} compact moreLink={downloadsPath(order.orderId)} />
          </div>
        </Section>
      )}

      {tracked && (
        <Section title="Delivery progress" Icon={Truck} tone="bg-sky-soft text-primary">
          <div className="space-y-3">
            <Tracker delivery={delivery} />
            {parcels && <Parcels delivery={delivery} />}
            <Courier delivery={delivery} />
          </div>
        </Section>
      )}

      {cancelled && (order.cancellation || (cart && order.refund?.amountPaise > 0) || order.cancellations?.length > 0) && (
        <div className="space-y-3">
          <RefundSummary order={order} />
          {cart && <CartCancellations order={order} />}
        </div>
      )}

      <Section title="Your order" Icon={ShoppingBag} text={`${units} item${units === 1 ? "" : "s"} · ${day(order.paidAt || order.createdAt)}`}>
        {/* No asking for ratings while the order still needs its address. */}
        <CartLines key={order.items.map((i) => `${i.activeQuantity}${i.canReview}`).join()} order={order} orderKey={orderKey} saveReview={saveReview} reviews={!addressNeeded} />
        <dl aria-label="Payment summary" className="mt-3 space-y-1.5 rounded-2xl bg-surface-2 p-3">
          <Amount label="Items">{money(order.subtotalPaise)}</Amount>
          {discount > 0 && <Amount label={`Coupon ${order.couponCode || ""}`} tone="text-success">− {rupees(discount)}</Amount>}
          {parcel && <Amount label="Delivery">{money(order.shippingPaise)}</Amount>}
          <Amount label={paid ? "Total paid" : cancelled ? "Order total" : "To pay"} strong>{money(order.amountPaise)}</Amount>
        </dl>
        {!parcel && order.amountPaise > 0 && <p className="mt-2 text-sm text-muted">{PRINTABLE_FINAL}</p>}
      </Section>

      {unpaid && !removed && <PayNowButton orderId={order.orderId} orderKey={orderKey} onPaid={onPaid} />}
      {/* The payment page has its own panel for checking; a saved order needs the button here. */}
      {unpaid && !removed && mine && <AlreadyPaid orderId={order.orderId} orderKey={orderKey} onResult={(next) => { toast.success("Payment received."); onChange(next, true); }} />}

      {addressNeeded && (
        <>
          <Section id={ADDRESS_ID} title="Where should we send it?" text="The last step: this places your order." Icon={MapPin} tone="bg-sale text-on-cta" className="border-2 !border-primary/30">
            <AddressForm order={order} onSave={save} />
          </Section>
          <ToAddress />
        </>
      )}

      {delivery?.address && (
        <Section title="Delivering to" Icon={MapPin} tone="bg-mint-soft text-success">
          <Address a={delivery.address} />
        </Section>
      )}

      {children}

      {returnable && (
        <Section title="Returns and refunds" Icon={ArrowUUpLeft}>
          <Returns order={order} orderKey={orderKey} onChange={(next) => onChange(next, false)} />
        </Section>
      )}

      {order.emailStatus && (
        <p className="flex items-start gap-2.5 rounded-2xl bg-surface-2 p-3 text-sm">
          <EnvelopeSimple size={20} weight="duotone" className="shrink-0 text-primary" aria-hidden="true" />
          <span>{order.emailStatus === "sent" ? "We've emailed you this order. Not there? Check Spam and Promotions." : "An email about this order is on its way."}</span>
        </p>
      )}

      {/* Only when cancelling is allowed, and last: easy to find, hard to tap by mistake. */}
      {order.canCancel && !removed && (
        <div className="space-y-2 px-1 pt-1">
          {cart && paid
            ? <CancelItems order={order} orderKey={orderKey} onDone={(next) => onChange(next, true)} />
            : <CancelOrder order={order} orderKey={orderKey} onDone={(next) => onChange(next, true)} />}
          {!cart && <p className="text-center text-sm text-muted">{printedCancelPolicy(order.cancellationFeePaise)}</p>}
        </div>
      )}
      {cart && paid && !cancelled && delivery?.status !== "delivered" && !order.canCancel && order.cancelPolicy?.blocked && <p className="px-1 text-center text-sm text-muted">{order.cancelPolicy.blocked}</p>}
    </div>
  );
}
