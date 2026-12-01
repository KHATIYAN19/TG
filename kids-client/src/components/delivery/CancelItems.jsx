import { useEffect, useId, useRef, useState } from "react";
import { Minus, Plus } from "@phosphor-icons/react";

import { checkoutApi } from "../../api/checkout.js";
import { ordersApi } from "../../api/orders.js";
import { useSubmit } from "../../hooks/useSubmit.js";
import RefundBreakdown from "../shop/RefundBreakdown.jsx";
import Alert from "../ui/Alert.jsx";
import Button from "../ui/Button.jsx";
import Modal from "../ui/Modal.jsx";

/* Cancel some items (or all) of a paid cart order. Nothing happens until the figures have been seen. */
function CancelDialog({ order, orderKey, onDone, onClose }) {
  const items = order.items.filter((i) => i.canCancel);
  // Units in a parcel that has arrived can't be cancelled, so a line may be only partly open.
  const most = (i) => i.cancellableQuantity ?? i.activeQuantity;
  const locked = order.items.filter((i) => !i.canCancel && i.activeQuantity > 0);
  const { requireReason, freeUntil } = order.cancelPolicy;
  const wholeOnly = !order.cancelPolicy.allowPartial;
  const [picked, setPicked] = useState(() => (wholeOnly || (items.length === 1 && most(items[0]) === 1) ? Object.fromEntries(items.map((i) => [i.lineId, most(i)])) : {}));
  const [quote, setQuote] = useState(null);
  const [quoteError, setQuoteError] = useState("");
  const [round, setRound] = useState(0); // asks for the figures again after they changed
  const [reason, setReason] = useState("");
  const [changed, setChanged] = useState("");
  const { busy, failure, run } = useSubmit();
  const request = useRef(0);
  const id = useId();

  const lines = Object.entries(picked).filter(([, q]) => q > 0).map(([lineId, quantity]) => ({ lineId, quantity }));
  const key = JSON.stringify(lines);
  const everything = items.every((i) => picked[i.lineId] === most(i));

  useEffect(() => {
    const mine = ++request.current;
    setQuote(null);
    setQuoteError("");
    if (!lines.length) return undefined;
    const timer = setTimeout(() => {
      (orderKey ? checkoutApi.cancelQuote(order.orderId, orderKey, { lines }) : ordersApi.cancelQuote(order.orderId, { lines })).then(
        (q) => mine === request.current && setQuote({ ...q, key }),
        (e) => mine === request.current && setQuoteError(e.message)
      );
    }, 300);
    return () => clearTimeout(timer);
  }, [key, round]); // eslint-disable-line react-hooks/exhaustive-deps

  const choose = (lineId, quantity) => { setChanged(""); setPicked((p) => ({ ...p, [lineId]: quantity })); };

  const confirm = (event) => {
    event.preventDefault();
    if (!quote || quote.key !== key) return;
    run(async () => {
      if (requireReason && !reason.trim()) throw new Error("Tell us why you are cancelling.");
      setChanged("");
      const body = { expectedRefundPaise: quote.refundPaise, reason: reason.trim(), lines };
      try {
        const result = await (orderKey ? checkoutApi.cancel(order.orderId, orderKey, body) : ordersApi.cancel(order.orderId, body));
        onDone(result.order);
      } catch (error) {
        if (error.code !== "REFUND_CHANGED") throw error;
        setChanged(error.message);
        setRound((r) => r + 1);
      }
    });
  };

  const step = "grid h-10 w-10 place-items-center rounded-full bg-grape-soft disabled:opacity-40";

  return (
    <Modal sheet title={wholeOnly ? "Cancel this order?" : "Cancel items"} onClose={busy ? () => {} : onClose}>
      <form onSubmit={confirm} className="space-y-4">
        <p className="text-sm text-muted">{wholeOnly ? "This order can only be cancelled as a whole." : "Choose how many of each item to cancel."}</p>
        {!wholeOnly && (
          <>
            <button type="button" className="link text-sm" onClick={() => { setChanged(""); setPicked(everything ? {} : Object.fromEntries(items.map((i) => [i.lineId, most(i)]))); }}>
              {everything ? "Clear selection" : "Select everything"}
            </button>
            <ul className="space-y-2">
              {items.map((item) => {
                const n = picked[item.lineId] || 0;
                return (
                  <li key={item.lineId} className={`flex items-center gap-3 rounded-2xl border-2 p-3 ${n ? "border-primary bg-grape-soft" : "border-line"}`}>
                    <span className="min-w-0 flex-1 break-words text-sm font-bold">{item.title}<span className="block font-medium text-muted">{most(item) < item.activeQuantity ? `${most(item)} of ${item.activeQuantity} can be cancelled` : `${item.activeQuantity} on this order`}</span></span>
                    <span className="flex items-center gap-1.5">
                      <button type="button" className={step} aria-label={`Cancel one less of ${item.title}`} disabled={busy || n <= 0} onClick={() => choose(item.lineId, n - 1)}><Minus size={16} weight="bold" aria-hidden="true" /></button>
                      <output aria-live="polite" className="w-6 text-center font-extrabold">{n}</output>
                      <button type="button" className={step} aria-label={`Cancel one more of ${item.title}`} disabled={busy || n >= most(item)} onClick={() => choose(item.lineId, n + 1)}><Plus size={16} weight="bold" aria-hidden="true" /></button>
                    </span>
                  </li>
                );
              })}
            </ul>
          </>
        )}
        {locked.length > 0 && (
          <ul aria-label="Items that can't be cancelled" className="space-y-1">
            {locked.map((i) => (
              <li key={i.lineId} className="flex justify-between gap-3 rounded-2xl bg-surface-2 p-3 text-sm text-muted">
                <span className="min-w-0 break-words font-bold">{i.title} × {i.activeQuantity}</span>
                <span className="shrink-0 font-extrabold">Not cancellable</span>
              </li>
            ))}
          </ul>
        )}
        {freeUntil && new Date(freeUntil) > new Date() && <p className="rounded-2xl bg-mint-soft p-3 text-sm font-bold">No cancellation fee until {new Date(freeUntil).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}.</p>}

        {changed && <Alert>{changed}</Alert>}
        {quoteError && <Alert>{quoteError}</Alert>}
        {lines.length > 0 && !quote && !quoteError && <p role="status" className="text-sm font-bold">Working out your refund…</p>}
        {quote && <RefundBreakdown quote={quote} />}
        {quote && (
          <p className="text-sm text-muted">
            {quote.refundPaise > 0 ? "Our team then starts the refund. It goes back the way you paid; banks usually take 5 to 7 working days after it starts." : "Nothing will be refunded for this."}
          </p>
        )}
        {quote && order.delivery?.status === "shipped" && <p className="text-sm font-bold">Your parcel is already on its way. Please contact support about returning cancelled items.</p>}

        <div>
          <label htmlFor={id} className="mb-1.5 block text-sm font-bold">Why are you cancelling? <span className="font-semibold text-muted">{requireReason ? "(required)" : "(optional)"}</span></label>
          <textarea id={id} rows={2} maxLength={300} aria-required={requireReason || undefined} value={reason} onChange={(e) => setReason(e.target.value)} className="field h-auto py-3" />
        </div>
        {failure && <Alert retryAfter={failure.retryAfter}>{failure.message}</Alert>}
        <p className="text-sm font-bold">Cancelled items can't be added back.</p>
        <div className="space-y-2">
          <Button type="button" block disabled={busy} onClick={onClose}>Keep my order</Button>
          <Button variant="outline" block busy={busy} disabled={!quote || quote.key !== key}>
            {quote?.full ? "Yes, cancel order" : "Yes, cancel these items"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export default function CancelItems({ order, orderKey, onDone }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" variant="outline" size="sm" block onClick={() => setOpen(true)}>{order.cancelPolicy.allowPartial ? "Cancel items or order" : "Cancel order"}</Button>
      {open && <CancelDialog order={order} orderKey={orderKey} onClose={() => setOpen(false)} onDone={(next) => { setOpen(false); onDone(next); }} />}
    </>
  );
}
