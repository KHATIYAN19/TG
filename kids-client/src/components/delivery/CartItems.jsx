/* The lines of a cart order, and the record of what was cancelled from it. */
import { Link } from "react-router-dom";
import { ArrowUUpLeft, Package } from "@phosphor-icons/react";

import { checkoutApi, reviewsApi } from "../../api/checkout.js";
import { rupees } from "../../lib/money.js";
import { returnPolicyLine } from "../../lib/policy.js";
import ItemReview from "../reviews/ItemReview.jsx";
import { day } from "./orderStatus.js";

const pathOf = (item) => (item.slug ? `/${{ product: "shop", bundle: "bundles" }[item.kind] || "books"}/${item.slug}` : null);
const Chip = ({ tone, children }) => <span className={`rounded-full px-2.5 py-0.5 text-xs font-extrabold ${tone}`}>{children}</span>;

/* saveReview(slug, fields) replaces the usual way of saving, where the caller has its own. */
export function CartLines({ order, orderKey, saveReview, reviews = true }) {
  const review = async (item, fields) => {
    if (saveReview) return saveReview(item.bookSlug, { kind: item.kind, ...fields });
    const body = { slug: item.bookSlug, kind: item.kind, ...fields };
    return orderKey ? (await checkoutApi.review(order.orderId, orderKey, body)).review : (await reviewsApi.save(body)).review;
  };
  const delivered = order.delivery?.status === "delivered";
  return (
    <ul aria-label="Items" className="divide-y divide-line">
      {order.items.map((item) => {
        const gone = item.activeQuantity === 0;
        return (
          <li key={item.lineId || item.bookSlug} className="space-y-3 py-4 first:pt-0 last:pb-0">
            <div className="flex gap-3">
              <span className={`grid h-16 w-16 shrink-0 sm:h-20 sm:w-20 grid-cols-1 grid-rows-1 place-items-center overflow-hidden rounded-2xl bg-sky-soft ${gone ? "opacity-40 grayscale" : ""}`}>
                {item.cover?.url
                  ? <img src={item.cover.variants?.[0]?.url || item.cover.url} alt="" loading="lazy" className="h-full w-full object-contain p-1" />
                  : <Package size={26} weight="duotone" className="text-primary" aria-hidden="true" />}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-3">
                  <p className={`min-w-0 break-words font-extrabold leading-snug ${gone ? "text-muted line-through" : ""}`}>{pathOf(item) ? <Link to={pathOf(item)} className="hover:text-primary">{item.title}</Link> : item.title}</p>
                  <p className="shrink-0 font-display text-lg font-bold">{rupees(item.unitPricePaise * item.quantity)}</p>
                </div>
                <p className="text-sm text-muted">{rupees(item.unitPricePaise)} × {item.quantity}</p>
                {item.includes && <p className="text-sm text-muted">Includes {item.includes.join(", ")}</p>}
                <p className="mt-1.5 flex flex-wrap gap-1.5">
                  {item.printable && <Chip tone="bg-grape-soft">Printable book</Chip>}
                  {item.cancelledQuantity > 0 && <Chip tone="bg-danger-soft text-danger">{gone ? "Cancelled" : `${item.cancelledQuantity} cancelled`}</Chip>}
                  {item.returnedQuantity > 0 && <Chip tone="bg-grape-soft">{item.returnedQuantity} returned</Chip>}
                  {!gone && !delivered && !item.printable && item.nonCancellable && <Chip tone="bg-coral-soft">Not cancellable</Chip>}
                  {!gone && <Chip tone={item.returnPolicy ? "bg-mint-soft" : "bg-surface-2"}>{item.printable ? "No cancel, return or refund" : returnPolicyLine(item.returnPolicy)}</Chip>}
                </p>
              </div>
            </div>
            {reviews && (item.canReview || item.review) && <ItemReview kind={item.kind} name={item.title} review={item.review} onSave={(fields) => review(item, fields)} />}
          </li>
        );
      })}
    </ul>
  );
}

const REFUND = { pending: "Our team will start the refund and email you.", processing: "A refund is on its way. Banks usually take 5 to 7 working days.", refunded: "Your refund has been sent." };

export function CartCancellations({ order }) {
  if (!order.cancellations?.length) return null;
  const { refund } = order;
  return (
    <section aria-label="Cancellations and refunds" className="space-y-3 rounded-2xl bg-sun-soft p-3 sm:p-4">
      <h3 className="flex items-center gap-2 text-base font-semibold"><ArrowUUpLeft size={20} weight="duotone" className="text-primary" aria-hidden="true" /> Cancellations and refunds</h3>
      {refund && refund.amountPaise > 0 && (
        <div className="rounded-2xl bg-surface p-4">
          <p className="font-display text-xl font-bold">{rupees(refund.refundedPaise)} <span className="font-body text-sm font-bold text-muted">refunded of {rupees(refund.amountPaise)}</span></p>
          <div aria-hidden="true" className="mt-2 h-2 overflow-hidden rounded-full bg-surface-2"><div className="h-full rounded-full bg-cta" style={{ width: `${Math.round((refund.refundedPaise / refund.amountPaise) * 100)}%` }} /></div>
          <p className="mt-2 text-sm">{REFUND[refund.status]}</p>
          {refund.references?.length > 0 && <p className="break-all text-sm text-muted">Refund reference {refund.references.join(", ")}</p>}
        </div>
      )}
      <ol className="space-y-2">
        {order.cancellations.map((c) => (
          <li key={c.id} className="rounded-2xl bg-surface p-3 text-sm">
            <p className="font-extrabold">{day(c.at)} · {c.by === "store" ? "Cancelled by the store" : "Cancelled by you"}</p>
            <p className="break-words text-muted">{c.lines.map((l) => `${l.title} × ${l.quantity}`).join(", ")}</p>
            <p className="mt-1 flex flex-wrap gap-x-4"><span>Fee <strong>{c.feePaise ? rupees(c.feePaise) : "none"}</strong></span><span>Refund <strong>{rupees(c.refundPaise)}</strong></span></p>
          </li>
        ))}
      </ol>
    </section>
  );
}
