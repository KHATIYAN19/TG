import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { Clock, XCircle } from "@phosphor-icons/react";

import { checkoutApi } from "../api/checkout.js";
import { ordersApi } from "../api/orders.js";
import { useAuth } from "../auth/AuthContext.jsx";
import PaymentStatus from "../components/checkout/PaymentStatus.jsx";
import Steps from "../components/checkout/Steps.jsx";
import Recommendations from "../components/store/Recommendations.jsx";
import { forgetPurchased } from "../hooks/usePurchased.js";
import { cart } from "../lib/cart.js";
import { orderKeyFor, saveOrderBooks, saveOrderKey } from "../lib/orderKeys.js";
import OrderResult from "../components/result/OrderResult.jsx";
import Alert from "../components/ui/Alert.jsx";
import Button from "../components/ui/Button.jsx";
import Spinner from "../components/ui/Spinner.jsx";
import { PRODUCT } from "../config/product.js";
import { trackPurchase } from "../lib/metaPixel.js";

// Seconds to wait before each new check: quick at first, when most payments arrive. Well inside the rate limit.
const WAITS = [2, 2, 3, 4, 6, 8, 12, 20];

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
  const [checking, setChecking] = useState(false); // a question is out
  const [auto, setAuto] = useState(false); // another is coming by itself
  const timer = useRef(null);
  const run = useRef(0);
  const lastAsked = useRef(0);

  /*
    Every answer is shown as soon as it comes, and what is on the screen stays there while we ask again.
    A failed question keeps the last answer and says what went wrong.
  */
  const check = useCallback((attempt, mine) => {
    setChecking(true);
    setAuto(false);
    lastAsked.current = Date.now();
    const again = (pending) => {
      if (!pending || attempt >= WAITS.length) return;
      setAuto(true);
      timer.current = setTimeout(() => check(attempt + 1, mine), WAITS[attempt] * 1000);
    };
    (orderKey ? checkoutApi.verify(orderId, orderKey) : ordersApi.verify(orderId)).then(
      (r) => {
        if (mine !== run.current) return;
        setChecking(false);
        if (r.state === "paid") {
          forgetPurchased();
          trackPurchase(r.order); // Meta pixel, Meta-ad sales only; same event id as the server's send, so Meta counts it once
          cart.paid([orderId]);
          // Printed books are not marked "Purchased": they can be ordered again, or cancelled.
          if (orderKey && r.order.kind !== "physical") saveOrderBooks(orderId, r.order.items.map((i) => i.bookSlug));
        }
        // A printed order is shown from the second answer, so it can be paid or cancelled while we keep checking.
        setView({ state: r.state, progress: r.progress, order: r.order, checkedAt: Date.now(), showOrder: attempt > 0 || r.state !== "pending" });
        again(r.state === "pending" && !r.order.cancellation);
      },
      (error) => {
        if (mine !== run.current) return;
        setChecking(false);
        setView((v) => (v.order ? { ...v, error, showOrder: true } : { state: "error", error }));
        // A slow or unreachable payment company is worth another try; other problems are not.
        again(["GATEWAY_SLOW", "GATEWAY_ERROR", "NETWORK"].includes(error.code));
      }
    );
  }, [orderId, orderKey]);

  /* Asks now, from the first quick step again. */
  const ask = useCallback(() => {
    clearTimeout(timer.current);
    run.current += 1;
    check(0, run.current);
  }, [check]);

  const start = useCallback(() => {
    setView({ state: "checking" });
    ask();
  }, [ask]);

  // Back from the UPI or bank app: ask at once instead of waiting for the next turn.
  const waiting = view.state === "pending";
  useEffect(() => {
    if (!waiting) return undefined;
    const back = () => { if (document.visibilityState === "visible" && Date.now() - lastAsked.current > 2000) ask(); };
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [waiting, ask]);

  useEffect(() => {
    document.title = `Payment | ${PRODUCT.name}`;
    if (!orderKey && status === "loading") return undefined;
    if (!orderId) setView({ state: "error", error: { message: "No order was given." } });
    else if (!orderKey && status !== "authed") setView({ state: "locked" });
    else start();
    return () => { run.current += 1; clearTimeout(timer.current); };
  }, [orderId, orderKey, status, start]);

  const printed = view.order?.kind === "physical" && view.showOrder;
  const stage = view.order?.delivery?.status;
  const cancelled = Boolean(view.order?.cancellation) || stage === "cancelled";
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
  const updated = (order, moved) => {
    // What the buyer just did is newer than any check still on its way.
    run.current += 1;
    clearTimeout(timer.current);
    setChecking(false);
    setAuto(false);
    setView((v) => ({ state: order.status === "paid" ? "paid" : v.state, order, showOrder: true }));
    // The order took a step: the news is at the top. Moved once the new page is drawn: Safari drops a
    // scroll begun while the content under it is being replaced.
    if (moved) requestAnimationFrame(() => requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: "instant" })));
  };

  // compact: while a payment is unsettled, the check button below must fit on a phone's first screen.
  const Title = ({ Icon, tone, children, text, compact }) => (
    <div className="text-center">
      <Icon size={compact ? 44 : 64} weight="duotone" className={`mx-auto ${tone}`} aria-hidden="true" />
      <h1 className="mt-2 text-2xl font-bold">{children}</h1>
      {text && <p className={`mt-1 text-muted ${compact ? "text-sm" : ""}`}>{text}</p>}
    </div>
  );
  const unsettled = (view.state === "pending" || view.state === "failed") && !cancelled;
  // A printed order shows in every state (pay, add the address, cancel). A download once it is paid.
  const showOrder = Boolean(view.order) && (printed || view.state === "paid");
  // The order's own header says what happened, except while the payment itself is in question.
  const ownHeader = showOrder && !unsettled;

  return (
    <>
      <div className="mx-auto w-full max-w-2xl space-y-3 px-3 py-3 sm:space-y-4 sm:px-6 sm:py-8">
      {!ownHeader && view.state !== "locked" && <Steps current={step} printed={printed} />}
      <div role="status" aria-live="polite" className={ownHeader ? "sr-only" : "space-y-4"}>
        {ownHeader && <p>{view.state === "paid" ? "Payment confirmed." : "Order updated."}</p>}
        {view.state === "checking" && (
          <div className="text-center">
            <Spinner label="Checking your payment" />
            <h1 className="mt-3 text-2xl font-bold">Checking your payment…</h1>
            <p className="mt-1 text-muted">This takes a few seconds. Please keep this page open.</p>
          </div>
        )}
        {view.state === "pending" && !cancelled && (
          <Title compact Icon={Clock} tone="text-primary" text="If money left your account, don't pay again.">
            Not confirmed yet
          </Title>
        )}
        {view.state === "failed" && !cancelled && (
          <Title compact Icon={XCircle} tone="text-danger" text="You can try again. If money left your account, contact support with the order number below.">
            Payment didn't go through
          </Title>
        )}
      </div>

      {/* Not settled yet: what was found, and a button that stays. */}
      {unsettled && (
        <PaymentStatus state={view.state} progress={view.progress} checking={checking} checkedAt={view.checkedAt} auto={auto} error={view.error} onCheck={ask} />
      )}

      {view.state === "locked" && (
        <div className="space-y-3 text-center">
          <h1 className="text-2xl font-extrabold">Open this order</h1>
          <p className="text-muted">Use the button in your purchase email, or log in with the email you bought with.</p>
          <Button to="/login" state={{ from: `/payment/result${search}` }} block>Log in</Button>
          <Button to="/signup" state={{ from: `/payment/result${search}` }} variant="outline" block>Create account with that email</Button>
        </div>
      )}

      {showOrder && (
        <OrderResult
          key={view.order.status} order={view.order} orderKey={orderKey || undefined} hero={ownHeader} onChange={updated} onPaid={paidNow}
          saveReview={orderKey ? async (slug, fields) => (await checkoutApi.review(orderId, orderKey, { slug, ...fields })).review : undefined}
        >
          {view.state === "paid" && orderKey && status !== "authed" && (printed
            ? <ComeBack email={view.order.customer.email} addressNeeded={addressNeeded} />
            : <p className="rounded-2xl bg-sun-soft p-4 text-sm font-bold">We're emailing you a private link to these downloads. Keep that email, and don't forward it.</p>)}
        </OrderResult>
      )}
      {view.state === "error" && <Alert retryAfter={view.error.retryAfter}>{view.error.message}</Alert>}
      {orderId && !showOrder && <p className="break-all text-center text-xs text-muted">Order {orderId}</p>}

      <div className="space-y-2.5 pt-1">
        {view.state === "error" && orderId && <Button type="button" block busy={checking} onClick={start}>Check again</Button>}
        {view.state === "failed" && !printed && (view.order?.bundleSlug || view.order?.slug) && <Button to={view.order.bundleSlug ? `/bundles/${view.order.bundleSlug}` : `/books/${view.order.slug}?format=printable`} block>Try again</Button>}
        {view.state !== "checking" && status === "authed" && <Button to="/library" variant="outline" block>Go to my orders</Button>}
        {view.state !== "checking" && <Button to={view.order?.isCart ? "/shop" : "/books"} variant="ghost" block>{view.order?.isCart ? "Continue shopping" : "Browse books"}</Button>}
      </div>
      </div>
      {view.state === "paid" && !addressNeeded && !view.order.isCart && <div className="container-page pb-6"><Recommendations like={view.order.items.map((i) => i.bookSlug).join(",")} format={printed ? "physical" : "digital"} /></div>}
    </>
  );
}
