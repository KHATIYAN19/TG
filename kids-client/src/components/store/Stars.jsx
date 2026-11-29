import { SealCheck, Star } from "@phosphor-icons/react";

/* Five stars filled to `value` (4.3 fills four and a bit). */
export default function Stars({ value, size = 16 }) {
  const row = (weight, color) => (
    <span className={`flex w-max ${color}`}>{[1, 2, 3, 4, 5].map((n) => <Star key={n} size={size} weight={weight} />)}</span>
  );
  return (
    <span className="relative inline-block align-middle" role="img" aria-label={`${value} out of 5 stars`}>
      <span aria-hidden="true">{row("regular", "text-field-line")}</span>
      <span aria-hidden="true" className="absolute inset-y-0 left-0 overflow-hidden" style={{ width: `${(value / 5) * 100}%` }}>{row("fill", "text-sun")}</span>
    </span>
  );
}

export const ratingCount = (n) => `${n.toLocaleString("en-IN")} rating${n === 1 ? "" : "s"}`;

/* The green "4.8 ★" chip shoppers know from big stores. */
export const Score = ({ value, large }) => (
  <span className={`inline-flex items-center gap-1 rounded-lg bg-cta font-extrabold leading-none text-on-cta ${large ? "px-2.5 py-1.5 text-lg" : "px-2 py-1 text-sm"}`}>
    {value.toFixed(1)} <Star size={large ? 18 : 14} weight="fill" aria-hidden="true" /><span className="sr-only">out of 5 stars</span>
  </span>
);

/*
  Score, count and a green tick. Only real ratings are shown: with none, nothing is drawn.
  The tick appears only when ratings really come from people who paid.
*/
export function RatingLine({ rating, large, className = "" }) {
  if (!rating?.count) return null;
  return (
    <p className={`flex flex-wrap items-center gap-x-2 gap-y-1 ${className}`}>
      <Score value={rating.average} large={large} />
      {large && <Stars value={rating.average} size={20} />}
      <span className={`font-bold ${large ? "text-base underline underline-offset-4" : "text-xs"}`}>{large ? ratingCount(rating.count) : `(${rating.count.toLocaleString("en-IN")})`}</span>
      {rating.verified > 0 && (
        <span className={`inline-flex items-center gap-1 font-extrabold text-success ${large ? "rounded-full bg-mint-soft px-2.5 py-1 text-sm" : "text-xs"}`}>
          <SealCheck size={large ? 18 : 15} weight="fill" aria-hidden="true" /> {large ? "Verified buyers" : "Verified"}
        </span>
      )}
    </p>
  );
}
