/*
  Toys & games: a slim header, one thin strip about delivery and coupons, a few chips, then the cards.
  A chip group appears only if it narrows the list, so a small shop isn't buried in filters.
*/
import { useEffect, useMemo, useState } from "react";
import { PuzzlePiece, Tag, Truck, X } from "@phosphor-icons/react";

import { storeApi } from "../../api/store.js";
import ProductCard from "../../components/shop/ProductCard.jsx";
import { useCatalog } from "../../components/store/Catalog.jsx";
import SortMenu from "../../components/store/SortMenu.jsx";
import { TileSkeletons } from "../../components/store/Tile.jsx";
import Alert from "../../components/ui/Alert.jsx";
import Button from "../../components/ui/Button.jsx";
import PageHero, { EmptyState } from "../../components/ui/PageHero.jsx";
import { rupees } from "../../lib/money.js";
import { humanize } from "../../lib/text.js";
import { AGES, KINDS } from "../home/content.js";
import { shopSeo } from "../../seo/head.js";
import { useSeo } from "../../seo/useSeo.js";

const SORTS = [["recommended", "Recommended"], ["newest", "Newest"], ["rating", "Top rated"], ["price_low", "Price: low to high"], ["price_high", "Price: high to low"]];

/* One slim line about delivery and offers; the codes themselves live in the cart. */
function OfferStrip({ info }) {
  if (!info) return null;
  const free = info.delivery.freeAbovePaise;
  const codes = info.offers.map((o) => o.code);
  if (!(free > 0) && !codes.length) return null;
  return (
    <p className="mb-4 flex flex-wrap items-center gap-x-5 gap-y-0.5 rounded-xl bg-mint-soft px-3 py-2 text-sm font-extrabold">
      {free > 0 && <span className="flex items-center gap-1.5"><Truck size={18} weight="duotone" className="text-cta" aria-hidden="true" /> Free delivery above {rupees(free)}</span>}
      {codes.length > 0 && <span className="flex items-center gap-1.5"><Tag size={18} weight="duotone" className="text-primary" aria-hidden="true" /> Coupons: {codes.join(", ")}</span>}
    </p>
  );
}

const inBand = (p, band) => {
  const [low, high] = band.split("-").map(Number);
  return p.ageMin !== null && p.ageMax !== null && p.ageMin <= high && p.ageMax >= low;
};

/* A row of choices; each one says how many toys it would show. */
function Chips({ name, label, options, catalog }) {
  const current = catalog.value(name);
  return (
    <div role="group" aria-label={label} className="flex items-center gap-2">
      <span className="hidden shrink-0 text-sm font-extrabold text-muted sm:block">{label}</span>
      <ul className="no-scrollbar flex gap-2 overflow-x-auto py-0.5 sm:flex-wrap">
        {options.map(([value, text, count]) => {
          const on = current === value;
          return (
            <li key={value} className="shrink-0">
              <button type="button" aria-pressed={on} onClick={() => catalog.apply({ [name]: on ? "" : value })}
                className={`flex min-h-11 items-center gap-1.5 rounded-full border px-4 font-display text-sm font-semibold transition ${on ? "border-primary bg-primary text-on-primary" : "border-line bg-surface hover:bg-grape-soft"}`}>
                {text} <span className={`text-xs ${on ? "text-on-primary/80" : "text-muted"}`}>{count}</span>{on && <X size={14} weight="bold" aria-hidden="true" />}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/* Flash cards, games, puzzles, toys and kits. */
export default function ShopPage() {
  const catalog = useCatalog(storeApi.products);
  const [info, setInfo] = useState(null);
  const [all, setAll] = useState([]);
  useEffect(() => { storeApi.shop().then(setInfo, () => {}); }, []);
  // The whole shelf, once: it tells which chips would really narrow the list.
  useEffect(() => { storeApi.products({}).then((r) => setAll(r.products), () => {}); }, []);
  const { result, loading, error } = catalog;
  const products = result?.products || [];
  useSeo(shopSeo({ products }));

  const groups = useMemo(() => {
    const total = all.length;
    const narrowing = (list) => list.filter(([, , n]) => n > 0 && n < total);
    const kinds = [...new Set(all.map((p) => p.productType))].map((t) => [t, KINDS[t]?.label || humanize(t), all.filter((p) => p.productType === t).length]);
    const ages = AGES.map((a) => [a.band, `${a.range} years`, all.filter((p) => inBand(p, a.band)).length]);
    // A category that only repeats a kind (same toys) adds nothing.
    const kindSets = new Set(kinds.map(([t]) => all.filter((p) => p.productType === t).map((p) => p.slug).join()));
    const cats = [...new Set(all.flatMap((p) => p.categories))].map((c) => [c, c, all.filter((p) => p.categories.includes(c)).length])
      .filter(([c]) => !kindSets.has(all.filter((p) => p.categories.includes(c)).map((p) => p.slug).join()));
    return [
      { name: "type", label: "Kind", options: kinds.length > 1 ? narrowing(kinds) : [] },
      { name: "ages", label: "Age", options: narrowing(ages) },
      { name: "category", label: "Category", options: narrowing(cats) },
    ].filter((g) => g.options.length > 1 || (g.options.length === 1 && catalog.value(g.name)));
  }, [all, catalog]);

  const active = ["type", "ages", "category"].filter((k) => catalog.value(k));

  return (
    <>
      <PageHero title="Toys & games" text="Flash cards, games, puzzles and kits that teach through play." tone="sun" Icon={PuzzlePiece} crumbs={[["Toys & games"]]} />
      <div className="container-page py-4 sm:py-6">
        <OfferStrip info={info} />
        <div className="space-y-2">{groups.map((g) => <Chips key={g.name} {...g} catalog={catalog} />)}</div>
        <div className="mt-3 flex items-center justify-between gap-3">
          <p role="status" className="font-display text-lg font-semibold">{loading ? "Looking…" : error ? "" : `${result?.total ?? 0} item${result?.total === 1 ? "" : "s"}`}</p>
          <div className="flex items-center gap-3">
            {active.length > 0 && <button type="button" className="link min-h-11 text-sm" onClick={catalog.clear}>Clear all</button>}
            <SortMenu options={SORTS} value={catalog.value("sort") || "recommended"} onChange={(sort) => catalog.apply({ sort: sort === "recommended" ? "" : sort })} />
          </div>
        </div>

        {error && <div className="mt-4 max-w-md space-y-2"><Alert retryAfter={error.retryAfter}>{error.message}</Alert><Button type="button" variant="outline" size="sm" onClick={catalog.load}>Try again</Button></div>}
        <ul aria-busy={loading} className={`mt-4 grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-4 ${loading ? "opacity-60" : ""}`}>
          {loading && !result ? <TileSkeletons count={4} /> : products.map((p, i) => <ProductCard key={p.slug} product={p} eager={i < 4} />)}
        </ul>
        {!loading && !error && products.length === 0 && (
          <div className="mt-2"><EmptyState Icon={PuzzlePiece} title={active.length ? "Nothing matches" : "More is on the way"} text={active.length ? "Try a different choice." : "Please check back soon."}>
            {active.length > 0 && <Button type="button" onClick={catalog.clear}>Show everything</Button>}
          </EmptyState></div>
        )}
        {result?.pages > 1 && !error && (
          <nav aria-label="Pages" className="mt-8 flex items-center justify-center gap-3">
            <Button type="button" variant="outline" size="sm" disabled={result.page <= 1} onClick={() => catalog.apply({ page: result.page > 2 ? String(result.page - 1) : "" })}>Previous</Button>
            <span className="text-sm font-bold">Page {result.page} of {result.pages}</span>
            <Button type="button" variant="outline" size="sm" disabled={result.page >= result.pages} onClick={() => catalog.apply({ page: String(result.page + 1) })}>Next</Button>
          </nav>
        )}
      </div>
    </>
  );
}
