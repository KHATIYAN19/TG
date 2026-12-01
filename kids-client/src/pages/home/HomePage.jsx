import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { ArrowRight, Books, CheckCircle, ShieldCheck, Star, Truck, UserCircle } from "@phosphor-icons/react";

import { storeApi } from "../../api/store.js";
import { useAuth } from "../../auth/AuthContext.jsx";
import ShopOffers from "../../components/shop/Offers.jsx";
import ProductCard from "../../components/shop/ProductCard.jsx";
import BookTile from "../../components/store/BookTile.jsx";
import BundleCard, { CardList } from "../../components/store/BundleCard.jsx";
import PrintableBanner from "../../components/store/PrintableBanner.jsx";
import SmartImage from "../../components/store/SmartImage.jsx";
import { TileSkeletons } from "../../components/store/Tile.jsx";
import Button from "../../components/ui/Button.jsx";
import { SectionHeading } from "../../components/ui/PageHero.jsx";
import { rupees } from "../../lib/money.js";
import { AGES, KINDS } from "./content.js";
import Faq from "../../components/seo/Faq.jsx";
import { homeFaq } from "../../seo/faq.js";
import { homeSeo } from "../../seo/head.js";
import { useSeo } from "../../seo/useSeo.js";

/* Loads once; a failure just leaves that shelf out. */
const useData = (load, key = "") => {
  const [data, setData] = useState(null);
  useEffect(() => {
    let current = true;
    setData(null);
    load().then((r) => current && setData(r), () => current && setData({ failed: true }));
    return () => { current = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return data;
};

/* One hero card, from a toy or a book. A book shows its printed price, or the printable one if that's all there is. */
const toyCard = (p) => ({ key: `toy-${p.slug}`, to: `/shop/${p.slug}`, title: p.title, cover: p.cover, price: rupees(p.pricePaise) });
const bookCard = (b) => {
  const shown = b.physical || b.digital;
  return {
    key: `book-${b.slug}`, to: `/books/${b.slug}${b.physical ? "" : "?format=printable"}`, title: b.title, cover: b.cover, book: true,
    price: shown ? (shown.isFree ? "Free" : rupees(shown.pricePaise)) : "",
  };
};

/* Up to four things on sale, toys and books taking turns. Either one alone fills the space. */
const heroPicks = (products, books) => {
  const [toys, reads] = [products.filter((p) => p.cover).map(toyCard), books.filter((b) => b.cover).map(bookCard)];
  return Array.from({ length: 4 }, (_, i) => [toys[i], reads[i]]).flat().filter(Boolean).slice(0, 4);
};

/* Real things from the store as the hero picture. null = still loading. */
function Collage({ picks }) {
  const place = ["-rotate-3 float", "rotate-3 translate-y-6 float-late", "rotate-2 -translate-y-2 float-late", "-rotate-2 translate-y-4 float"];
  const single = picks?.length === 1;
  return (
    <ul className={`mx-auto grid w-full gap-4 sm:gap-5 ${single ? "max-w-xs grid-cols-1" : "max-w-md grid-cols-2"}`}>
      {(picks || [null, null, null, null]).map((p, i) => (
        // An odd one out sits in the middle of its row.
        <li key={p?.key || i} className={`min-w-0 ${place[i]} ${!single && picks?.length === 3 && i === 2 ? "col-span-2 w-1/2 justify-self-center" : ""}`}>
          {p ? (
            <Link to={p.to} className="block overflow-hidden rounded-3xl border-[5px] border-surface bg-surface shadow-soft transition hover:scale-[1.03]">
              {/* Book covers are tall: show the whole cover instead of cutting it to a square. */}
              <SmartImage image={p.cover} eager sizes="220px" className={`aspect-square w-full ${p.book ? "bg-sky-soft object-contain py-2" : "object-cover"}`} />
              <span className="flex items-center justify-between gap-2 px-3 py-2">
                <span className="truncate text-sm font-extrabold">{p.title}</span>
                <span className="shrink-0 font-display font-bold text-cta">{p.price}</span>
              </span>
            </Link>
          ) : <div className="aspect-square animate-pulse rounded-3xl bg-surface/70" />}
        </li>
      ))}
    </ul>
  );
}

function Hero({ picks, info }) {
  const free = info?.delivery.freeAbovePaise;
  // With nothing to show, the words take the whole width instead of leaving half the hero blank.
  const wordsOnly = picks?.length === 0;
  return (
    <section className="overflow-hidden bg-gradient-to-br from-grape-soft via-bg to-sun-soft">
      <div className={`container-page grid items-center gap-10 py-10 sm:py-14 lg:py-20 ${wordsOnly ? "" : "lg:grid-cols-[1.05fr_1fr]"}`}>
        <div className={`text-center ${wordsOnly ? "" : "lg:text-left"}`}>
          <p className="inline-flex items-center gap-2 rounded-full bg-surface px-4 py-2 text-sm font-extrabold text-primary shadow-card">
            <Star size={16} weight="fill" className="text-sun" aria-hidden="true" /> Books, games and toys for ages 0–12
          </p>
          <h1 className="mt-5 text-[2.6rem] font-bold leading-[1.05] sm:text-6xl">
            Play, read and <span className="text-primary">grow</span> <span className="text-cta">together</span>
          </h1>
          <p className={`mx-auto mt-5 max-w-xl text-lg text-muted ${wordsOnly ? "" : "lg:mx-0"}`}>Flash cards, board games, puzzles, learning kits and storybooks. Put them in one cart and pay once.</p>
          <div className={`mt-7 flex flex-wrap justify-center gap-3 ${wordsOnly ? "" : "lg:justify-start"}`}>
            <Button to="/shop" variant="buy" size="lg">Shop toys & games <ArrowRight size={20} weight="bold" aria-hidden="true" /></Button>
            <Button to="/books" variant="outline" size="lg"><Books size={22} weight="duotone" aria-hidden="true" /> Browse books</Button>
          </div>
          <ul className={`mt-8 flex flex-wrap justify-center gap-x-6 gap-y-2 text-sm font-extrabold ${wordsOnly ? "" : "lg:justify-start"}`}>
            {[free > 0 ? `Free delivery above ${rupees(free)}` : "Delivery across India", "No account needed", "Secure payment"].map((t) => (
              <li key={t} className="flex items-center gap-1.5"><CheckCircle size={18} weight="fill" className="text-cta" aria-hidden="true" /> {t}</li>
            ))}
          </ul>
        </div>
        {!wordsOnly && <Collage picks={picks} />}
      </div>
    </section>
  );
}

function Categories({ types }) {
  const tiles = [
    ...types.map((t) => ({ to: `/shop?type=${t}`, ...(KINDS[t] || KINDS.other) })),
    { to: "/books", label: "Books", Icon: Books, tone: "bg-mint-soft" },
  ];
  return (
    <section className="container-page pt-12">
      <SectionHeading eyebrow="Explore" title="Shop by category" />
      <ul className="no-scrollbar -mx-4 flex gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:flex-wrap sm:justify-center sm:overflow-visible sm:px-0">
        {tiles.map(({ to, label, Icon, tone }) => (
          <li key={to} className="w-28 shrink-0 sm:min-w-[7.5rem] sm:flex-1 sm:basis-[7.5rem] sm:max-w-[11rem]">
            <Link to={to} className={`group flex h-full flex-col items-center gap-3 rounded-3xl px-3 py-5 text-center transition hover:-translate-y-1 hover:shadow-soft ${tone}`}>
              <span className="grid h-16 w-16 place-items-center rounded-full bg-surface text-primary shadow-card transition group-hover:rotate-6"><Icon size={34} weight="duotone" aria-hidden="true" /></span>
              <span className="font-display font-semibold leading-tight">{label}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

const SHELVES = [["recommended", "Our picks"], ["newest", "New arrivals"], ["rating", "Top rated"]];

function ProductShelf() {
  const [sort, setSort] = useState("recommended");
  const data = useData(() => storeApi.products({ sort, limit: "8" }), sort);
  if (data?.failed || (data && !data.products.length)) return null;
  return (
    <section className="container-page pt-16">
      <SectionHeading eyebrow="Learn by playing" title="Toys, games and flash cards" action="See all toys" to="/shop" />
      <div role="group" aria-label="Show" className="no-scrollbar mb-5 flex gap-2 overflow-x-auto">
        {SHELVES.map(([id, label]) => (
          <button key={id} type="button" aria-pressed={sort === id} onClick={() => setSort(id)} className={`min-h-11 shrink-0 rounded-full px-5 font-display font-semibold ${sort === id ? "bg-primary text-on-primary" : "border border-line bg-surface hover:border-primary"}`}>{label}</button>
        ))}
      </div>
      <ul className="tile-grid max-sm:[&>li:nth-child(n+5)]:hidden min-[1200px]:[&>li:nth-child(n+7)]:hidden">{data ? data.products.map((p, i) => <ProductCard key={p.slug} product={p} eager={i < 4} />) : <TileSkeletons count={4} />}</ul>
    </section>
  );
}

/* One book gets a wide spotlight; several make a shelf. */
function BookShelf({ data }) {
  const books = data?.books || [];
  if (!books.length) return null;
  const one = books.length === 1 ? books[0] : null;
  return (
    <section className="container-page pt-16">
      <SectionHeading eyebrow="Story time" title="Books they'll love" action="All books" to="/books" />
      {one ? (
        <div className="grid items-center gap-6 overflow-hidden rounded-[2rem] bg-sky-soft p-5 sm:p-8 md:grid-cols-[minmax(0,18rem)_1fr] md:gap-10">
          <Link to={`/books/${one.slug}`} className="mx-auto block w-full max-w-72 overflow-hidden rounded-2xl bg-surface shadow-soft">
            {one.cover && <SmartImage image={one.cover} sizes="288px" className="aspect-[3/4] w-full object-cover" />}
          </Link>
          <div className="text-center md:text-left">
            <h3 className="text-3xl font-bold">{one.title}</h3>
            {one.authors.length > 0 && <p className="mt-1 text-muted">By {one.authors.join(", ")}</p>}
            {one.shortDescription && <p className="mx-auto mt-3 max-w-xl text-lg md:mx-0">{one.shortDescription}</p>}
            <p className="mt-4 flex flex-wrap justify-center gap-2 md:justify-start">
              {one.physical && <span className="rounded-full bg-surface px-4 py-2 font-extrabold">Printed book {rupees(one.physical.pricePaise)}</span>}
              {one.digital && <span className="rounded-full bg-surface px-4 py-2 font-extrabold">Printable book {one.digital.isFree ? "free" : rupees(one.digital.pricePaise)}</span>}
            </p>
            <Button to={`/books/${one.slug}`} variant="buy" size="lg" className="mt-5">Look inside <ArrowRight size={20} weight="bold" aria-hidden="true" /></Button>
          </div>
        </div>
      ) : <ul className="tile-grid tile-row">{books.map((b) => <BookTile key={b.slug} book={b} />)}</ul>}
    </section>
  );
}

/* Shown only when there is something printable to buy. */
function PrintableShelf() {
  const data = useData(() => storeApi.books({ format: "digital", sort: "recommended", limit: "4" }));
  const books = data?.books || [];
  if (!books.length) return null;
  return (
    <section className="container-page pt-16">
      <PrintableBanner action="All printable books" to="/books?format=digital" />
      <ul className="tile-grid tile-row">{books.map((b) => <BookTile key={b.slug} book={b} format="digital" />)}</ul>
    </section>
  );
}

function Ages() {
  return (
    <section id="ages" className="container-page scroll-mt-24 pt-16">
      <SectionHeading eyebrow="Just right" title="Shop by age" />
      <ul className="grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-4">
        {AGES.map(({ range, band, label, Icon, tone }) => (
          <li key={band} className={`flex flex-col items-center rounded-3xl p-5 text-center ${tone}`}>
            <Icon size={48} weight="duotone" className="text-primary" aria-hidden="true" />
            <p className="mt-2 font-display text-3xl font-bold">{range}</p>
            <p className="text-sm font-extrabold text-muted">{label}</p>
            <div className="mt-4 grid w-full gap-2">
              <Link to={`/shop?ages=${band}`} className="rounded-full bg-surface py-2.5 text-sm font-extrabold text-primary shadow-card hover:bg-primary hover:text-on-primary">Toys & games</Link>
              <Link to={`/books?ages=${band}`} className="text-sm font-extrabold text-primary hover:underline">Books</Link>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

const PROMISES = [
  { Icon: Truck, title: "Follow every order", text: "Track your parcel, and manage cancellations, returns and replacements from My orders.", tone: "bg-sky-soft" },
  { Icon: ShieldCheck, title: "Clear rules before you pay", text: "Each item shows its cancellation fee and what you can return or replace.", tone: "bg-mint-soft" },
  { Icon: UserCircle, title: "Grown-ups in charge", text: "Accounts are for adults. Signing up never asks for your child's name, age or photo.", tone: "bg-grape-soft" },
];

export default function HomePage() {
  const { status } = useAuth();
  const { hash, key } = useLocation();
  const info = useData(() => storeApi.shop());
  const featured = useData(() => storeApi.products({ limit: "8" }));
  const bundles = useData(() => storeApi.bundles());
  const reads = useData(() => storeApi.books({ sort: "recommended", limit: "4" }));

  // The router doesn't scroll to #sections by itself.
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView();
  }, [hash, key]);

  const shop = info && !info.failed ? info : null;
  useSeo(homeSeo({ shop }));
  const list = bundles?.bundles || [];
  const picks = featured && reads ? heroPicks(featured.products || [], reads.books || []) : null;

  return (
    <div className="-mb-16 pb-16">
      <Hero picks={picks} info={shop} />
      <Categories types={featured?.filters?.types || []} />
      <ProductShelf />
      {shop && (
        <section className="container-page pt-16">
          <SectionHeading eyebrow="Save more" title="Today's offers" text="Add the code in your cart." action="Go to cart" to="/cart" />
          <ShopOffers info={shop} />
        </section>
      )}
      <BookShelf data={reads} />
      <PrintableShelf />
      <Ages />
      {list.length > 0 && (
        <section className="container-page pt-16">
          <SectionHeading eyebrow="Better together" title="Book bundles" action="See in Books" to="/books?format=bundles" />
          <CardList>{list.slice(0, 3).map((b) => <BundleCard key={b.slug} bundle={b} />)}</CardList>
        </section>
      )}
      <section className="container-page pt-16">
        <SectionHeading eyebrow="Good to know" title="Questions parents ask" action="All questions" to="/faq" />
        <div className="max-w-3xl"><Faq items={homeFaq(shop)} /></div>
      </section>
      <section className="container-page pt-16">
        <ul className="grid gap-4 md:grid-cols-3">
          {PROMISES.map(({ Icon, title, text, tone }) => (
            <li key={title} className={`rounded-3xl p-6 ${tone}`}>
              <span className="grid h-14 w-14 place-items-center rounded-2xl bg-surface text-primary shadow-card"><Icon size={30} weight="duotone" aria-hidden="true" /></span>
              <h3 className="mt-4 text-xl font-semibold">{title}</h3>
              <p className="mt-1 text-muted">{text}</p>
            </li>
          ))}
        </ul>
        {status === "guest" && (
          <div className="mt-5 flex flex-wrap items-center justify-between gap-4 rounded-3xl bg-primary px-6 py-7 text-on-primary sm:px-10">
            <div>
              <h2 className="text-2xl font-bold">Keep every order in one place</h2>
              <p className="mt-1 text-on-primary/85">Create a parent account to follow your orders, returns and refunds.</p>
            </div>
            <Button to="/signup" variant="sun" size="lg">Create account</Button>
          </div>
        )}
      </section>
    </div>
  );
}
