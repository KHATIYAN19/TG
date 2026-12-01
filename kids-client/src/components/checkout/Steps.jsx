import { Check } from "@phosphor-icons/react";

const STEPS = ["Your details", "Payment", "Download"];
const PRINTED_STEPS = ["Your details", "Payment", "Address", "Order placed"];

/* Where the buyer is, counted from 0; the number of steps means everything is done. */
export default function Steps({ current, printed }) {
  const steps = printed ? PRINTED_STEPS : STEPS;
  return (
    <ol aria-label="Checkout steps" className={`grid ${printed ? "grid-cols-4" : "grid-cols-3"} rounded-3xl border border-line bg-surface px-1 py-3 shadow-card`}>
      {steps.map((label, i) => {
        const done = i < current;
        const here = i === current;
        return (
          <li key={label} aria-current={here ? "step" : undefined} className="relative flex flex-col items-center gap-1 text-center">
            {/* Joins this number to the one before it; green once the buyer has got this far. */}
            {i > 0 && <span aria-hidden="true" className={`absolute right-1/2 top-[17px] h-0.5 w-full ${i <= current ? "bg-cta" : "bg-field-line/40"}`} />}
            <span className={`relative z-[1] grid h-9 w-9 place-items-center rounded-full text-sm font-extrabold ${done ? "bg-cta text-on-cta" : here ? "bg-primary text-on-primary" : "border-2 border-field-line bg-surface text-muted"}`}>
              {done ? <><Check size={18} weight="bold" aria-hidden="true" /><span className="sr-only">Done</span></> : i + 1}
            </span>
            <span className={`text-xs sm:text-sm ${here || done ? "font-extrabold" : "font-semibold text-muted"}`}>{label}</span>
          </li>
        );
      })}
    </ol>
  );
}
