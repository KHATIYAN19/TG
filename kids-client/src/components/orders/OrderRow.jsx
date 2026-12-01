/*
  ONE ORDER IN "MY ORDERS". Every order looks the same, so the eye only has to read what differs:
  the picture and name, what kind it is, ONE status with a colour, and at most ONE button.
  Everything else (files, address, tracking, returns, cancelling) is on the order's own page.
*/
import { Link } from "react-router-dom";
import { CaretRight, DownloadSimple, Package } from "@phosphor-icons/react";

import { rupees } from "../../lib/money.js";

/* Five colours, each with one meaning. */
const TONES = {
  todo: ["bg-coral-soft", "bg-sale"], //       waiting for the buyer
  active: ["bg-sky-soft", "bg-primary"], //    on its way
  ready: ["bg-grape-soft", "bg-primary"], //   downloads to have
  done: ["bg-mint-soft", "bg-cta"], //         arrived
  off: ["bg-surface-2", "bg-muted"], //        over
};

const STAGES = {
  unpaid: ["Payment pending", "todo"],
  awaiting_address: ["Address needed", "todo"],
  placed: ["Order placed", "active"],
  packed: ["Packed", "active"],
  shipped: ["On the way", "active"],
  delivered: ["Delivered", "done"],
  ready: ["Ready to download", "ready"],
  cancelled: ["Cancelled", "off"],
  refunded: ["Refunded", "off"],
  expired: ["Access ended", "off"],
  closed: ["Closed", "off"],
};

export const needsBuyer = (o) => o.stage === "unpaid" || o.stage === "awaiting_address";
export const isOver = (o) => ["cancelled", "refunded", "expired", "closed"].includes(o.stage);

const shortDay = (d) => new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

/* The one thing most worth doing: [label, where on the order's page, loud?] */
const actionFor = (o) => {
  if (o.stage === "unpaid") return ["Pay now", "", true];
  if (o.stage === "awaiting_address") return ["Add address", "#delivery-address", true];
  if (o.stage === "shipped") return ["Track", ""];
  if (o.files > 0) return ["Download", ""];
  return null;
};

const kindText = (o) => (o.printed && o.printable ? "Printed + download" : o.printed ? (o.isBundle ? "Printed set" : "Printed") : o.isBundle ? "Download set" : "Download");

export default function OrderRow({ order: o }) {
  const [label, tone] = STAGES[o.stage] || STAGES.placed;
  const [soft, dot] = TONES[tone];
  const action = actionFor(o);
  const path = `/library/${encodeURIComponent(o.orderId)}`;
  const Kind = o.printed ? Package : DownloadSimple;
  return (
    <li className="relative rounded-2xl border border-line bg-surface p-3 shadow-card transition hover:border-primary/40 has-[a:focus-visible]:border-primary">
      <div className="flex items-center gap-3">
        <span className="relative shrink-0">
          <span className={`grid h-16 w-16 place-items-center overflow-hidden rounded-xl bg-surface-2 ${isOver(o) ? "opacity-60 grayscale" : ""}`}>
            {o.cover ? <img src={o.cover} alt="" loading="lazy" className="h-full w-full object-contain p-0.5" /> : <Kind size={28} weight="duotone" className="text-primary" aria-hidden="true" />}
          </span>
          {o.lines > 1 && <span className="absolute -bottom-1.5 -right-1.5 rounded-full border-2 border-surface bg-primary px-1.5 text-[0.68rem] font-extrabold leading-4 text-on-primary" aria-hidden="true">+{o.lines - 1}</span>}
        </span>
        <div className="min-w-0 flex-1">
          {/* The link stretches over the whole card; the button below sits above it. */}
          <h3 className="truncate text-base font-semibold leading-snug"><Link to={path} className="after:absolute after:inset-0 after:rounded-2xl">{o.title}</Link></h3>
          <p className="truncate text-sm text-muted">{shortDay(o.at)} · {o.units} item{o.units === 1 ? "" : "s"}</p>
          <p className="mt-0.5 flex items-center gap-2">
            <span className="font-display text-base font-bold">{o.amountPaise ? rupees(o.amountPaise) : "Free"}</span>
            <span className="flex min-w-0 items-center gap-1 text-xs font-bold text-muted"><Kind size={14} weight="bold" className="shrink-0" aria-hidden="true" /><span className="truncate">{kindText(o)}</span></span>
          </p>
        </div>
        <CaretRight size={18} weight="bold" className="shrink-0 text-muted" aria-hidden="true" />
      </div>

      <div className="mt-2.5 flex min-h-11 items-center justify-between gap-2 border-t border-line pt-2.5">
        <p className={`flex min-w-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-[0.8rem] font-extrabold ${soft}`}>
          <span className={`h-2 w-2 shrink-0 rounded-full ${dot}`} aria-hidden="true" />
          <span className="truncate">{label}{o.stage === "delivered" && o.deliveredAt ? ` · ${new Date(o.deliveredAt).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}` : ""}</span>
        </p>
        {action && (
          <Link to={`${path}${action[1]}`} aria-label={`${action[0]}: ${o.title}`}
            className={`relative z-10 flex h-10 shrink-0 items-center rounded-full px-4 font-display text-sm font-semibold ${action[2] ? "bg-cta text-on-cta hover:bg-cta-hover" : "border-2 border-primary/25 text-primary hover:border-primary"}`}>
            {action[0]}
          </Link>
        )}
      </div>
    </li>
  );
}

export const OrderRowSkeleton = () => (
  <li aria-hidden="true" className="animate-pulse rounded-2xl border border-line bg-surface p-3">
    <div className="flex items-center gap-3">
      <span className="h-16 w-16 rounded-xl bg-surface-2" />
      <span className="flex-1 space-y-2"><span className="block h-4 w-3/5 rounded bg-surface-2" /><span className="block h-3 w-2/5 rounded bg-surface-2" /><span className="block h-3 w-1/3 rounded bg-surface-2" /></span>
    </div>
    <div className="mt-2.5 border-t border-line pt-2.5"><span className="block h-9 w-32 rounded-full bg-surface-2" /></div>
  </li>
);
