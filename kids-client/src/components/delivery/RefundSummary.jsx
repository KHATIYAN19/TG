/* After a cancellation: what comes back, and where the money is. */
import { rupees } from "../../lib/money.js";
import { Amount } from "./OrderParts.jsx";
import { day } from "./orderStatus.js";

const REFUND_TEXT = {
  pending: ["Refund due", "Our team will start your refund. We'll email you when it does."],
  processing: ["Refund started", "Banks usually take 5 to 7 working days."],
  refunded: ["Refunded", "It was sent back the way you paid. Your bank may take a few days to show it."],
};

export default function RefundSummary({ order }) {
  const { cancellation, refund } = order;
  // A paid cart lists each cancellation separately; here it gets the one line that matters.
  if (order.isCart && order.status === "paid") {
    return refund?.amountPaise > 0 ? (
      <p className="rounded-2xl bg-sun-soft p-3 text-sm"><strong>Refund {rupees(refund.amountPaise)}.</strong> {REFUND_TEXT[refund.status]?.join(". ")}</p>
    ) : null;
  }
  if (!cancellation?.paid) return null;
  const [title, text] = REFUND_TEXT[refund?.status] || [];
  return (
    <dl className="space-y-1 rounded-2xl bg-sun-soft p-4">
      <Amount label="Cancellation fee">{cancellation.feePaise ? rupees(cancellation.feePaise) : "None"}</Amount>
      <Amount label="Refund amount" strong>{rupees(refund?.amountPaise || 0)}</Amount>
      {title ? (
        <div className="pt-2 text-sm">
          <p className="font-extrabold">{title}{refund.refundedAt ? ` on ${day(refund.refundedAt)}` : ""}</p>
          <p>{text}</p>
          {refund.reference && <p className="break-all">Refund reference <strong>{refund.reference}</strong></p>}
        </div>
      ) : <p className="text-sm">There is nothing to refund.</p>}
    </dl>
  );
}
