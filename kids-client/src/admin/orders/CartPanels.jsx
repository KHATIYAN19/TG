/* Extra parts of a cart order's page: every cancellation with its sum, and finished refunds. */
import { ListBullets } from "@phosphor-icons/react";

import { rupees } from "../../lib/money.js";
import { Badge, dateTime, Panel } from "../ui/index.jsx";

export function Cancellations({ order }) {
  if (!order.cancellations?.length) return null;
  return (
    <Panel icon={ListBullets} title="Cancellations" text={`Paid ${rupees(order.amountPaise)} · refunded so far ${rupees(order.refundedPaise)}`}>
      <ol className="space-y-3">
        {order.cancellations.map((c) => (
          <li key={c.id} className="rounded-xl border border-line p-3">
            <p className="flex flex-wrap items-center gap-2 font-semibold">{dateTime(c.at)} <Badge tone={c.by === "buyer" ? "blue" : "purple"}>{c.by === "buyer" ? "By buyer" : "By store"}</Badge></p>
            <p className="break-words text-[13px]">{c.lines.map((l) => `${l.title} × ${l.quantity}`).join(", ")}</p>
            {c.reason && <p className="break-words text-[13px] text-muted">“{c.reason}”</p>}
            <p className="num mt-1 text-[13px] text-muted">
              {[
                c.itemsPaise !== undefined && `Items ${rupees(c.itemsPaise)}`,
                c.couponSharePaise > 0 && `coupon share −${rupees(c.couponSharePaise)}`,
                c.couponTakenBackPaise > 0 && `coupon taken back −${rupees(c.couponTakenBackPaise)}`,
                c.deliveryRefundPaise > 0 && `delivery returned +${rupees(c.deliveryRefundPaise)}`,
                c.deliveryChargedPaise > 0 && `delivery due −${rupees(c.deliveryChargedPaise)}`,
                `fee −${rupees(c.feePaise)}`,
              ].filter(Boolean).join(" · ")}
            </p>
            <p className="num font-bold">Refund {rupees(c.refundPaise)}</p>
          </li>
        ))}
      </ol>
      {order.pastRefunds.length > 0 && (
        <div className="mt-4 border-t border-line pt-3">
          <p className="font-semibold">Earlier refunds sent</p>
          <ul className="num mt-1 space-y-1 text-[13px] text-muted">
            {order.pastRefunds.map((r, i) => <li key={r.gatewayRefundId || i} className="break-all">{rupees(r.amountPaise)}{r.refundedAt ? ` on ${dateTime(r.refundedAt)}` : ""}{r.gatewayRefundId ? ` · ${r.gatewayRefundId}` : ""}</li>)}
          </ul>
        </div>
      )}
    </Panel>
  );
}
