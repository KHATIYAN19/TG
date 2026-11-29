import { Link } from "react-router-dom";
import { CaretRight } from "@phosphor-icons/react";

const TONES = {
  plum: "from-grape-soft via-surface to-coral-soft",
  sun: "from-sun-soft via-surface to-mint-soft",
  sky: "from-sky-soft via-surface to-grape-soft",
  mint: "from-mint-soft via-surface to-sky-soft",
};

/* Where you are, and nothing more: a short coloured band at the top of a page. `crumbs` = [[label, to?]] */
export default function PageHero({ title, text, tone = "plum", crumbs, Icon, children }) {
  return (
    <header className={`border-b border-line bg-gradient-to-r ${TONES[tone]}`}>
      <div className="container-page py-5 sm:py-7">
        {crumbs && <Crumbs items={crumbs} />}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex min-w-0 items-center gap-4">
            {Icon && <span className="hidden h-14 w-14 shrink-0 place-items-center rounded-2xl bg-surface text-primary shadow-card sm:grid"><Icon size={30} weight="duotone" aria-hidden="true" /></span>}
            <div className="min-w-0">
              <h1 className="text-3xl font-bold leading-tight sm:text-4xl">{title}</h1>
              {text && <p className="mt-1 max-w-2xl text-muted">{text}</p>}
            </div>
          </div>
          {children}
        </div>
      </div>
    </header>
  );
}

export const Crumbs = ({ items }) => (
  <nav aria-label="You are here" className="mb-3">
    <ol className="flex flex-wrap items-center gap-1.5 text-sm text-muted">
      {[["Home", "/"], ...items].map(([label, to], i, all) => (
        <li key={`${label}-${i}`} className="flex min-w-0 items-center gap-1.5">
          {to ? <Link to={to} className="font-semibold hover:text-primary">{label}</Link> : <span aria-current="page" className="max-w-56 truncate font-bold text-ink">{label}</span>}
          {i < all.length - 1 && <CaretRight size={12} weight="bold" aria-hidden="true" />}
        </li>
      ))}
    </ol>
  </nav>
);

export const SectionHeading = ({ eyebrow, title, text, action, to }) => (
  <div className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
    <div className="min-w-0">
      {eyebrow && <p className="eyebrow">{eyebrow}</p>}
      <h2 className="mt-1 text-2xl font-bold sm:text-3xl">{title}</h2>
      {text && <p className="mt-1 text-muted">{text}</p>}
    </div>
    {action && <Link to={to} className="inline-flex min-h-11 items-center gap-1 font-extrabold text-primary hover:underline">{action} <CaretRight size={14} weight="bold" aria-hidden="true" /></Link>}
  </div>
);

export const EmptyState = ({ Icon, title, text, children }) => (
  <div className="card mx-auto max-w-lg px-6 py-12 text-center">
    <span className="mx-auto grid h-20 w-20 place-items-center rounded-full bg-grape-soft text-primary"><Icon size={40} weight="duotone" aria-hidden="true" /></span>
    <h2 className="mt-4 text-2xl font-bold">{title}</h2>
    {text && <p className="mx-auto mt-1 max-w-sm text-muted">{text}</p>}
    {children && <div className="mt-6 flex flex-wrap justify-center gap-3">{children}</div>}
  </div>
);
