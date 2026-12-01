/*
  The page made for getting your files, and where the button in a purchase email goes.
  It opens with the order's private key (from the email, or kept on this device) or by signing in.
*/
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { CheckCircle, Clock, DownloadSimple, EnvelopeSimple, LockSimple, Package } from "@phosphor-icons/react";

import { checkoutApi } from "../api/checkout.js";
import { ordersApi } from "../api/orders.js";
import { useAuth } from "../auth/AuthContext.jsx";
import PaymentStatus from "../components/checkout/PaymentStatus.jsx";
import { OrderId } from "../components/delivery/OrderParts.jsx";
import Downloads, { DownloadHelp, InAppNotice } from "../components/library/Downloads.jsx";
import { downloadGroups, fileSources } from "../components/library/downloadData.jsx";
import Alert from "../components/ui/Alert.jsx";
import Button from "../components/ui/Button.jsx";
import Spinner from "../components/ui/Spinner.jsx";
import { PRODUCT } from "../config/product.js";
import { orderKeyFor, saveOrderKey } from "../lib/orderKeys.js";
import { fileSize } from "../lib/download.js";

export default function DownloadsPage() {
  const [params] = useSearchParams();
  const orderId = params.get("order") || "";
  return <ForOrder key={orderId} orderId={orderId} />;
}

const Message = ({ Icon, title, text, children }) => (
  <div className="space-y-3 rounded-3xl border border-line bg-surface px-4 py-6 text-center shadow-card">
    <Icon size={48} weight="duotone" className="mx-auto text-primary" aria-hidden="true" />
    <h1 className="text-xl font-bold">{title}</h1>
    {text && <p className="text-muted">{text}</p>}
    {children}
  </div>
);

/* Why there is nothing to download, in the order the reasons matter. */
const emptyReason = (order) => {
  if (order.access === "removed") return ["Access to this order was removed", "Please contact support if you think this is a mistake."];
  if (order.access === "expired" || order.items.some((i) => i.access === "expired")) return ["Your access has ended", "The time to download these files is over."];
  if (order.items.some((i) => i.returnedQuantity > 0)) return ["These books were refunded", "Their downloads are switched off."];
  return ["This order has no downloads", "It has no printable books in it."];
};

function Ready({ order, orderKey, signedIn }) {
  const groups = downloadGroups(order);
  const files = order.items.flatMap((i) => i.files);
  const parcel = order.kind === "physical";

  if (!files.length) {
    const [title, text] = emptyReason(order);
    return (
      <Message Icon={LockSimple} title={title} text={text}>
        <Button to="/contact" variant="outline" block>Contact support</Button>
      </Message>
    );
  }
  return (
    <>
      <header className="flex items-center gap-3 px-1">
        <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-mint-soft text-success"><CheckCircle size={30} weight="fill" aria-hidden="true" /></span>
        <div className="min-w-0">
          <h1 className="text-2xl font-bold leading-tight">Your files are ready</h1>
          <p className="break-words text-sm text-muted">{order.title} · {files.length} file{files.length === 1 ? "" : "s"} · {fileSize(files.reduce((t, f) => t + (f.size || 0), 0))}</p>
        </div>
      </header>

      <InAppNotice orderId={order.orderId} orderKey={orderKey} />

      <section aria-label="Your files">
        <Downloads groups={groups} {...fileSources(order.orderId, orderKey)} titles={groups.length > 1} />
      </section>

      <DownloadHelp />

      {order.emailStatus && (
        <p className="flex gap-2 rounded-2xl bg-surface-2 p-3 text-sm">
          <EnvelopeSimple size={20} weight="duotone" className="shrink-0 text-primary" aria-hidden="true" />
          <span>{order.emailStatus === "sent" ? "We emailed this order from purchases@thedoodle.in. Not there? Check Spam and Promotions." : "Your email from purchases@thedoodle.in is on its way."}</span>
        </p>
      )}

      <p className="px-1 text-sm text-muted">These files are for your family's personal use. Please don't share or resell them.</p>

      <div className="flex items-center justify-between gap-3 rounded-2xl border border-line bg-surface px-3 py-2">
        <span className="shrink-0 text-sm text-muted">Order ID</span>
        <OrderId id={order.orderId} />
      </div>

      <div className="space-y-2">
        {parcel && <Button to={orderKey ? `/payment/result?order=${encodeURIComponent(order.orderId)}` : `/library/${encodeURIComponent(order.orderId)}`} variant="outline" block><Package size={20} weight="duotone" aria-hidden="true" /> Track my printed order</Button>}
        {signedIn && <Button to="/library" variant="outline" block>My orders</Button>}
        <Button to="/books?format=printable" variant="ghost" block>Browse more printable books</Button>
      </div>
    </>
  );
}

function ForOrder({ orderId }) {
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

  const [view, setView] = useState({ state: "loading" });
  const [checking, setChecking] = useState(false);
  const run = useRef(0);
  // keep = asked again from a screen already showing an answer: it stays while we ask.
  const load = useCallback((keep = false) => {
    const mine = ++run.current;
    setChecking(true);
    if (!keep) setView({ state: "loading" });
    (orderKey ? checkoutApi.verify(orderId, orderKey) : ordersApi.verify(orderId)).then(
      (r) => {
        if (mine !== run.current) return;
        setChecking(false);
        setView({ state: r.order.status === "paid" ? "ready" : r.state === "failed" ? "failed" : "pending", progress: r.progress, order: r.order, checkedAt: Date.now() });
      },
      (error) => {
        if (mine !== run.current) return;
        setChecking(false);
        setView((v) => (keep === true && v.order ? { ...v, error } : { state: "error", error }));
      }
    );
  }, [orderId, orderKey]);

  const locked = !orderKey && status !== "authed" && status !== "loading";
  useEffect(() => { document.title = `Your downloads | ${PRODUCT.name}`; }, []);
  useEffect(() => {
    if (!orderId || (!orderKey && status !== "authed")) return undefined;
    load();
    return () => { run.current += 1; };
  }, [orderId, orderKey, status, load]);

  const from = `/downloads${search}`;
  let body;
  if (!orderId) body = <Message Icon={DownloadSimple} title="Open your order" text="Use the download button in your purchase email, or find the order in My orders."><Button to="/library" block>My orders</Button></Message>;
  else if (locked) {
    body = (
      <Message Icon={LockSimple} title="Log in to get your files" text="Use the email you bought with. We'll bring you straight back here.">
        <Button to="/login" state={{ from }} block>Log in</Button>
        <Button to="/signup" state={{ from }} variant="outline" block>Create account with that email</Button>
      </Message>
    );
  } else if (view.state === "loading") body = <div className="py-16 text-center"><Spinner label="Getting your files" /><p className="mt-3 font-bold">Getting your files…</p></div>;
  else if (view.state === "ready") body = <Ready order={view.order} orderKey={orderKey || undefined} signedIn={status === "authed"} />;
  else if (view.state === "error") {
    body = (
      <div className="space-y-3">
        <Alert retryAfter={view.error.retryAfter}>{view.error.message}</Alert>
        <Button type="button" block busy={checking} onClick={() => load()}>Try again</Button>
        {status !== "authed" && <p className="text-center text-sm"><Link to="/login" state={{ from }} className="link">Log in with the email you bought with</Link></p>}
      </div>
    );
  } else {
    body = (
      <Message Icon={Clock} title={view.state === "failed" ? "This payment didn't go through" : "Payment not confirmed yet"} text="Your files appear here once the payment is confirmed. If money left your account, don't pay again.">
        <PaymentStatus state={view.state} progress={view.progress} checking={checking} checkedAt={view.checkedAt} error={view.error} onCheck={() => load(true)} />
        <Button to={`/payment/result?order=${encodeURIComponent(orderId)}`} variant="outline" block>View my order</Button>
      </Message>
    );
  }

  return <div className="mx-auto w-full max-w-xl space-y-3 px-3 pb-8 pt-4 sm:space-y-4 sm:px-6 sm:pt-8">{body}</div>;
}
