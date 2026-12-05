/*
  The books page: look inside before you buy. A slim heading, the combo on offer, subject tabs, then one wide
  row per book with its cover and real pages. Printed books have their own section below.
  Filters and sorting stay in the address, like on every shelf.
*/
import { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Books, SlidersHorizontal, X } from "@phosphor-icons/react";

import { storeApi } from "../../api/store.js";
import BookRow from "../../components/store/BookRow.jsx";
import ComboBanner from "../../components/store/ComboBanner.jsx";
import { Filters, useCatalog } from "../../components/store/Catalog.jsx";
import SortMenu from "../../components/store/SortMenu.jsx";
import SubjectTabs from "../../components/store/SubjectTabs.jsx";
import { TileSkeletons } from "../../components/store/Tile.jsx";
import Alert from "../../components/ui/Alert.jsx";
import Button from "../../components/ui/Button.jsx";
import Modal from "../../components/ui/Modal.jsx";
import { EmptyState } from "../../components/ui/PageHero.jsx";
import { humanize } from "../../lib/text.js";
import { AGES } from "../home/content.js";
import { booksSeo } from "../../seo/head.js";
import { useSeo } from "../../seo/useSeo.js";

const SORTS = [["recommended", "Recommended"], ["newest", "Newest"], ["price_low", "Price: low to high"], ["price_high", "Price: high to low"]];

/* Subjects that have books, without spelling twins ("Early learning" and "Early learning"). A subject every printable book has says nothing, so it is no tab. */
const subjectsOf = (books) => {
  const printable = books.filter((b) => b.digital);
  const counts = new Map(); // lower case -> { name, count }
  for (const book of books) {
    for (const name of new Set(book.categories.map((c) => c.trim()))) {
      const key = name.toLowerCase();
      const have = counts.get(key) || { name, count: 0, printable: 0 };
      counts.set(key, { ...have, count: have.count + 1, printable: have.printable + (book.digital ? 1 : 0) });
    }
  }
  return [...counts.values()]
    .filter((s) => printable.length < 3 || s.printable < printable.length)
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .map((s) => s.name);
};

export default function StorePage() {
  const catalog = useCatalog(storeApi.showcase);
  const { hash, search } = useLocation();
  const navigate = useNavigate();
  const [options, setOptions] = useState({ languages: [], bookTypes: [] });
  const [everything, setEverything] = useState([]);
  const [sheet, setSheet] = useState(false);
  useEffect(() => { storeApi.filters().then(setOptions, () => {}); }, []);
  // Tabs come from the whole shelf, not from what a filter left on screen.
  useEffect(() => { storeApi.showcase({}).then((r) => setEverything(r.items.filter((x) => x.type === "book")), () => {}); }, []);
  // Old links to /books#bundles open the bundles shelf.
  useEffect(() => {
    if (hash !== "#bundles") return;
    const next = new URLSearchParams(search);
    next.set("format", "bundles");
    navigate(`/books?${next}`, { replace: true });
  }, [hash, search, navigate]);

  const { result, loading, error } = catalog;
  const items = result?.items || [];
  const books = items.filter((x) => x.type === "book");
  const sets = items.filter((x) => x.type === "bundle");
  useSeo(booksSeo({ books, bundles: sets }));

  const subject = catalog.value("category");
  const tabs = useMemo(() => subjectsOf(everything), [everything]);
  const filterNames = ["ages", "language", "bookType"];
  const active = [...filterNames, "category", "search"].filter((k) => catalog.value(k));
  const filtered = active.length > 0 || catalog.value("format") === "bundles";

  const printable = books.filter((b) => b.digital);
  const printed = books.filter((b) => !b.digital && b.physical);
  const printableSets = sets.filter((s) => s.format === "digital");
  const combo = printableSets.find((s) => s.items?.length);
  const others = printableSets.filter((s) => s !== combo);
  const count = result?.total ?? 0;
  const groups = [
    { name: "ages", title: "Age", options: AGES.map((a) => [a.band, `${a.range} years`]) },
    { name: "language", title: "Language", options: options.languages.map((l) => [l, l]) },
    { name: "bookType", title: "Type of book", options: options.bookTypes.map((t) => [t, humanize(t)]) },
  ];

  return (
    <div className="container-page pb-10 pt-4 sm:pt-6">
      <header>
        <h1 className="text-2xl font-bold leading-tight sm:text-3xl">Pehle andar dekho, phir kharido</h1>
        <p className="mt-1 text-muted">See the cover and real pages of every book right here. Tap any page to see it big.</p>
      </header>

      {!filtered && combo && <div className="mt-4"><ComboBanner bundle={combo} others={others} /></div>}

      <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="min-w-0 flex-1 basis-full sm:basis-0"><SubjectTabs tabs={tabs} value={subject} onChange={(category) => catalog.apply({ category })} /></div>
        <Button type="button" variant="outline" size="sm" className="!h-11 !px-4" onClick={() => setSheet(true)}>
          <SlidersHorizontal size={18} weight="bold" aria-hidden="true" /> Filters{active.filter((k) => k !== "category" && k !== "search").length > 0 && ` (${active.filter((k) => k !== "category" && k !== "search").length})`}
        </Button>
        <SortMenu className="min-w-0 flex-1 sm:flex-none" options={SORTS} value={catalog.value("sort") || "recommended"} onChange={(sort) => catalog.apply({ sort: sort === "recommended" ? "" : sort })} />
      </div>
      <p role="status" className="sr-only">{loading ? "Looking…" : `${count} results`}</p>

      {active.length > 0 && (
        <ul aria-label="Active filters" className="mt-3 flex flex-wrap items-center gap-2">
          {active.map((name) => (
            <li key={name}>
              <button type="button" onClick={() => catalog.apply({ [name]: "" })} className="flex min-h-9 items-center gap-1.5 rounded-full bg-grape-soft px-3 text-sm font-bold">
                {name === "search" ? `“${catalog.value(name)}”` : groups.find((g) => g.name === name)?.options.find(([v]) => v === catalog.value(name))?.[1] || catalog.value(name)} <X size={14} weight="bold" aria-hidden="true" />
              </button>
            </li>
          ))}
          <li><button type="button" className="link text-sm" onClick={catalog.clear}>Clear all</button></li>
        </ul>
      )}

      {error && (
        <div className="mt-4 max-w-md space-y-2"><Alert retryAfter={error.retryAfter}>{error.message}</Alert><Button type="button" variant="outline" size="sm" onClick={catalog.load}>Try again</Button></div>
      )}

      <div aria-busy={loading} className={loading ? "opacity-60" : ""}>
        {loading && !result && <ul className="mt-4 space-y-4"><TileSkeletons count={2} /></ul>}
        {printable.length > 0 && (
          <section aria-label="Printable books" className="mt-4">
            {(printed.length > 0 || !filtered) && <h2 className="mb-3 text-xl font-bold">Printable books <span className="text-base font-bold text-muted">· download and print at home</span></h2>}
            <ul className="space-y-4">{printable.map((b, i) => <BookRow key={b.slug} book={b} printable eager={i === 0} />)}</ul>
          </section>
        )}
        {printed.length > 0 && (
          <section aria-label="Printed books" className="mt-10">
            <h2 className="mb-3 text-xl font-bold">Printed books <span className="text-base font-bold text-muted">· delivered to your door</span></h2>
            <ul className="space-y-4">{printed.map((b) => <BookRow key={b.slug} book={b} printable={false} />)}</ul>
          </section>
        )}
        {!loading && !error && books.length === 0 && (
          <div className="mt-4">
            <EmptyState Icon={Books} title={active.length ? "Nothing matches" : "More is on the way"} text={active.length ? "Try fewer filters or another subject." : "Please check back soon."}>
              {active.length > 0 && <Button type="button" onClick={catalog.clear}>Show everything</Button>}
            </EmptyState>
          </div>
        )}
      </div>

      {result?.pages > 1 && !error && (
        <nav aria-label="Pages" className="mt-8 flex items-center justify-center gap-3">
          <Button type="button" variant="outline" size="sm" disabled={result.page <= 1} onClick={() => catalog.apply({ page: result.page > 2 ? String(result.page - 1) : "" })}>Previous</Button>
          <span className="text-sm font-bold">Page {result.page} of {result.pages}</span>
          <Button type="button" variant="outline" size="sm" disabled={result.page >= result.pages} onClick={() => catalog.apply({ page: String(result.page + 1) })}>Next</Button>
        </nav>
      )}

      {sheet && (
        <Modal sheet title="Filters" onClose={() => setSheet(false)}
          footer={(
            <div className="flex gap-3">
              <Button type="button" variant="outline" block onClick={() => catalog.apply(Object.fromEntries(filterNames.map((n) => [n, ""])))}>Reset</Button>
              <Button type="button" block onClick={() => setSheet(false)}>{loading || error ? "Show books" : `Show ${count} result${count === 1 ? "" : "s"}`}</Button>
            </div>
          )}>
          <Filters groups={groups} catalog={catalog} />
        </Modal>
      )}
    </div>
  );
}
