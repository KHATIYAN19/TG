/* The words and colours for an order's payment, delivery and refund states. */
import { humanize } from "../../lib/text.js";
import { rupees } from "../../lib/money.js";
import { Badge } from "../ui/index.jsx";

export const DELIVERY = {
  awaiting_address: ["Awaiting address", "amber"], placed: ["To pack", "purple"], packed: ["Packed", "blue"],
  shipped: ["Shipped", "blue"], delivered: ["Delivered", "green"], cancelled: ["Cancelled", "red"],
};
export const REFUND = {
  requested: ["Refund due", "red"], initiating: ["Refund starting", "blue"], unconfirmed: ["Refund unconfirmed", "red"],
  processing: ["Refund processing", "blue"], refunded: ["Refunded", "green"], failed: ["Refund failed", "red"], not_required: ["No refund", "gray"],
};
const PAY = { paid: ["Paid", "green"], created: ["Unpaid", "amber"], failed: ["Failed", "red"] };

const Known = ({ map, value }) => <Badge tone={map[value]?.[1]}>{map[value]?.[0] || humanize(value)}</Badge>;
export const PaymentBadge = ({ order }) => (order.status === "paid" && order.payment.gateway === "free" ? <Badge tone="blue">Free</Badge> : <Known map={PAY} value={order.status} />);
export const RefundBadge = ({ refund }) => (refund ? <Known map={REFUND} value={refund.status} /> : null);
export const ModeBadge = ({ mode }) => (mode === "test" ? <Badge tone="purple">Test</Badge> : null);

export function Fulfilment({ order }) {
  if (order.delivery) return <Known map={DELIVERY} value={order.delivery.status} />;
  if (order.cancellation) return <Badge tone="red">Cancelled</Badge>;
  if (order.kind === "physical") return <span className="text-muted">—</span>;
  if (order.status !== "paid") return <span className="text-muted">—</span>;
  return order.access.revokedAt ? <Badge tone="red">Access removed</Badge> : <Badge tone="green">Download ready</Badge>;
}

export const KindBadge = ({ kind }) => <Badge plain tone={kind === "physical" ? "amber" : "blue"}>{kind === "physical" ? "Delivery" : "Download"}</Badge>;

export const itemSummary = (order) =>
  order.isCart ? order.title : order.kind === "physical" ? `${order.items[0].title} × ${order.quantity}` : order.title;

export const amount = (paise) => (paise ? rupees(paise) : "Free");
