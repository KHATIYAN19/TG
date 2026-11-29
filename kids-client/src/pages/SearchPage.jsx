/* One search for the whole shop: toys and books together. */
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { MagnifyingGlass } from "@phosphor-icons/react";

import { storeApi } from "../api/store.js";
import ProductCard from "../components/shop/ProductCard.jsx";
import BookTile from "../components/store/BookTile.jsx";
import { TileSkeletons } from "../components/store/Tile.jsx";
import Alert from "../components/ui/Alert.jsx";
import Button from "../components/ui/Button.jsx";
import PageHero, { EmptyState, SectionHeading } from "../components/ui/PageHero.jsx";
import { PRODUCT } from "../config/product.js";

export default function SearchPage() {
  const [params] = useSearchParams();
  const q = (params.get("q") || "").trim().slice(0, 80);
  const [state, setState] = useState({ loading: true });

  useEffect(() => {
    document.title = `Search: ${q} | ${PRODUCT.name}`;
    window.scrollTo(0, 0);
    let current = true;
    setState({ loading: true });
    const search = q ? { search: q, limit: "12" } : { limit: "12" };
    Promise.all([storeApi.products(search), storeApi.books(search)]).then(
      ([a, b]) => current && setState({ products: a.products, productTotal: a.total, books: b.books, bookTotal: b.total }),
      (error) => current && setState({ error })
    );
    return () => { current = false; };
  }, [q]);

  const total = (state.productTotal || 0) + (state.bookTotal || 0);
  return (
    <>
      <PageHero title={q ? `Results for “${q}”` : "Search the shop"} text={state.loading || state.error ? "" : `${total} found`} Icon={MagnifyingGlass} crumbs={[["Search"]]} />
      <div className="container-page space-y-12 py-8">
        {state.loading && <ul className="tile-grid"><TileSkeletons /></ul>}
        {state.error && <Alert retryAfter={state.error.retryAfter}>{state.error.message}</Alert>}
        {state.products?.length > 0 && (
          <section>
            <SectionHeading title="Toys & games" action={state.productTotal > state.products.length ? `All ${state.productTotal}` : ""} to={`/shop?search=${encodeURIComponent(q)}`} />
            <ul className="tile-grid">{state.products.map((p) => <ProductCard key={p.slug} product={p} />)}</ul>
          </section>
        )}
        {state.books?.length > 0 && (
          <section>
            <SectionHeading title="Books" action={state.bookTotal > state.books.length ? `All ${state.bookTotal}` : ""} to={`/books?search=${encodeURIComponent(q)}`} />
            <ul className="tile-grid">{state.books.map((b) => <BookTile key={b.slug} book={b} />)}</ul>
          </section>
        )}
        {!state.loading && !state.error && total === 0 && (
          <EmptyState Icon={MagnifyingGlass} title="Nothing found" text="Try a shorter word, like “puzzle” or “moon”.">
            <Button to="/shop">Browse toys</Button><Button to="/books" variant="outline">Browse books</Button>
          </EmptyState>
        )}
        <p className="text-center text-sm text-muted">Looking for several books together? <Link to="/books#bundles" className="link">See bundles</Link></p>
      </div>
    </>
  );
}
