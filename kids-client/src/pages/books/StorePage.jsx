/* One place for books: printed and printable, with bundles first. */
import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { BookOpen, Books, Printer } from "@phosphor-icons/react";

import { storeApi } from "../../api/store.js";
import BookTile from "../../components/store/BookTile.jsx";
import BundleCard, { CardList } from "../../components/store/BundleCard.jsx";
import PrintableBanner from "../../components/store/PrintableBanner.jsx";
import Catalog, { useCatalog } from "../../components/store/Catalog.jsx";
import { SectionHeading } from "../../components/ui/PageHero.jsx";
import { humanize } from "../../lib/text.js";
import { AGES } from "../home/content.js";
import { booksSeo } from "../../seo/head.js";
import { useSeo } from "../../seo/useSeo.js";

const FORMATS = [["", "All books", Books], ["physical", "Printed books", BookOpen], ["digital", "Printable books", Printer]];

function FormatTabs({ value, onChange }) {
  return (
    <div role="group" aria-label="Kind of book" className="no-scrollbar mb-6 flex gap-2 overflow-x-auto">
      {FORMATS.map(([id, label, Icon]) => (
        <button key={id || "all"} type="button" aria-pressed={value === id} onClick={() => onChange(id)}
          className={`flex min-h-12 shrink-0 items-center gap-2 rounded-full border-2 px-5 font-display font-semibold transition ${value === id ? "border-primary bg-primary text-on-primary shadow-card" : "border-line bg-surface hover:border-primary"}`}>
          <Icon size={20} weight="duotone" aria-hidden="true" /> {label}
        </button>
      ))}
    </div>
  );
}

const SORTS = [["recommended", "Recommended"], ["newest", "Newest"], ["price_low", "Price: low to high"], ["price_high", "Price: high to low"]];

export default function StorePage() {
  const catalog = useCatalog(storeApi.books);
  const { hash, key } = useLocation();
  const [options, setOptions] = useState({ categories: [], languages: [], bookTypes: [] });
  const [bundles, setBundles] = useState([]);
  useEffect(() => {
    storeApi.filters().then(setOptions, () => {});
    storeApi.bundles().then((r) => setBundles(r.bundles), () => {});
  }, []);
  useSeo(booksSeo({ books: catalog.result?.books || [], bundles }));
  // A link to #bundles: the section exists only once the bundles have arrived.
  const ready = bundles.length > 0;
  useEffect(() => { if (ready && hash === "#bundles") document.getElementById("bundles")?.scrollIntoView(); }, [ready, hash, key]);

  // While someone is searching or filtering, the page shows only what matches.
  const browsing = !["search", "ages", "category", "language", "bookType", "page"].some((name) => catalog.value(name));
  const format = catalog.value("format");

  return (
    <Catalog
      title="Books" text="Printed books delivered to your door, and printable books to download and print today." tone="sky" Icon={Books}
      noun="book" placeholder="Search books or authors" catalog={catalog} sorts={SORTS}
      before={(
        <>
          <FormatTabs value={format} onChange={(next) => catalog.apply({ format: next })} />
          {format === "digital" && <PrintableBanner />}
          {format === "" && browsing && <PrintableBanner action="See printable books" onAction={() => catalog.apply({ format: "digital" })} />}
          {format !== "digital" && browsing && ready && (
            <section id="bundles" className="mb-10 scroll-mt-24">
              <SectionHeading eyebrow="Better together" title="Book bundles" text="Several printed books in one set, for less than buying them one by one." />
              <CardList>{bundles.map((b) => <BundleCard key={b.slug} bundle={b} />)}</CardList>
            </section>
          )}
        </>
      )}
      groups={[
        { name: "ages", title: "Age", options: AGES.map((a) => [a.band, `${a.range} years`]) },
        { name: "category", title: "Category", options: options.categories.map((c) => [c, c]) },
        { name: "language", title: "Language", options: options.languages.map((l) => [l, l]) },
        { name: "bookType", title: "Type of book", options: options.bookTypes.map((t) => [t, humanize(t)]) },
      ]}
      items={catalog.result?.books || []}
      renderItem={(book, i) => <BookTile key={book.slug} book={book} format={format} eager={i < 4} />}
    />
  );
}
