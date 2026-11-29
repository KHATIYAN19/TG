import { rupees } from "../../lib/money.js";

export default function Price({ value, large }) {
  if (value.isFree) return <span className={`font-display font-bold text-success ${large ? "text-4xl" : "text-lg"}`}>Free</span>;
  return (
    <span className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
      <span className={`font-display font-bold ${large ? "text-4xl" : "text-lg"}`}>{rupees(value.pricePaise)}</span>
      {value.discountPercent > 0 && (
        <>
          <s className={`text-muted ${large ? "text-xl" : "text-sm"}`}><span className="sr-only">MRP </span>{rupees(value.mrpPaise)}</s>
          <span className={`rounded-full bg-sale font-extrabold text-on-cta ${large ? "px-3 py-1 text-sm" : "px-2 py-0.5 text-xs"}`}>{value.discountPercent}% off</span>
        </>
      )}
    </span>
  );
}
