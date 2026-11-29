import { rupees } from "../../lib/money.js";

const Line = ({ label, children, strong }) => (
  <div className={`flex justify-between gap-3 ${strong ? "border-t border-edge pt-2 text-lg font-extrabold" : "text-sm"}`}>
    <dt>{label}</dt><dd className="font-bold">{children}</dd>
  </div>
);

/* The whole sum behind a cart refund, so nothing is a surprise. Shared by the buyer and admin dialogs. */
export default function RefundBreakdown({ quote, refundLabel = "You will get back" }) {
  return (
    <dl aria-label="Refund" aria-live="polite" className="space-y-1.5 rounded-2xl bg-sun-soft p-4">
      <Line label="Price of cancelled items">{rupees(quote.itemsPaise)}</Line>
      {quote.couponSharePaise > 0 && <Line label="Their share of the coupon (never paid)">− {rupees(quote.couponSharePaise)}</Line>}
      {quote.couponTakenBackPaise > 0 && <Line label="Coupon no longer applies to what you keep">− {rupees(quote.couponTakenBackPaise)}</Line>}
      {quote.deliveryRefundPaise > 0 && <Line label="Delivery charge returned">+ {rupees(quote.deliveryRefundPaise)}</Line>}
      {quote.deliveryChargedPaise > 0 && <Line label="Delivery charge now due (no longer free)">− {rupees(quote.deliveryChargedPaise)}</Line>}
      <Line label="Cancellation fee">{quote.feePaise ? `− ${rupees(quote.feePaise)}` : "None"}</Line>
      <Line label={refundLabel} strong>{rupees(quote.refundPaise)}</Line>
    </dl>
  );
}
