/*
  Delivery, cancellation, refund and replacement rules as coloured cards, so a parent can read them at a glance
  instead of a wall of bullet points. Every word here comes from the store's real settings.
*/
import { ArrowsClockwise, ArrowUUpLeft, Clock, DownloadSimple, Package, Printer, Receipt, ShieldCheck, Tag, Truck, XCircle } from "@phosphor-icons/react";

import { DELIVERS_IN, SHIPS_IN } from "../../config/delivery.js";
import { rupees } from "../../lib/money.js";
import { feeRuleText, PRINTABLE_FINAL } from "../../lib/policy.js";

const TONES = {
  green: "bg-mint-soft", yellow: "bg-sun-soft", red: "bg-coral-soft", blue: "bg-sky-soft", plum: "bg-grape-soft", grey: "bg-surface-2",
};

export function PolicyGrid({ items, columns = "sm:grid-cols-2", label = "Good to know" }) {
  return (
    <ul aria-label={label} className={`grid gap-3 ${columns}`}>
      {items.filter(Boolean).map(({ Icon, tone, title, text }) => (
        <li key={title} className={`flex gap-3 rounded-2xl p-4 ${TONES[tone]}`}>
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-surface text-primary shadow-card"><Icon size={24} weight="duotone" aria-hidden="true" /></span>
          <div className="min-w-0">
            <p className="font-display text-base font-semibold leading-tight">{title}</p>
            <p className="mt-0.5 text-sm leading-snug text-muted">{text}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}

/* The same rules as one small card: a line each, so delivery, cancelling and returns are all in view at once. */
export function CompactPolicies({ items, label = "Delivery, cancellation and returns" }) {
  return (
    <section aria-label={label} className="rounded-3xl border border-line bg-surface p-4 shadow-card">
      <h2 className="font-display text-base font-semibold">{label}</h2>
      <ul className="mt-2 divide-y divide-line">
        {items.filter(Boolean).map(({ Icon, tone, title, text }) => (
          <li key={title} className="flex gap-3 py-2.5 first:pt-1 last:pb-0">
            <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl text-primary ${TONES[tone]}`}><Icon size={20} weight="duotone" aria-hidden="true" /></span>
            <p className="min-w-0 text-sm leading-snug"><strong className="font-display font-semibold">{title}.</strong> <span className="text-muted">{text}</span></p>
          </li>
        ))}
      </ul>
    </section>
  );
}

const days = (n) => `${n} day${n === 1 ? "" : "s"}`;
const returnFee = (p) =>
  p.returnFeeType === "flat" && p.returnFeeValue > 0 ? `Return fee ${rupees(p.returnFeeValue)} per item.`
    : p.returnFeeType === "percent" && p.returnFeeValue > 0 ? `Return fee ${p.returnFeeValue}% of the item's price.`
      : "No return fee.";

/* One card when nothing is offered after delivery, otherwise one each for return and replacement. */
const returnCards = (p) => {
  if (!(p?.returnDays > 0) && !(p?.replacementDays > 0)) {
    return [{ Icon: ArrowUUpLeft, tone: "grey", title: "No return, no replacement", text: "This item can't be returned or replaced after delivery." }];
  }
  return [
    p.returnDays > 0
      ? { Icon: ArrowUUpLeft, tone: "green", title: `${days(p.returnDays)} refund`, text: `After delivery. ${returnFee(p)}` }
      : { Icon: ArrowUUpLeft, tone: "grey", title: "No return", text: "No return after delivery." },
    p.replacementDays > 0
      ? { Icon: ArrowsClockwise, tone: "plum", title: `${days(p.replacementDays)} replacement`, text: p.replacementFeePaise > 0 ? `Replacement fee ${rupees(p.replacementFeePaise)} per item.` : "Free replacement once approved." }
      : { Icon: ArrowsClockwise, tone: "grey", title: "No replacement", text: "No replacement after delivery." },
  ];
};

/* The delivery, cancelling and return cards for one product or printed book. */
export const itemPolicies = ({ cancellable, feeRule, returnPolicy: p, deliveryText }) => [
  {
    Icon: Truck, tone: "blue", title: SHIPS_IN,
    text: `${DELIVERS_IN}. ${deliveryText || "Delivered within India. Add your address after paying."}`,
  },
  cancellable
    ? { Icon: XCircle, tone: "yellow", title: "Cancel before delivery", text: `${feeRuleText(feeRule)}.` }
    : { Icon: XCircle, tone: "red", title: "Not cancellable", text: "This item can't be cancelled after payment." },
  ...returnCards(p),
];

/* The cards for a printable book: how you get it, how long you keep it, and that the sale is final. */
export const printablePolicies = ({ accessDays, maxDownloads }) => [
  { Icon: DownloadSimple, tone: "blue", title: "Download at once", text: "Ready the moment you pay. Nothing is posted to you." },
  {
    Icon: Printer, tone: "plum", title: "Print at home",
    text: `${maxDownloads ? `Up to ${maxDownloads} downloads of each file` : "Download as often as you like"}, ${accessDays ? `for ${days(accessDays)}` : "with no end date"}. For your family's own use.`,
  },
  { Icon: XCircle, tone: "yellow", title: "No cancel, return or refund", text: PRINTABLE_FINAL },
];

/* The store's cart rules (from the cart quote). */
export const cartPolicies = (c, returnsEnabled = true) => {
  if (!c) return [];
  const when = !c.buyerCanCancel ? null
    : c.allowAfterPacking === false ? "until it is packed" : !c.allowAfterShipping ? "until it is sent" : "any time before delivery";
  const fees = [
    c.freeCancelHours > 0 && `No fee in the first ${c.freeCancelHours} hour${c.freeCancelHours === 1 ? "" : "s"}.`,
    c.allowAfterPacking !== false && c.allowAfterShipping && c.shippedFeePaise > 0 && `After the parcel is sent, ${rupees(c.shippedFeePaise)} extra.`,
    c.feeCapPaise > 0 && `Never more than ${rupees(c.feeCapPaise)} per order.`,
  ].filter(Boolean).join(" ");
  const adjust = [
    c.recoverDeliveryBelowFree && "the free-delivery amount",
    c.reclaimCouponBelowMinimum && "a coupon's minimum",
  ].filter(Boolean).join(" or ");
  return [
    c.buyerCanCancel
      ? { Icon: XCircle, tone: "yellow", title: c.allowPartial ? "Cancel some or all" : "Cancel the whole order", text: `You can cancel ${when}.${c.maxCancellations > 0 ? ` Up to ${c.maxCancellations} time${c.maxCancellations === 1 ? "" : "s"} per order.` : ""}` }
      : { Icon: XCircle, tone: "red", title: "No cancellation", text: "Orders can't be cancelled after payment." },
    c.buyerCanCancel && { Icon: Receipt, tone: "blue", title: "Cancellation fees", text: `Each item shows its own fee. You see the exact refund before you confirm. ${fees}` },
    c.buyerCanCancel && c.allowPartial && adjust && { Icon: Tag, tone: "plum", title: "Offers on part-cancels", text: `If what you keep drops below ${adjust}, the difference comes out of your refund.` },
    returnsEnabled
      ? { Icon: ShieldCheck, tone: "green", title: "Returns and replacements", text: "Each item shows whether it can be returned or replaced after delivery, and until when." }
      : { Icon: ShieldCheck, tone: "grey", title: "No return, no replacement", text: "Items can't be returned or replaced after delivery." },
    c.policyText && { Icon: Package, tone: "grey", title: "Store note", text: c.policyText },
  ].filter(Boolean);
};

export const trustPolicies = [
  { Icon: Truck, tone: "blue", title: "Delivered across India", text: "Add your address right after paying." },
  { Icon: ShieldCheck, tone: "green", title: "Secure payment", text: "Handled by a payment company." },
  { Icon: Clock, tone: "yellow", title: "No account needed", text: "Buy with your name, email and mobile." },
];
