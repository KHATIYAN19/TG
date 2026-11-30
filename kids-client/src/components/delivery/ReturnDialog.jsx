/* Ask for money back or a replacement. Only what each item still offers can be chosen, and the figures show first. */
import { useEffect, useId, useRef, useState } from "react";

import { checkoutApi } from "../../api/checkout.js";
import { ordersApi } from "../../api/orders.js";
import { useSubmit } from "../../hooks/useSubmit.js";
import { rupees } from "../../lib/money.js";
import { FAULT_REASONS, REASONS } from "../../lib/policy.js";
import RefundBreakdown from "../shop/RefundBreakdown.jsx";
import Alert from "../ui/Alert.jsx";
import Button from "../ui/Button.jsx";
import Modal from "../ui/Modal.jsx";

const day = (d) => new Date(d).toLocaleDateString("en-IN", { dateStyle: "medium" });

/* Until when this item can be asked about in this way, or null. */
const until = (item, type, fault) => {
  const o = item.returnOptions;
  if (!o) return null;
  return (type === "refund" ? o.refundUntil : o.replacementUntil) || (fault ? o.faultUntil : null);
};

export default function ReturnDialog({ order, orderKey, onDone, onClose }) {
  const [type, setType] = useState(() => (order.items.some((i) => i.returnOptions?.refundUntil) ? "refund" : "replacement"));
  const [reason, setReason] = useState("");
  const [comment, setComment] = useState("");
  const [picked, setPicked] = useState({});
  const [quote, setQuote] = useState(null);
  const [quoteError, setQuoteError] = useState("");
  const { busy, failure, run } = useSubmit();
  const request = useRef(0);
  const id = useId();

  const fault = FAULT_REASONS.includes(reason);
  const offered = order.items.filter((i) => i.returnOptions);
  // Printable books offer money back only, so "A replacement" appears only if something can be replaced.
  const canReplace = offered.some((i) => i.returnOptions.replacementUntil || i.returnOptions.faultUntil);
  const lines = offered.filter((i) => until(i, type, fault) && picked[i.returnLineId] > 0).map((i) => ({ lineId: i.returnLineId, quantity: picked[i.returnLineId] }));
  const body = { type, reason, lines };
  const key = JSON.stringify(body);

  useEffect(() => {
    const mine = ++request.current;
    setQuote(null);
    setQuoteError("");
    if (!reason || !lines.length) return undefined;
    const timer = setTimeout(() => {
      (orderKey ? checkoutApi.returnQuote(order.orderId, orderKey, body) : ordersApi.returnQuote(order.orderId, body)).then(
        (r) => mine === request.current && setQuote({ ...r.quote, key }),
        (e) => mine === request.current && setQuoteError(e.message)
      );
    }, 300);
    return () => clearTimeout(timer);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = (event) => {
    event.preventDefault();
    if (!quote || quote.key !== key) return;
    run(async () => {
      const full = { ...body, comment: comment.trim() };
      const r = await (orderKey ? checkoutApi.returnCreate(order.orderId, orderKey, full) : ordersApi.returnCreate(order.orderId, full));
      onDone(r.order);
    });
  };

  return (
    <Modal title={canReplace ? "Return or replace" : "Ask for a refund"} onClose={busy ? () => {} : onClose}>
      <form onSubmit={submit} className="space-y-4">
        <fieldset>
          <legend className="mb-1.5 text-sm font-bold">What would you like?</legend>
          <div className={`grid gap-2 ${canReplace ? "grid-cols-2" : ""}`}>
            {[["refund", "Money back"], ...(canReplace ? [["replacement", "A replacement"]] : [])].map(([value, label]) => (
              <label key={value} className={`cursor-pointer rounded-2xl border-2 p-3 text-center text-sm font-extrabold focus-within:ring-2 focus-within:ring-primary ${type === value ? "border-primary bg-grape-soft" : "border-line"}`}>
                <input type="radio" name="type" className="sr-only" checked={type === value} onChange={() => setType(value)} />{label}
              </label>
            ))}
          </div>
        </fieldset>

        <div>
          <label htmlFor={`${id}-r`} className="mb-1.5 block text-sm font-bold">Why?</label>
          <select id={`${id}-r`} className="field" value={reason} onChange={(e) => setReason(e.target.value)}>
            <option value="">Choose a reason</option>
            {REASONS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
          </select>
        </div>

        <ul className="space-y-2">
          {offered.map((item) => {
            const end = until(item, type, fault);
            return (
              <li key={item.returnLineId} className={`flex items-center gap-3 rounded-2xl border-2 p-3 ${end ? "border-line" : "border-line opacity-60"}`}>
                <span className="min-w-0 flex-1 break-words text-sm font-bold">{item.title}{item.printable ? " (printable)" : ""}
                  <span className="block font-medium text-muted">{end ? `Until ${day(end)}` : `No ${type === "refund" ? "refund" : "replacement"} for this${reason ? "" : " (choose a reason)"}`}</span>
                </span>
                <label className="text-sm"><span className="sr-only">How many of {item.title}</span>
                  <select className="field !w-20" disabled={!end} value={end ? picked[item.returnLineId] || 0 : 0} onChange={(e) => setPicked((p) => ({ ...p, [item.returnLineId]: Number(e.target.value) }))}>
                    {Array.from({ length: item.returnOptions.units + 1 }, (_, n) => <option key={n} value={n}>{n}</option>)}
                  </select>
                </label>
              </li>
            );
          })}
        </ul>

        {quoteError && <Alert>{quoteError}</Alert>}
        {quote?.type === "refund" && <RefundBreakdown quote={quote} refundLabel="Expected refund" />}
        {quote?.type === "replacement" && (
          <p className="rounded-2xl border-2 border-sun bg-sun-soft p-3 text-sm font-bold">
            {quote.replacementFeePaise > 0 ? `Replacement fee ${rupees(quote.replacementFeePaise)}. You pay it online only after we approve your request.` : "The replacement is free."}
          </p>
        )}

        <div>
          <label htmlFor={`${id}-c`} className="mb-1.5 block text-sm font-bold">Tell us more <span className="font-semibold text-muted">(optional)</span></label>
          <textarea id={`${id}-c`} rows={2} maxLength={600} value={comment} onChange={(e) => setComment(e.target.value)} className="field h-auto py-3" />
        </div>
        {order.returnPolicyText && <p className="whitespace-pre-line text-sm text-muted">{order.returnPolicyText}</p>}
        <p className="text-sm text-muted">We check every request. {offered.every((i) => i.printable) ? "If we refund a printable book, its download is switched off." : "Please keep the items and their packaging until we reply."}{fault ? " We may ask you for a photo." : ""}</p>
        {failure && <Alert retryAfter={failure.retryAfter}>{failure.message}</Alert>}
        <Button block busy={busy} disabled={!quote || quote.key !== key}>Send request</Button>
        <Button type="button" variant="outline" block disabled={busy} onClick={onClose}>Not now</Button>
      </form>
    </Modal>
  );
}
