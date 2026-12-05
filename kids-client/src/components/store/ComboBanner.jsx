/* The set on offer: its covers, name, price and MRP from the data, and a button to buy it. Other sets stay one tap away. */
import { Link } from "react-router-dom";

import { rupees } from "../../lib/money.js";
import { BuyBundle } from "./BundleAction.jsx";
import SmartImage from "./SmartImage.jsx";

export default function ComboBanner({ bundle, others = [] }) {
  // Each book shows its first inside page (its cover when it has none).
  const covers = bundle.items.map((i) => ({ ...i, cover: i.page || i.cover })).filter((i) => i.cover);
  return (
    <section aria-label="Combo offer" className="overflow-hidden rounded-3xl bg-gradient-to-br from-sun-soft via-surface to-grape-soft p-4 shadow-card min-[700px]:p-6">
      <div className="grid grid-cols-[minmax(0,1fr)] items-center gap-4 min-[700px]:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
        <div className="min-w-0">
          <p className="eyebrow">{bundle.bookCount} books in one set</p>
          <h2 className="mt-1 break-words text-xl font-bold leading-tight min-[700px]:text-2xl"><Link to={`/bundles/${bundle.slug}`} className="hover:text-primary">{bundle.title}</Link></h2>
          <p className="mt-2 flex flex-wrap items-baseline gap-x-2">
            <span className="font-display text-3xl font-bold">{rupees(bundle.pricePaise)}</span>
            {bundle.savingsPaise > 0 && <><s className="text-muted"><span className="sr-only">MRP </span>{rupees(bundle.separatePaise)}</s><span className="text-sm font-extrabold text-success">You save {rupees(bundle.savingsPaise)}</span></>}
          </p>
          <div className="mt-3 max-w-xs"><BuyBundle bundle={bundle} size="md" /></div>
          {others.length > 0 && (
            <p className="mt-2 text-sm">
              Or see: {others.map((o, i) => <span key={o.slug}>{i > 0 && " · "}<Link to={`/bundles/${o.slug}`} className="inline-flex min-h-11 items-center font-extrabold text-primary hover:underline">{o.bookCount} books for {rupees(o.pricePaise)}</Link></span>)}
            </p>
          )}
        </div>
        <ul aria-label="Books in this set" className="grid grid-flow-col auto-cols-fr gap-1.5">
          {covers.map((c) => (
            <li key={c.slug || c.title} className="aspect-[3/4] overflow-hidden rounded-lg border-2 border-surface bg-surface shadow-card">
              <SmartImage image={c.cover} sizes="80px" className="h-full w-full object-cover" />
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
