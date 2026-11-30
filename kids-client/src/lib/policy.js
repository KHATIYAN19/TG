/* What buyers are told about cancelling, in one place. */
import { rupees } from "./money.js";

/* A printable book's refund rule in one sentence. policy = { returnDays, returnFeeType, returnFeeValue } or nothing. */
export const printableRefundText = (p) => {
  if (!(p?.returnDays > 0)) return "Printable books can't be cancelled or refunded after payment. Only a double payment for the same book is refunded.";
  const fee = p.returnFeeType === "flat" && p.returnFeeValue > 0 ? ` A fee of ${rupees(p.returnFeeValue)} is kept.`
    : p.returnFeeType === "percent" && p.returnFeeValue > 0 ? ` A fee of ${p.returnFeeValue}% is kept.` : " No fee.";
  return `You can ask for a refund within ${p.returnDays} day${p.returnDays === 1 ? "" : "s"} of paying. We check each request.${fee}`;
};

/* feePaise is for one copy (perCopy) or for the whole order. */
export const printedCancelPolicy = (feePaise, perCopy) =>
  feePaise > 0
    ? `Cancel any time before delivery. A cancellation fee of ${rupees(feePaise)}${perCopy ? " per copy" : ""} is kept and the rest is refunded.`
    : "Free cancellation any time before delivery, with a full refund.";

/* A cart line's fee rule in words. rule = { type: none|flat|percent, value } */
export const feeRuleText = (rule) =>
  rule?.type === "flat" && rule.value > 0 ? `Cancellation fee ${rupees(rule.value)} per item`
    : rule?.type === "percent" && rule.value > 0 ? `Cancellation fee ${rule.value}% of the item's price`
      : "No cancellation fee";

/* ---- after delivery ---- */
const days = (n) => `${n} day${n === 1 ? "" : "s"}`;

/* What an item offers once it has arrived, as one sentence. policy = { returnDays, replacementDays, ... } */
export const returnPolicyLine = (p) => {
  const parts = [p?.returnDays > 0 && `${days(p.returnDays)} refund`, p?.replacementDays > 0 && `${days(p.replacementDays)} replacement`].filter(Boolean);
  return parts.length ? `${parts.join(" and ")} after delivery` : "No refund or replacement after delivery";
};

export const returnFeeLines = (p) => [
  p?.returnDays > 0 && (p.returnFeeType === "flat" && p.returnFeeValue > 0 ? `Return fee ${rupees(p.returnFeeValue)} per item`
    : p.returnFeeType === "percent" && p.returnFeeValue > 0 ? `Return fee ${p.returnFeeValue}% of the item's price` : "No return fee"),
  p?.replacementDays > 0 && (p.replacementFeePaise > 0 ? `Replacement fee ${rupees(p.replacementFeePaise)} per item` : "Free replacement"),
].filter(Boolean);

export const REASONS = [
  ["damaged", "It arrived damaged"], ["defective", "It doesn't work or is defective"], ["wrong_item", "I got the wrong item"],
  ["missing_parts", "Parts are missing"], ["not_as_described", "It isn't as described"], ["not_needed", "I don't need it any more"], ["other", "Something else"],
];
export const FAULT_REASONS = ["damaged", "defective", "wrong_item", "missing_parts", "not_as_described"];
export const reasonText = (r) => REASONS.find(([v]) => v === r)?.[1] || r;
