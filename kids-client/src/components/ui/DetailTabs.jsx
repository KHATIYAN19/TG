/* Long product information, one topic at a time. Every panel stays in the page for search engines. */
import { useId, useState } from "react";

export default function DetailTabs({ tabs }) {
  const shown = tabs.filter(Boolean);
  const [active, setActive] = useState(shown[0]?.id);
  const base = useId();
  return (
    <section className="card overflow-hidden">
      <div role="tablist" aria-label="Details" className="no-scrollbar flex gap-1 overflow-x-auto border-b border-line bg-surface-2/60 p-2">
        {shown.map((t, i) => (
          <button key={t.id} id={`${base}-${t.id}`} role="tab" type="button" aria-selected={active === t.id} aria-controls={`${base}-${t.id}-panel`} tabIndex={active === t.id ? 0 : -1}
            onClick={() => setActive(t.id)}
            onKeyDown={(e) => {
              const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
              if (!step) return;
              const next = shown[(i + step + shown.length) % shown.length];
              setActive(next.id);
              document.getElementById(`${base}-${next.id}`)?.focus();
            }}
            className={`min-h-11 shrink-0 rounded-full px-5 font-display font-semibold ${active === t.id ? "bg-primary text-on-primary" : "text-muted hover:bg-surface hover:text-ink"}`}>
            {t.label}
          </button>
        ))}
      </div>
      {shown.map((t) => (
        <div key={t.id} id={`${base}-${t.id}-panel`} role="tabpanel" aria-labelledby={`${base}-${t.id}`} hidden={active !== t.id} className="p-5 sm:p-8">
          {t.content}
        </div>
      ))}
    </section>
  );
}

/* Name and value pairs as a two-column sheet. Empty ones are left out. */
export const FactSheet = ({ rows }) => (
  <dl className="grid gap-x-10 sm:grid-cols-2">
    {rows.filter(([, v]) => v).map(([label, v]) => (
      <div key={label} className="flex justify-between gap-4 border-b border-line py-3">
        <dt className="text-muted">{label}</dt>
        <dd className="min-w-0 break-words text-right font-extrabold">{v}</dd>
      </div>
    ))}
  </dl>
);

export const CheckList = ({ items }) => (
  <ul className="grid gap-3 sm:grid-cols-2">
    {items.map((text, i) => (
      <li key={`${i}-${text}`} className="flex items-start gap-3 rounded-2xl bg-surface-2 p-4">
        <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-cta text-xs font-extrabold text-on-cta" aria-hidden="true">{i + 1}</span>
        <span className="min-w-0 break-words font-bold">{text}</span>
      </li>
    ))}
  </ul>
);
