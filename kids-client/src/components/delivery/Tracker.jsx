import { TRACK } from "./orderStatus.js";

// No year: four of these share the width of a phone.
const shortDay = (d) => new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short" });

/* Four stops joined by a line that fills as the parcel moves. Before an address is given, nothing is reached. */
export default function Tracker({ delivery }) {
  const reached = TRACK.findIndex((s) => s.step === delivery.status);
  const width = reached <= 0 ? 0 : (reached / (TRACK.length - 1)) * 100;
  return (
    <div className="relative">
      <div aria-hidden="true" className="absolute left-[12.5%] right-[12.5%] top-4 h-1 sm:top-5 sm:h-1.5 -translate-y-1/2 rounded-full bg-line">
        <div className="h-full rounded-full bg-cta transition-[width] duration-700" style={{ width: `${width}%` }} />
      </div>
      <ol aria-label="Delivery progress" className="relative grid grid-cols-4 text-center">
        {TRACK.map(({ step, label, Icon, at }, i) => {
          const done = i <= reached;
          return (
            <li key={step} aria-current={i === reached ? "step" : undefined} className="flex flex-col items-center gap-1.5">
              <span className={`grid h-8 w-8 place-items-center rounded-full border-2 sm:h-10 sm:w-10 ${done ? "border-cta bg-cta text-on-cta" : "border-line bg-surface text-muted"} ${i === reached ? "ring-4 ring-mint-soft" : ""}`}>
                <Icon size={16} weight={done ? "fill" : "duotone"} aria-hidden="true" />
              </span>
              <span className={`text-xs sm:text-sm ${done ? "font-extrabold" : "font-semibold text-muted"}`}>{label}{done && <span className="sr-only"> (done)</span>}</span>
              {done && at && delivery[at] && <span className="text-[11px] leading-tight text-muted">{shortDay(delivery[at])}</span>}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
