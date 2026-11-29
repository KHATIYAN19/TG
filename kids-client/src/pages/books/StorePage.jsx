/* One place for books: bundles first, then every printed book. */
import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { Books } from "@phosphor-icons/react";

import { storeApi } from "../../api/store.js";
import BookTile from "../../components/store/BookTile.jsx";
import BundleCard, { CardList } from "../../components/store/BundleCard.jsx";
import Catalog, { useCatalog } from "../../components/store/Catalog.jsx";
import { SectionHeading } from "../../components/ui/PageHero.jsx";
import { PRODUCT } from "../../config/product.js";
import { humanize } from "../../lib/text.js";
import { AGES } from "../home/content.js";

const SORTS = [["recommended", "Recommended"], ["newest", "Newest"], ["price_low", "Price: low to high"], ["price_high", "Price: high to low"]];

export default function StorePage() {
  const catalog = useCatalog(storeApi.books);
  const { hash, key } = useLocation();
  const [options, setOptions] = useState({ categories: [], languages: [], bookTypes: [] });
  const [bundles, setBundles] = useState([]);
  useEffect(() => {
    document.title = `Books and book bundles | ${PRODUCT.name}`;
    storeApi.filters().then(setOptions, () => {});
    storeApi.bundles().then((r) => setBundles(r.bundles), () => {});
  }, []);
  // A link to #bundles: the section exists only once the bundles have arrived.
  const ready = bundles.length > 0;
  useEffect(() => { if (ready && hash === "#bundles") document.getElementById("bundles")?.scrollIntoView(); }, [ready, hash, key]);

  // While someone is searching or filtering, the page shows only what matches.
  const browsing = !["search", "ages", "category", "language", "bookType", "page"].some((name) => catalog.value(name));

  return (
    <Catalog
      title="Books" text="Printed storybooks and money-saving bundles, delivered to your door." tone="sky" Icon={Books}
      noun="book" placeholder="Search books or authors" catalog={catalog} sorts={SORTS}
      before={browsing && ready && (
        <section id="bundles" className="mb-10 scroll-mt-24">
          <SectionHeading eyebrow="Better together" title="Book bundles" text="Several printed books in one set, for less than buying them one by one." />
          <CardList>{bundles.map((b) => <BundleCard key={b.slug} bundle={b} />)}</CardList>
        </section>
      )}
      groups={[
        { name: "ages", title: "Age", options: AGES.map((a) => [a.band, `${a.range} years`]) },
        { name: "category", title: "Category", options: options.categories.map((c) => [c, c]) },
        { name: "language", title: "Language", options: options.languages.map((l) => [l, l]) },
        { name: "bookType", title: "Type of book", options: options.bookTypes.map((t) => [t, humanize(t)]) },
      ]}
      items={catalog.result?.books || []}
      renderItem={(book, i) => <BookTile key={book.slug} book={book} eager={i < 4} />}
    />
  );
}
