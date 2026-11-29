/* Shared pieces of the admin booking screens. */
import { adminSend } from "../api/client.js";
import { formatMoney } from "../lib/format.js";
import { Badge } from "./ui/kit.jsx";

export const STATUS_LABELS = { pending_payment: "Awaiting payment", confirmed: "Confirmed", cancelled: "Cancelled", expired: "Not paid" };
export const REFUND_LABELS = { none: "No refund", due: "Refund due", processing: "Refund processing", refunded: "Refunded", failed: "Refund failed" };
const STATUS_TONE = { confirmed: "success", pending_payment: "warn", cancelled: "danger", expired: "neutral" };
const REFUND_TONE = { due: "warn", processing: "primary", refunded: "success", failed: "danger", none: "neutral" };

export const BookingBadge = ({ value }) => <Badge tone={STATUS_TONE[value]} label={STATUS_LABELS[value]} />;
export const RefundBadge = ({ value }) => <Badge tone={REFUND_TONE[value]} label={REFUND_LABELS[value]} />;

const reason = (name = "reason", label = "Reason", hint) => ({ name, label, type: "textarea", required: true, minLength: 3, maxLength: 500, hint });
const amount = (maxPaise, initialPaise = maxPaise) => ({
  name: "amountInr", label: `Amount in ₹ (up to ${formatMoney(maxPaise)})`, required: true, initial: String(initialPaise / 100), placeholder: "0.00",
});
const money = (v) => Number(String(v).trim());

export const cancelBookingAction = (b, options, autoRefund, canRefund) => ({
  title: "Cancel this booking",
  description: <>Booking <b>{b.reference}</b> of <b>{b.name}</b>. Paid: <b>{formatMoney(b.paidPaise)}</b>. The student is emailed.
    {b.paidPaise > 0 && <><br />{autoRefund ? "Automatic refunds are ON: the refund is sent to the gateway immediately." : "Automatic refunds are OFF: the amount is marked as due until you start the refund."}</>}</>,
  confirmLabel: "Cancel booking",
  danger: true,
  fields: [
    {
      name: "refund", label: "How much to refund", type: "select", required: true, initial: b.paidPaise ? "full" : "none",
      options: b.paidPaise && canRefund ? [
        ["full", `Full: ${formatMoney(options.fullPaise)}`],
        ...(options.policyAvailable ? [["policy", `As per cancellation rules: ${formatMoney(options.policyPaise)}`]] : []),
        ["custom", "Another amount"],
        ["none", "No refund"],
      ] : [["none", b.paidPaise ? "No refund" : "Nothing was paid"]],
    },
    { name: "amountInr", label: "Amount in ₹", required: true, showIf: (v) => v.refund === "custom" },
    reason("reason", "Reason", "The student sees this."),
  ],
  submit: ({ amountInr, ...v }) => adminSend("POST", `/bookings/${b.id}/cancel`, v.refund === "custom" ? { ...v, amountInr: money(amountInr) } : v),
  done: () => "Booking cancelled.",
});

export const refundAction = (b, { maxPaise, suggestedPaise, gatewayOrderId, title = "Initiate refund" }) => ({
  title,
  description: <>Money goes back through <b>{b.payment.gateway}</b> to the method the student paid with. <b>This sends real money{b.payment.mode === "test" ? " (test mode)" : ""}.</b></>,
  confirmLabel: "Send refund",
  fields: [amount(maxPaise, suggestedPaise), reason()],
  submit: (v) => adminSend("POST", `/bookings/${b.id}/refunds`, { amountInr: money(v.amountInr), reason: v.reason, ...(gatewayOrderId ? { gatewayOrderId } : {}) }),
  done: (r) => (r.refund.status === "failed" ? `The gateway refused: ${r.refund.error}` : r.refund.status === "unknown" ? "No answer from the gateway. Check its status before doing anything else." : "Refund started."),
});

export const manualRefundAction = (b, maxPaise) => ({
  title: "Record a refund made outside",
  description: "Use this only if you already sent the money yourself, for example from the gateway's dashboard. Nothing is sent from here.",
  confirmLabel: "Record refund",
  fields: [amount(maxPaise), reason("note", "How and when it was sent")],
  submit: (v) => adminSend("POST", `/bookings/${b.id}/refunds/manual`, { amountInr: money(v.amountInr), note: v.note }),
  done: () => "Refund recorded.",
});

export const markRefundAction = (b, refund) => ({
  title: "Set the result yourself",
  description: <>Only after you checked refund <b>{refund.refundId}</b> in the gateway's dashboard. Marking it failed lets the money be refunded again.</>,
  confirmLabel: "Save",
  fields: [
    { name: "status", label: "What happened", type: "select", required: true, options: [["processed", "The money was refunded"], ["failed", "The refund did not happen"]] },
    reason("note", "What you saw"),
  ],
  submit: (v) => adminSend("POST", `/bookings/${b.id}/refunds/${refund.refundId}/mark`, v),
  done: () => "Saved.",
});

export const simpleBookingAction = (b, { title, description, path, done }) => ({
  title, description, confirmLabel: title,
  submit: () => adminSend("POST", `/bookings/${b.id}/${path}`),
  done,
});
