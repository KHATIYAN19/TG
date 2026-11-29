/* One series of bars: thin, rounded at the top, one colour. Each bar has a tooltip; the numbers are also a table. */
import { useState } from "react";

const nice = (max) => {
  if (max <= 0) return 1;
  const unit = 10 ** Math.floor(Math.log10(max));
  return [1, 2, 2.5, 5, 10].map((n) => n * unit).find((n) => n >= max);
};

export default function BarChart({ data, format, axisFormat = format, label, height = 220 }) {
  const [active, setActive] = useState(null);
  const top = nice(Math.max(0, ...data.map((d) => d.value)));
  const lines = [1, 0.5, 0];
  const every = Math.ceil(data.length / 7); // about seven dates along the bottom
  const point = active === null ? null : data[active];
  const left = active === null ? 0 : ((active + 0.5) / data.length) * 100;

  return (
    <figure aria-label={label}>
      <div className="flex gap-3">
        <div aria-hidden="true" className="num relative w-12 shrink-0 text-right text-xs text-muted" style={{ height }}>
          {lines.map((f) => <span key={f} className="absolute right-0 -translate-y-1/2 whitespace-nowrap" style={{ top: `${(1 - f) * 100}%` }}>{axisFormat(top * f)}</span>)}
        </div>
        <div className="relative min-w-0 flex-1" style={{ height }} onMouseLeave={() => setActive(null)}>
          {lines.map((f) => <span key={f} aria-hidden="true" className="absolute inset-x-0 border-t border-line" style={{ top: `${(1 - f) * 100}%` }} />)}
          <ul className="absolute inset-0 flex items-end gap-[2px]">
            {data.map((d, i) => (
              <li key={d.key} className="flex h-full min-w-0 flex-1 items-end">
                {/* The whole column is the target, so a small bar is as easy to point at as a tall one. */}
                <button type="button" aria-label={`${d.name}: ${format(d.value)}`} onMouseEnter={() => setActive(i)} onFocus={() => setActive(i)} onBlur={() => setActive(null)} onClick={() => setActive(i)}
                  className={`flex h-full w-full items-end justify-center rounded ${active === i ? "bg-sky-soft" : ""}`}>
                  <span className="w-full max-w-6 rounded-t-[4px] bg-primary transition-[height]" style={{ height: d.value > 0 ? `max(2px, ${(d.value / top) * 100}%)` : 0 }} />
                </button>
              </li>
            ))}
          </ul>
          {point && (
            <div role="status" className="toast pointer-events-none absolute -top-2 z-10 -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-lg border border-line bg-surface px-3 py-2" style={{ left: `clamp(4.5rem, ${left}%, calc(100% - 4.5rem))` }}>
              <span className="block text-xs text-muted">{point.name}</span>
              <strong className="num">{format(point.value)}</strong>{point.note && <span className="text-xs text-muted"> · {point.note}</span>}
            </div>
          )}
        </div>
      </div>
      <div aria-hidden="true" className="ml-[3.75rem] mt-2 flex gap-[2px] text-xs text-muted">
        {data.map((d, i) => <span key={d.key} className="relative h-4 min-w-0 flex-1">{(data.length - 1 - i) % every === 0 && <span className="absolute right-1/2 translate-x-1/2 whitespace-nowrap">{d.tick}</span>}</span>)}
      </div>
    </figure>
  );
}
