import { useId, useState } from "react";

import { checkoutApi } from "../../api/checkout.js";
import { ordersApi } from "../../api/orders.js";
import { useSubmit } from "../../hooks/useSubmit.js";
import { rupees } from "../../lib/money.js";
import Alert from "../ui/Alert.jsx";
import Button from "../ui/Button.jsx";
import Modal from "../ui/Modal.jsx";

const Line = ({ label, children, strong }) => (
  <div className={`flex justify-between gap-3 ${strong ? "border-t border-edge pt-2 text-lg font-extrabold" : "text-sm"}`}>
    <dt>{label}</dt><dd className="font-bold">{children}</dd>
  </div>
);

/* Nothing is cancelled until the buyer has seen what comes back and confirmed it. */
function CancelDialog({ order, orderKey, first, onDone, onClose }) {
  const [quote, setQuote] = useState(first);
  const [reason, setReason] = useState("");
  const [changed, setChanged] = useState("");
  const { busy, failure, run } = useSubmit();
  const id = useId();

  const confirm = (event) => {
    event.preventDefault();
    run(async () => {
      setChanged("");
      const body = { expectedRefundPaise: quote.refundPaise, reason: reason.trim() };
      try {
        const result = await (orderKey ? checkoutApi.cancel(order.orderId, orderKey, body) : ordersApi.cancel(order.orderId, body));
        onDone(result.order);
      } catch (error) {
        if (error.code !== "REFUND_CHANGED") throw error;
        // Show the new figures and ask again.
        setQuote({ paid: true, paidPaise: error.paidPaise, feePaise: error.feePaise, refundPaise: error.refundPaise });
        setChanged(error.message);
      }
    });
  };

  return (
    <Modal sheet title="Cancel this order?" onClose={busy ? () => {} : onClose}>
      <form onSubmit={confirm} className="space-y-4">
        {changed && <Alert>{changed}</Alert>}
        {quote.paid ? (
          <>
            <dl aria-label="Your refund" className="space-y-2 rounded-2xl border-2 border-sun bg-sun-soft p-4">
              <Line label="You paid">{rupees(quote.paidPaise)}</Line>
              <Line label="Cancellation fee">{quote.feePaise ? `− ${rupees(quote.feePaise)}` : "None"}</Line>
              <Line label="You will get back" strong>{rupees(quote.refundPaise)}</Line>
            </dl>
            <p className="text-sm text-muted">
              {quote.refundPaise > 0
                ? "After you cancel, our team starts the refund. It goes back the way you paid; banks usually take 5 to 7 working days after it starts."
                : "The cancellation fee covers the full amount, so nothing will be refunded."}
            </p>
            {order.delivery?.status === "shipped" && <p className="text-sm font-bold">Your parcel is already on its way. Please don't accept it if it arrives.</p>}
          </>
        ) : (
          <p className="text-muted">You haven't paid for this order, so there is nothing to charge or refund.</p>
        )}
        <div>
          <label htmlFor={id} className="mb-1.5 block text-sm font-bold">Why are you cancelling? <span className="font-semibold text-muted">(optional)</span></label>
          <textarea id={id} rows={2} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} className="field h-auto py-3" />
        </div>
        {failure && <Alert retryAfter={failure.retryAfter}>{failure.message}</Alert>}
        <p className="text-sm font-bold">A cancelled order can't be restored.</p>
        <div className="space-y-2">
          <Button type="button" block disabled={busy} onClick={onClose}>Keep my order</Button>
          <Button variant="outline" block busy={busy}>Yes, cancel order</Button>
        </div>
      </form>
    </Modal>
  );
}

export default function CancelOrder({ order, orderKey, onDone }) {
  const [quote, setQuote] = useState(null);
  const { busy, failure, run } = useSubmit();
  const open = () =>
    run(async () => setQuote(await (orderKey ? checkoutApi.cancelQuote(order.orderId, orderKey) : ordersApi.cancelQuote(order.orderId))));

  return (
    <div className="space-y-2">
      {failure && <Alert retryAfter={failure.retryAfter}>{failure.message}</Alert>}
      <Button type="button" variant="outline" size="sm" block busy={busy} onClick={open}>Cancel order</Button>
      {quote && (
        <CancelDialog order={order} orderKey={orderKey} first={quote} onClose={() => setQuote(null)} onDone={(next) => { setQuote(null); onDone(next); }} />
      )}
    </div>
  );
}
