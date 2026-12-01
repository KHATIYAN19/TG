import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { CheckCircle, Clock, XCircle } from "@phosphor-icons/react";

import { checkoutApi } from "../api/checkout.js";
import { ordersApi } from "../api/orders.js";
import { useAuth } from "../auth/AuthContext.jsx";
import Steps from "../components/checkout/Steps.jsx";
import Recommendations from "../components/store/Recommendations.jsx";
import { forgetPurchased } from "../hooks/usePurchased.js";
import { cart } from "../lib/cart.js";
import { orderKeyFor, saveOrderBooks, saveOrderKey } from "../lib/orderKeys.js";
import PrintedOrder from "../components/delivery/PrintedOrder.jsx";
import Purchase from "../components/library/Purchase.jsx";
import Alert from "../components/ui/Alert.jsx";
import Button from "../components/ui/Button.jsx";
import Spinner from "../components/ui/Spinner.jsx";
import { PRODUCT } from "../config/product.js";

// Seconds to wait before each new check. Banks can take a moment; this stays well inside the rate limit.
const WAITS = [3, 4, 6, 10, 15];

/* A buyer without an account: how to get back to this order later. */
const ComeBack = ({ email, addressNeeded }) => (
  <div className="space-y-3 rounded-2xl bg-sun-soft p-4 text-sm">
    <p className="font-bold">{addressNeeded ? "Can't add your address right now? Your payment is safe." : "Want to check this order later?"}</p>
    <p>Use the private link we email you, or log in (or create an account) with <strong className="break-all">{email}</strong> and open <strong>My orders</strong>{addressNeeded ? " to finish your order." : "."}</p>
    <div className="grid grid-cols-2 gap-2">
      <Button to="/login" state={{ from: "/library" }} variant="outline" size="sm">Log in</Button>
      <Button to="/signup" state={{ from: "/library" }} variant="outline" size="sm">Create account</Button>
    </div>
  </div>
);

/*
  Where every payment ends, with or without an account. The address only names the order; the server says
  what really happened. Opening it needs the order's private key (this device or the email link) or the buyer's sign-in.
*/
export default function PaymentResultPage() {
  const [params] = useSearchParams();
  const orderId = params.get("order") || "";
  // A restarted payment moves to a new order number: everything below starts afresh for it.
  return <Result key={orderId} orderId={orderId} />;
}

function Result({ orderId }) {
  const { hash, search } = useLocation();
  const navigate = useNavigate();
  const { status } = useAuth();
  // From the email link: the key comes after "#". Keep it, then take it out of the address bar.
  const [orderKey] = useState(() => {
    const given = new URLSearchParams(hash.slice(1)).get("key");
    if (given && orderId) saveOrderKey(orderId, given);
    return given || orderKeyFor(orderId);
  });
  useEffect(() => { if (hash) navigate({ search, hash: "" }, { replace: true }); }, [hash, search, navigate]);
  const [view, setView] = useState({ state: "checking" });
  const timer = useRef(null);
  const run = useRef(0);

  const check = useCallback((attempt, mine) => {
    (orderKey ? checkoutApi.verify(orderId, orderKey) : ordersApi.verify(orderId)).then(
      (r) => {
        if (mine !== run.current) return;
        if (r.state === "pending" && !r.order.cancellation && attempt < WAITS.length) {
          timer.current = setTimeout(() => check(attempt + 1, mine), WAITS[attempt] * 1000);
          // A printed order is shown after the second look, so it can be paid or cancelled while we keep checking.
          setView(attempt > 0 && r.order.kind === "physical" ? { state: "pending", order: r.order } : { state: "checking", slow: attempt > 0 });
        } else {
          if (r.state === "paid") {
            forgetPurchased();
            cart.paid([orderId]);
            // Printed books are not marked "Purchased": they can be ordered again, or cancelled.
            if (orderKey && r.order.kind !== "physical") saveOrderBooks(orderId, r.order.items.map((i) => i.bookSlug));
          }
          setView({ state: r.state, order: r.order });
        }
      },
      (error) => mine === run.current && setView({ state: "error", error })
    );
  }, [orderId, orderKey]);

  const start = useCallback(() => {
    clearTimeout(timer.current);
    run.current += 1;
    setView({ state: "checking" });
    check(0, run.current);
  }, [check]);

  useEffect(() => {
    document.title = `Payment | ${PRODUCT.name}`;
    if (!orderKey && status === "loading") return undefined;
    if (!orderId) setView({ state: "error", error: { message: "No order was given." } });
    else if (!orderKey && status !== "authed") setView({ state: "locked" });
    else start();
    return () => { run.current += 1; clearTimeout(timer.current); };
  }, [orderId, orderKey, status, start]);

  const printed = view.order?.kind === "physical";
  const stage = view.order?.delivery?.status;
  const cancelled = Boolean(view.order?.cancellation) || stage === "cancelled";
  const placed = printed && !cancelled && view.state === "paid" && stage !== "awaiting_address";
  const addressNeeded = printed && view.state === "paid" && stage === "awaiting_address";
  const step = view.state !== "paid" ? 1 : !printed ? 3 : addressNeeded ? 2 : 4;

  /* Paid from this page: check this order again, or move to the new number it was restarted under. */
  const paidNow = (next) => {
    if (next === orderId) return start();
    // A restarted cart order has a new number: the cart still belongs to it.
    cart.paid([orderId]);
    return navigate(`/payment/result?order=${encodeURIComponent(next)}`);
  };

  /* The address was saved, or the order was cancelled. */
  const updated = (order) => {
    // What the buyer just did is newer than any check still on its way.
    run.current += 1;
    clearTimeout(timer.current);
    const jump = order.delivery?.status !== "delivered";
    setView((v) => ({ state: v.state, order }));
    if (jump) window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const Title = ({ Icon, tone, children, text }) => (
    <div className="text-center">
      <Icon size={64} weight="duotone" className={`mx-auto ${tone}`} aria-hidden="true" />
      <h1 className="mt-2 text-2xl font-bold">{children}</h1>
      {text && <p className="mt-1 text-muted">{text}</p>}
    </div>
  );

  return (
    <>
      <div className="container-page max-w-3xl space-y-4 py-8">
      {view.state !== "locked" && !cancelled && <Steps current={step} printed={printed} />}
      <div role="status" aria-live="polite" className="space-y-4">
        {view.state === "checking" && (
          <div className="text-center">
            <Spinner label="Checking your payment" />
            <h1 className="mt-3 text-2xl font-bold">Checking your payment…</h1>
            <p className="mt-1 text-muted">{view.slow ? "Your bank is taking a little longer." : "This takes a few seconds."} Please keep this page open.</p>
          </div>
        )}
        {view.state === "paid" && !printed && <Title Icon={CheckCircle} tone="text-success" text="Your printable books are ready. Download them below.">Thank you!</Title>}
        {addressNeeded && <Title Icon={CheckCircle} tone="text-success" text="Now add your delivery address to place the order.">Payment received!</Title>}
        {placed && <Title Icon={CheckCircle} tone="text-success" text="Here are your order details. Please keep your order ID.">{stage === "placed" ? "Your order is placed!" : "Your order"}</Title>}
        {cancelled && <Title Icon={XCircle} tone="text-danger" text="Your cancellation and refund details are below.">Order cancelled</Title>}
        {view.state === "pending" && !cancelled && (
          <Title Icon={Clock} tone="text-primary" text="If money left your account, don't pay again. Your order will update as soon as the payment is confirmed.">
            Not confirmed yet
          </Title>
        )}
        {view.state === "failed" && !cancelled && (
          <Title Icon={XCircle} tone="text-danger" text="You can try again. If money left your account, contact support with the order number below.">
            Payment didn't go through
          </Title>
        )}
      </div>

      {view.state === "locked" && (
        <div className="space-y-3 text-center">
          <h1 className="text-2xl font-extrabold">Open this order</h1>
          <p className="text-muted">Use the button in your purchase email, or log in with the email you bought with.</p>
          <Button to="/login" state={{ from: `/payment/result${search}` }} block>Log in</Button>
          <Button to="/signup" state={{ from: `/payment/result${search}` }} variant="outline" block>Create account with that email</Button>
        </div>
      )}

      {/* A printed order shows in every state: pay, add the address, change it, or cancel. */}
      {printed && (
        <>
          <PrintedOrder key={view.order.status} order={view.order} orderKey={orderKey || undefined} onChange={updated} onPaid={paidNow} openForm={addressNeeded} defaultOpen />
          {view.state === "paid" && orderKey && status !== "authed" && <ComeBack email={view.order.customer.email} addressNeeded={addressNeeded} />}
        </>
      )}

      {view.state === "paid" && !printed && (
        <>
          <Purchase
            defaultOpen
            purchase={view.order}
            orderKey={orderKey || undefined}
            getLink={orderKey ? (fileId) => checkoutApi.download(orderId, orderKey, fileId) : undefined}
            saveReview={orderKey ? async (slug, fields) => (await checkoutApi.review(orderId, orderKey, { slug, ...fields })).review : undefined}
          />
          {orderKey && status !== "authed" && (
            <p className="rounded-2xl bg-sun-soft p-4 text-sm font-bold">We're emailing you a private link to these downloads. Keep that email, and don't forward it.</p>
          )}
        </>
      )}
      {view.state === "error" && <Alert retryAfter={view.error.retryAfter}>{view.error.message}</Alert>}
      {orderId && view.state !== "paid" && <p className="break-all text-center text-xs text-muted">Order {orderId}</p>}

      <div className="space-y-3">
        {(view.state === "pending" || view.state === "error") && !cancelled && orderId && <Button type="button" block onClick={start}>Check again</Button>}
        {view.state === "failed" && !printed && (view.order?.bundleSlug || view.order?.slug) && <Button to={view.order.bundleSlug ? `/bundles/${view.order.bundleSlug}` : `/books/${view.order.slug}?format=printable`} block>Try again</Button>}
        {view.state !== "checking" && status === "authed" && <Button to="/library" variant="outline" block>Go to my orders</Button>}
        {view.state !== "checking" && <Button to={view.order?.isCart ? "/shop" : "/books"} variant="ghost" block>{view.order?.isCart ? "Continue shopping" : "Browse books"}</Button>}
      </div>
      </div>
      {view.state === "paid" && !addressNeeded && !view.order.isCart && <div className="container-page pb-6"><Recommendations like={view.order.items.map((i) => i.bookSlug).join(",")} format={printed ? "physical" : "digital"} /></div>}
    </>
  );
}
