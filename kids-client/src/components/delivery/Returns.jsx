/* Refund and replacement requests on one delivered order: ask, follow, pay a replacement fee, or withdraw. */
import { useState } from "react";
import { ArrowsClockwise } from "@phosphor-icons/react";

import { checkoutApi } from "../../api/checkout.js";
import { ordersApi } from "../../api/orders.js";
import { preferredGateway } from "../../config/payment.js";
import { useSubmit } from "../../hooks/useSubmit.js";
import { rupees } from "../../lib/money.js";
import { reasonText } from "../../lib/policy.js";
import { openPayment } from "../../payment/openPayment.js";
import Alert from "../ui/Alert.jsx";
import Button from "../ui/Button.jsx";
import ReturnDialog from "./ReturnDialog.jsx";

const day = (d) => new Date(d).toLocaleDateString("en-IN", { dateStyle: "medium" });
const STATUS = {
  requested: ["Waiting for our reply", "bg-sun-soft"], approved: ["Approved", "bg-sky-soft"], received: ["We have your items", "bg-sky-soft"],
  replacement_shipped: ["Replacement on its way", "bg-sky-soft"], completed: ["Completed", "bg-mint-soft"], rejected: ["Not accepted", "bg-danger-soft"], withdrawn: ["Withdrawn", "bg-surface-2"],
};
const FEE = { paid: "paid", refund_due: "to be paid back to you", refunded: "paid back to you" };
const REFUND = { pending: "Our team will start your refund and email you.", processing: "Your refund is on its way. Banks usually take 5 to 7 working days.", refunded: "Your refund has been sent." };

function Request({ request, order, orderKey, onChange }) {
  const { busy, failure, run } = useSubmit();
  const [notice, setNotice] = useState("");
  const [label, tone] = STATUS[request.status];
  const call = (action, body) => (orderKey
    ? checkoutApi.returnAction(order.orderId, orderKey, request.id, action, body)
    : ordersApi.returnAction(order.orderId, request.id, action, body));

  const pay = () => run(async () => {
    setNotice("");
    const started = await call("pay", preferredGateway ? { gateway: preferredGateway } : {});
    if (!started.checkout) { onChange(started.order); return; }
    const outcome = await openPayment({
      checkout: started.checkout, description: "Replacement fee", prefill: started.contact,
      verify: (proof) => call("verify", proof ? { payload: proof } : {}),
    });
    if (outcome.status === "redirect") return;
    if (outcome.status === "failed") { setNotice(outcome.message); return; }
    const checked = await call("verify", {});
    onChange(checked.order);
    if (checked.state !== "paid") setNotice("We haven't received the payment yet. If money left your account, don't pay again: check again in a few minutes.");
  });

  return (
    <li className="space-y-1.5 rounded-2xl bg-surface p-3">
      <p className="flex flex-wrap items-center justify-between gap-2">
        <strong>{request.type === "refund" ? "Refund" : "Replacement"} · {day(request.at)}</strong>
        <span className={`rounded-full px-3 py-0.5 text-xs font-extrabold ${tone}`}>{label}</span>
      </p>
      <p className="break-words text-muted">{request.lines.map((l) => `${l.title} × ${l.quantity}`).join(", ")} · {reasonText(request.reason)}</p>
      {request.requestedType === "replacement" && <p className="font-bold">We changed your replacement to a refund.</p>}
      {request.message && <p className="break-words rounded-lg bg-sky-soft p-2">Our reply: {request.message}</p>}
      {request.fee && <p>Replacement fee {rupees(request.fee.amountPaise)}{FEE[request.fee.status] ? `: ${FEE[request.fee.status]}` : ""}</p>}
      {request.result && <p>Fee {request.result.feePaise ? rupees(request.result.feePaise) : "none"} · Refund <strong>{rupees(request.result.refundPaise)}</strong></p>}
      {request.shipment && (
        <p className="break-all">Sent with <strong>{request.shipment.courier}</strong>, tracking <strong>{request.shipment.trackingNumber}</strong>
          {/^https:\/\//.test(request.shipment.trackingUrl) && <> · <a className="link" href={request.shipment.trackingUrl} target="_blank" rel="noopener noreferrer">Track (new tab)</a></>}
        </p>
      )}
      {notice && <Alert>{notice}</Alert>}
      {failure && <Alert retryAfter={failure.retryAfter}>{failure.message}</Alert>}
      {request.canPay && (
        <div className="grid grid-cols-2 gap-2">
          <Button type="button" size="sm" variant="buy" busy={busy} onClick={pay}>Pay {rupees(request.fee.amountPaise)}</Button>
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => run(async () => onChange((await call("verify", {})).order))}>I've paid: check</Button>
        </div>
      )}
      {request.canWithdraw && <button type="button" className="link text-sm" disabled={busy} onClick={() => run(async () => onChange((await call("withdraw", {})).order))}>Withdraw this request</button>}
    </li>
  );
}

/* A request the buyer is still waiting on, or has to act on. */
export const hasOpenReturn = (order) => Boolean(order.returns?.some((r) => !["completed", "rejected", "withdrawn"].includes(r.status)));

export default function Returns({ order, orderKey, onChange }) {
  const [open, setOpen] = useState(false);
  const canAsk = order.items.some((i) => i.returnOptions);
  const requests = order.returns || [];
  const downloadsOnly = order.items.every((i) => i.printable);
  if (!canAsk && !requests.length) {
    return order.delivery?.status === "delivered" && !downloadsOnly ? <p className="text-xs text-muted">Nothing in this order can be returned or replaced online. If something is wrong, contact support.</p> : null;
  }
  const refund = requests.some((r) => r.result?.refundPaise) ? order.refund : null;

  return (
    <section aria-label="Returns and replacements" className="space-y-3 rounded-2xl bg-grape-soft p-3 text-sm sm:p-4">
      <h3 className="flex items-center gap-2 text-base font-semibold"><ArrowsClockwise size={20} weight="duotone" className="text-primary" aria-hidden="true" /> {downloadsOnly ? "Refunds" : "Returns and replacements"}</h3>
      {canAsk && <p>Something not right? You can still ask on the items that offer it.</p>}
      {requests.length > 0 && <ul className="space-y-2">{requests.map((r) => <Request key={r.id} request={r} order={order} orderKey={orderKey} onChange={onChange} />)}</ul>}
      {refund && refund.amountPaise > 0 && <p><strong>Refunded so far {rupees(refund.refundedPaise)} of {rupees(refund.amountPaise)}.</strong> {REFUND[refund.status]}</p>}
      {canAsk && <Button type="button" size="sm" variant="primary" block className="!min-h-11 sm:!w-auto" onClick={() => setOpen(true)}>{downloadsOnly ? "Ask for a refund" : "Return or replace items"}</Button>}
      {open && <ReturnDialog order={order} orderKey={orderKey} onClose={() => setOpen(false)} onDone={(next) => { setOpen(false); onChange(next); }} />}
    </section>
  );
}
