/* One place for books: printed, printable and bundles on one shelf, switched and filtered together. */
import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Books } from "@phosphor-icons/react";

import { storeApi } from "../../api/store.js";
import BookTile from "../../components/store/BookTile.jsx";
import BooksHero, { SHELVES } from "../../components/store/BooksHero.jsx";
import BundleTile from "../../components/store/BundleTile.jsx";
import PrintableBanner from "../../components/store/PrintableBanner.jsx";
import Catalog, { useCatalog } from "../../components/store/Catalog.jsx";
import { humanize } from "../../lib/text.js";
import { AGES } from "../home/content.js";
import { booksSeo } from "../../seo/head.js";
import { useSeo } from "../../seo/useSeo.js";

const SORTS = [["recommended", "Recommended"], ["newest", "Newest"], ["price_low", "Price: low to high"], ["price_high", "Price: high to low"]];

const many = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;
const countText = ({ bookCount, bundleCount }) =>
  [(bookCount > 0 || !bundleCount) && many(bookCount, "book"), bundleCount > 0 && many(bundleCount, "bundle")].filter(Boolean).join(" · ");

export default function StorePage() {
  const catalog = useCatalog(storeApi.shelf);
  const { hash, search } = useLocation();
  const navigate = useNavigate();
  const [options, setOptions] = useState({ categories: [], languages: [], bookTypes: [] });
  useEffect(() => { storeApi.filters().then(setOptions, () => {}); }, []);
  // Old links to /books#bundles open the bundles shelf.
  useEffect(() => {
    if (hash !== "#bundles") return;
    const next = new URLSearchParams(search);
    next.set("format", "bundles");
    navigate(`/books?${next}`, { replace: true });
  }, [hash, search, navigate]);

  const items = catalog.result?.items || [];
  useSeo(booksSeo({ books: items.filter((x) => x.type === "book"), bundles: items.filter((x) => x.type === "bundle") }));

  const shelf = SHELVES.some(([id]) => id === catalog.value("format")) ? catalog.value("format") : "";
  const switchShelf = (next) => catalog.apply({ format: next });

  return (
    <Catalog
      noun="result" countText={catalog.result && countText(catalog.result)} Icon={Books} catalog={catalog} sorts={SORTS}
      hero={<BooksHero catalog={catalog} shelf={shelf} onShelf={switchShelf} />}
      emptyTitle={shelf === "bundles" ? "No bundles right now" : undefined}
      groups={[
        { name: "ages", title: "Age", options: AGES.map((a) => [a.band, `${a.range} years`]) },
        { name: "category", title: "Category", options: options.categories.map((c) => [c, c]) },
        { name: "language", title: "Language", options: options.languages.map((l) => [l, l]) },
        { name: "bookType", title: "Type of book", options: options.bookTypes.map((t) => [t, humanize(t)]) },
      ]}
      items={items}
      renderItem={(item, i) => (item.type === "bundle"
        ? <BundleTile key={`set-${item.slug}`} bundle={item} eager={i < 4} />
        : <BookTile key={item.slug} book={item} format={shelf === "bundles" ? "" : shelf} eager={i < 4} />)}
      after={shelf !== "physical" && (
        <PrintableBanner className="mt-12"
          {...(shelf === "digital" ? {} : { action: "See printable books", onAction: () => { switchShelf("digital"); window.scrollTo({ top: 0 }); } })} />
      )}
    />
  );
}
