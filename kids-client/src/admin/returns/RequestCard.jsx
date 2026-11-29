/* One refund or replacement request, with the actions staff can take now. Used on the order page and the Returns list. */
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

import RefundBreakdown from "../../components/shop/RefundBreakdown.jsx";
import { useSubmit } from "../../hooks/useSubmit.js";
import { rupees } from "../../lib/money.js";
import { reasonText } from "../../lib/policy.js";
import { ErrorNote } from "../components/dialogs.jsx";
import { Switch, TextArea, TextField } from "../components/fields.jsx";
import { adminApi } from "../lib/api.js";
import Button from "../ui/Button.jsx";
import Modal from "../ui/Modal.jsx";
import { Badge, dateTime, Spinner } from "../ui/index.jsx";

const STATUS = {
  requested: ["Needs your answer", "amber"], approved: ["Approved", "blue"], received: ["Items received", "blue"],
  replacement_shipped: ["Replacement sent", "blue"], completed: ["Completed", "green"], rejected: ["Rejected", "red"], withdrawn: ["Withdrawn", "gray"],
};
const FEE = { due: "not paid yet", paid: "paid", refund_due: "to pay back", refunded: "paid back" };

const ACTIONS = {
  approve: { button: "Approve", title: "Approve this request?", primary: true },
  "complete-refund": { button: "Record refund", title: "Record the refund", primary: true },
  ship: { button: "Send replacement", title: "Send the replacement", primary: true },
  "complete-replacement": { button: "Mark replacement delivered", title: "Replacement delivered?", primary: true },
  "refund-fee": { button: "Pay back replacement fee", title: "Pay the fee back?", primary: true },
  receive: { button: "Items received", title: "Items received" },
  "switch-to-refund": { button: "Change to refund", title: "Change to a refund?" },
  reject: { button: "Reject", title: "Reject this request?", danger: true },
};

function ActionDialog({ orderId, request, action, onDone, onClose }) {
  const [message, setMessage] = useState("");
  const [chargeFee, setChargeFee] = useState(!request.fault);
  const [restock, setRestock] = useState(false);
  const [courier, setCourier] = useState("");
  const [trackingNumber, setTrackingNumber] = useState("");
  const [trackingUrl, setTrackingUrl] = useState("");
  const [quote, setQuote] = useState(null);
  const [quoteError, setQuoteError] = useState(null);
  const { busy, errors, failure, run } = useSubmit();
  const refunding = action === "complete-refund";

  const loadQuote = () => adminApi.refundPreview(orderId, request.id).then((r) => setQuote(r.quote), setQuoteError);
  useEffect(() => { if (refunding) loadQuote(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = (event) => {
    event.preventDefault();
    const body = {
      approve: { message: message.trim(), chargeFee },
      reject: { message: message.trim() },
      "switch-to-refund": { message: message.trim() },
      receive: { restock },
      "complete-refund": { restock, expectedRefundPaise: quote?.refundPaise },
      ship: { courier: courier.trim(), trackingNumber: trackingNumber.trim(), trackingUrl: trackingUrl.trim() },
    }[action] || {};
    run(async () => {
      try {
        const r = await adminApi.returnAction(orderId, request.id, action, body);
        onDone(r);
        onClose();
      } catch (error) {
        if (error.code === "REFUND_CHANGED") await loadQuote();
        throw error;
      }
    }, action === "reject" && message.trim().length < 3 ? { message: "Tell the buyer why" } : {});
  };

  return (
    <Modal title={ACTIONS[action].title} onClose={onClose}>
      <form onSubmit={submit} noValidate className="space-y-4">
        {action === "approve" && (
          <>
            {(request.fault || request.type) && (
              <Switch label={request.type === "refund" ? "Charge the item's return fee" : "Charge the item's replacement fee"}
                hint={request.fault ? `The buyer says it's our mistake (${reasonText(request.reason).toLowerCase()}). With this off: no fee, and the coupon is left alone.` : "With this off: no fee, and the coupon is left alone."}
                checked={chargeFee} onChange={setChargeFee} />
            )}
            <TextArea label="Message to the buyer (e.g. how the items will be picked up)" rows={3} max={500} value={message} onChange={setMessage} />
          </>
        )}
        {(action === "reject" || action === "switch-to-refund") && <TextArea label={action === "reject" ? "Why? The buyer sees this" : "Message to the buyer (optional)"} rows={3} max={500} value={message} onChange={setMessage} error={errors.message} />}
        {action === "switch-to-refund" && <p className="text-[13px] text-muted">No return fee is charged. A replacement fee already paid becomes due back to the buyer.</p>}
        {(action === "receive" || (refunding && !request.restocked)) && <Switch label="Put these back into stock" hint="Only if they are fit to sell again." checked={restock} onChange={setRestock} />}
        {refunding && (quoteError ? <ErrorNote error={quoteError} /> : quote ? <RefundBreakdown quote={quote} refundLabel="Refund to the buyer" /> : <Spinner label="Working out the refund" />)}
        {refunding && <p className="text-[13px] text-muted">{request.status === "approved" ? "You haven't marked the items as received. Record the refund only if you don't need them back, or already have them. " : ""}This records what is owed. Money moves when you press “Initiate refund” on the order.</p>}
        {action === "ship" && (
          <>
            <TextField label="Courier" maxLength={60} value={courier} onChange={setCourier} error={errors.courier} />
            <TextField label="Tracking number" maxLength={60} value={trackingNumber} onChange={setTrackingNumber} error={errors.trackingNumber} />
            <TextField label="Tracking link" optional type="url" placeholder="https://…" value={trackingUrl} onChange={setTrackingUrl} error={errors.trackingUrl} />
            <p className="text-[13px] text-muted">The new items are taken from stock.</p>
          </>
        )}
        {action === "refund-fee" && <p className="text-muted">{rupees(request.fee.amountPaise)} goes back through the payment gateway now. This cannot be undone.</p>}
        {action === "complete-replacement" && <p className="text-muted">The request is closed as completed.</p>}
        {failure && <ErrorNote error={failure} />}
        <div className="flex gap-3">
          <Button type="button" variant="outline" block onClick={onClose}>Back</Button>
          <Button variant={ACTIONS[action].danger ? "danger" : "primary"} block busy={busy} disabled={refunding && !quote}>{ACTIONS[action].button}</Button>
        </div>
      </form>
    </Modal>
  );
}

export default function RequestCard({ orderId, request, customer, onDone }) {
  const [action, setAction] = useState(null);
  const [label, tone] = STATUS[request.status];
  return (
    <div className="space-y-2 rounded-xl border border-line p-4">
      <p className="flex flex-wrap items-center gap-2">
        <strong>{request.id} · {request.type === "refund" ? "Refund" : "Replacement"}</strong>
        <Badge tone={tone}>{label}</Badge>
        {request.fault && <Badge tone="purple">Says our mistake</Badge>}
        <span className="text-[13px] text-muted">{dateTime(request.at)}</span>
      </p>
      {customer && <p className="text-[13px]"><Link className="link" to={`/admin/orders/${orderId}`}>{orderId}</Link> · {customer.name} · <span className="break-all">{customer.email}</span></p>}
      <p className="break-words font-semibold">{request.lines.map((l) => `${l.title} × ${l.quantity}`).join(", ")}</p>
      <p className="break-words text-[13px] text-muted">{reasonText(request.reason)}{request.comment ? ` — “${request.comment}”` : ""}</p>
      {request.requestedType === "replacement" && <p className="text-[13px] text-muted">Asked for a replacement; changed to a refund.</p>}
      {request.messageToBuyer && <p className="break-words text-[13px]">Your message: {request.messageToBuyer}</p>}
      {request.fee && <p className="text-[13px]">Replacement fee {rupees(request.fee.amountPaise)}: <strong>{FEE[request.fee.status]}</strong></p>}
      {request.result && <p className="num text-[13px]">Fee {rupees(request.result.feePaise)} · <strong>Refund {rupees(request.result.refundPaise)}</strong></p>}
      {request.shipment?.courier && <p className="break-all text-[13px]">Sent with {request.shipment.courier}, {request.shipment.trackingNumber}</p>}
      {request.restocked && <p className="text-[13px] text-muted">Returned items were put back into stock.</p>}
      {request.actions.length > 0 && (
        <div className="flex flex-wrap gap-2 pt-1">
          {Object.keys(ACTIONS).filter((a) => request.actions.includes(a)).map((a) => (
            <Button key={a} type="button" size="sm" variant={ACTIONS[a].primary ? "primary" : ACTIONS[a].danger ? "dangerOutline" : "outline"} onClick={() => setAction(a)}>{ACTIONS[a].button}</Button>
          ))}
        </div>
      )}
      {action && <ActionDialog orderId={orderId} request={request} action={action} onDone={onDone} onClose={() => setAction(null)} />}
    </div>
  );
}
