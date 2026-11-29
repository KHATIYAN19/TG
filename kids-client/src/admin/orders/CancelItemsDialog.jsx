/* The store cancels some or all items of a cart order. The figures come from the server before anything happens. */
import { useEffect, useRef, useState } from "react";

import RefundBreakdown from "../../components/shop/RefundBreakdown.jsx";
import { useSubmit } from "../../hooks/useSubmit.js";
import { toPaise } from "../../lib/money.js";
import { ErrorNote } from "../components/dialogs.jsx";
import { MoneyField, Switch, TextField } from "../components/fields.jsx";
import { adminApi } from "../lib/api.js";
import Button from "../ui/Button.jsx";
import Modal from "../ui/Modal.jsx";

export default function CancelItemsDialog({ order, onSaved, onClose }) {
  const items = order.items.filter((i) => i.activeQuantity > 0);
  const [picked, setPicked] = useState({});
  const [chargeFee, setChargeFee] = useState(false);
  const [ownFee, setOwnFee] = useState(false);
  const [feeText, setFeeText] = useState("");
  const [note, setNote] = useState("");
  const [quote, setQuote] = useState(null);
  const [quoteError, setQuoteError] = useState(null);
  const [round, setRound] = useState(0);
  const { busy, errors, failure, run } = useSubmit();
  const request = useRef(0);

  const lines = Object.entries(picked).filter(([, q]) => q > 0).map(([lineId, quantity]) => ({ lineId, quantity }));
  // A fee typed by staff replaces the calculated one.
  const typed = ownFee ? toPaise(feeText) : null;
  const custom = ownFee && typed !== null ? { customFeePaise: typed } : {};
  const key = JSON.stringify([lines, chargeFee, custom]);

  useEffect(() => {
    const mine = ++request.current;
    setQuote(null);
    setQuoteError(null);
    if (!lines.length) return;
    adminApi.cancelItems(order.orderId, { lines, chargeFee, ...custom, preview: true }).then(
      (r) => mine === request.current && setQuote({ ...r.quote, key }),
      (e) => mine === request.current && setQuoteError(e)
    );
  }, [key, round]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = (event) => {
    event.preventDefault();
    if (!quote || quote.key !== key) return;
    run(async () => {
      try {
        const r = await adminApi.cancelItems(order.orderId, { lines, chargeFee, ...custom, note: note.trim(), expectedRefundPaise: quote.refundPaise });
        onSaved(r.order, r.message);
        onClose();
      } catch (error) {
        if (error.code === "REFUND_CHANGED") setRound((n) => n + 1);
        throw error;
      }
    }, note.trim().length >= 3 ? {} : { note: "Say why these are cancelled" });
  };

  return (
    <Modal title="Cancel items" text="No money moves until you press “Initiate refund”." onClose={onClose} drawer>
      <form onSubmit={submit} noValidate className="space-y-4">
        <button type="button" className="link text-[13px]" onClick={() => setPicked(Object.fromEntries(items.map((i) => [i.lineId, i.activeQuantity])))}>Select everything</button>
        <ul className="space-y-2">
          {items.map((i) => (
            <li key={i.lineId} className="flex items-center justify-between gap-3 rounded-lg border border-line p-3">
              <span className="min-w-0 break-words font-semibold">{i.title}<span className="block text-[13px] font-normal text-muted">{i.activeQuantity} on the order{i.short ? " · out of stock" : ""}</span></span>
              <label className="flex shrink-0 items-center gap-2 text-[13px] text-muted">Cancel
                <select className="field !w-20" aria-label={`How many of ${i.title} to cancel`} value={picked[i.lineId] || 0} onChange={(e) => setPicked((p) => ({ ...p, [i.lineId]: Number(e.target.value) }))}>
                  {Array.from({ length: i.activeQuantity + 1 }, (_, n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </label>
            </li>
          ))}
        </ul>
        <Switch label="Charge the cancellation fee" hint="Only if the buyer asked you to cancel. Uses the rules agreed when they ordered." checked={chargeFee} onChange={setChargeFee} />
        <Switch label="Set the fee myself" hint="Replaces the calculated fee. Never more than the money being returned." checked={ownFee} onChange={setOwnFee} />
        {ownFee && <MoneyField label="Fee to keep" value={feeText} onChange={setFeeText} error={typed === null ? "Enter an amount" : undefined} />}
        <TextField label="Reason" maxLength={200} value={note} onChange={setNote} error={errors.note} />
        {quoteError && <ErrorNote error={quoteError} />}
        {quote && <RefundBreakdown quote={quote} refundLabel="Refund to the buyer" />}
        {order.delivery?.status === "shipped" && <p className="text-[13px] text-muted">The parcel is out, so stock is not added back. Add it when the items return.</p>}
        {failure && <ErrorNote error={failure} />}
        <div className="flex gap-3">
          <Button type="button" variant="outline" block onClick={onClose}>Keep items</Button>
          <Button variant="danger" block busy={busy} disabled={!quote || quote.key !== key}>{quote?.full ? "Cancel whole order" : "Cancel selected"}</Button>
        </div>
      </form>
    </Modal>
  );
}
