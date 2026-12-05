import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { ArrowRight, Books, CheckCircle, ShieldCheck, Star, Truck, UserCircle } from "@phosphor-icons/react";

import { storeApi } from "../../api/store.js";
import { useAuth } from "../../auth/AuthContext.jsx";
import ShopOffers from "../../components/shop/Offers.jsx";
import ProductCard from "../../components/shop/ProductCard.jsx";
import BundleCard, { CardList } from "../../components/store/BundleCard.jsx";
import SmartImage from "../../components/store/SmartImage.jsx";
import { TileSkeletons } from "../../components/store/Tile.jsx";
import Button from "../../components/ui/Button.jsx";
import { SectionHeading } from "../../components/ui/PageHero.jsx";
import AddToCart from "../../components/shop/AddToCart.jsx";
import { rupees } from "../../lib/money.js";
import { ageText } from "../../api/store.js";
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

/* One of the four cards as the server sends it. A book with only a printable copy opens on that. */
const heroCard = (c) => ({
  key: `${c.type}-${c.slug}`, title: c.title, cover: c.cover, book: c.type === "book",
  to: c.type === "toy" ? `/shop/${c.slug}` : `/books/${c.slug}${c.printable ? "?format=printable" : ""}`,
  price: c.pricePaise === null ? "" : c.pricePaise === 0 ? "Free" : rupees(c.pricePaise),
});

/* Real things from the store as the hero picture: big, with the whole name and the price. null = still loading. */
function Showcase({ picks }) {
  const single = picks?.length === 1;
  return (
    <ul aria-label="From the store" className={`mx-auto grid w-full gap-3 sm:gap-4 ${single ? "max-w-xs grid-cols-1" : "max-w-lg grid-cols-2"}`}>
      {(picks || [null, null, null, null]).map((p, i) => (
        <li key={p?.key || i} className="rise min-w-0" style={{ animationDelay: `${i * 70}ms` }}>
          {p ? (
            <Link to={p.to} className="group block overflow-hidden rounded-3xl border-4 border-surface bg-surface shadow-soft transition duration-200 hover:-translate-y-1">
              <span className={`relative block aspect-square ${p.book ? "bg-sky-soft" : "bg-sun-soft"}`}>
                <SmartImage image={p.cover} eager sizes="(max-width: 640px) 46vw, 270px" className="absolute inset-0 h-full w-full object-contain p-2 transition duration-300 group-hover:scale-[1.03]" />
              </span>
              <span className="block px-3 py-2.5">
                <span className="line-clamp-2 min-h-[2.6em] text-sm font-extrabold leading-snug sm:text-base">{p.title}</span>
                <span className="mt-0.5 block font-display text-lg font-bold text-cta">{p.price}</span>
              </span>
            </Link>
          ) : <div className="aspect-[4/5] animate-pulse rounded-3xl bg-surface/70" />}
        </li>
      ))}
    </ul>
  );
}

/* "puzzles, toys and printable books": only what the store really has. */
const listOf = (items) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);

function Hero({ picks, info, kinds }) {
  const free = info?.delivery.freeAbovePaise;
  // With nothing to show, the words take the whole width instead of leaving half the hero blank.
  const wordsOnly = picks?.length === 0;
  return (
    <section className="overflow-hidden bg-gradient-to-br from-grape-soft via-bg to-sun-soft">
      <div className={`container-page grid items-center gap-8 py-8 sm:py-12 lg:py-16 ${wordsOnly ? "" : "lg:grid-cols-[0.9fr_1.1fr]"}`}>
        <div className={`text-center ${wordsOnly ? "" : "lg:text-left"}`}>
          <p className="inline-flex items-center gap-2 rounded-full bg-surface px-4 py-2 text-sm font-extrabold text-primary shadow-card">
            <Star size={16} weight="fill" className="text-sun" aria-hidden="true" /> For ages 0–12
          </p>
          <h1 className="mt-5 text-[2.6rem] font-bold leading-[1.05] sm:text-6xl">
            Play, read and <span className="text-primary">grow</span> <span className="text-cta">together</span>
          </h1>
          {kinds.length > 0 && <p className={`mx-auto mt-5 max-w-xl text-lg text-muted ${wordsOnly ? "" : "lg:mx-0"}`}>{`${listOf(kinds)[0].toUpperCase()}${listOf(kinds).slice(1)}.`} Put them in one cart and pay once.</p>}
          <div className={`mt-7 flex flex-wrap justify-center gap-3 ${wordsOnly ? "" : "lg:justify-start"}`}>
            <Button to="/shop" variant="buy" size="lg">Toys & games <ArrowRight size={20} weight="bold" aria-hidden="true" /></Button>
            <Button to="/books" variant="outline" size="lg"><Books size={22} weight="duotone" aria-hidden="true" /> Books</Button>
          </div>
          <ul className={`mt-7 flex flex-wrap justify-center gap-x-6 gap-y-2 text-sm font-extrabold ${wordsOnly ? "" : "lg:justify-start"}`}>
            {[free > 0 ? `Free delivery above ${rupees(free)}` : "Delivery across India", "No account needed", "Secure payment"].map((t) => (
              <li key={t} className="flex items-center gap-1.5"><CheckCircle size={18} weight="fill" className="text-cta" aria-hidden="true" /> {t}</li>
            ))}
          </ul>
        </div>
        {!wordsOnly && <Showcase picks={picks} />}
      </div>
    </section>
  );
}

/* One tile per kind of toy the store has, pictured by a real product of that kind, and one for books. Empty kinds don't appear. */
function Categories({ products, types, bookCover, hasBooks }) {
  const coverOf = (t) => products.find((p) => p.productType === t && p.cover)?.cover;
  const tiles = [
    ...types.map((t) => ({ to: `/shop?type=${t}`, image: coverOf(t), ...(KINDS[t] || KINDS.other) })),
    ...(hasBooks ? [{ to: "/books", label: "Books", Icon: Books, tone: "bg-mint-soft", image: bookCover }] : []),
  ];
  if (!tiles.length) return null;
  return (
    <section className="container-page pt-10 sm:pt-12">
      <SectionHeading eyebrow="Explore" title="Shop by category" />
      <ul className="grid grid-cols-2 gap-3 sm:gap-4 min-[900px]:grid-cols-[repeat(auto-fit,minmax(0,1fr))] max-[899px]:[&>li:last-child:nth-child(odd)]:col-span-2">
        {tiles.map(({ to, label, Icon, tone, image }) => (
          <li key={to} className="rise min-w-0">
            <Link to={to} className={`group flex h-full flex-col overflow-hidden rounded-3xl transition duration-200 hover:-translate-y-1 hover:shadow-soft ${tone}`}>
              <span className="relative grid aspect-[4/3] place-items-center">
                {image
                  ? <SmartImage image={image} sizes="(max-width: 899px) 46vw, 260px" className="absolute inset-0 h-full w-full object-contain p-3 transition duration-300 group-hover:scale-[1.04]" />
                  : <span className="grid h-20 w-20 place-items-center rounded-full bg-surface text-primary shadow-card"><Icon size={40} weight="duotone" aria-hidden="true" /></span>}
              </span>
              <span className="mt-auto flex items-center justify-between gap-2 px-4 pb-3.5"><span className="font-display text-lg font-semibold leading-tight">{label}</span><ArrowRight size={18} weight="bold" className="shrink-0 text-primary" aria-hidden="true" /></span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

const SHELVES = [["recommended", "Our picks"], ["newest", "New arrivals"], ["rating", "Top rated"]];

/* `first` is the recommended list the page has already asked for, so it isn't asked for twice. */
function ProductShelf({ first }) {
  const [sort, setSort] = useState("recommended");
  const picked = sort === "recommended";
  const other = useData(() => (picked ? Promise.resolve(null) : storeApi.products({ sort, limit: "8" })), sort);
  const data = picked ? first : other;
  if (data?.failed || (data && !data.products.length)) return null;
  return (
    <section className="container-page pt-16">
      <SectionHeading eyebrow="Learn by playing" title="Toys, games and flash cards" action="See all toys" to="/shop" />
      <div role="group" aria-label="Show" className="no-scrollbar mb-5 flex gap-2 overflow-x-auto">
        {SHELVES.map(([id, label]) => (
          <button key={id} type="button" aria-pressed={sort === id} onClick={() => setSort(id)} className={`min-h-11 shrink-0 rounded-full px-5 font-display font-semibold ${sort === id ? "bg-primary text-on-primary" : "border border-line bg-surface hover:border-primary"}`}>{label}</button>
        ))}
      </div>
      <ul className="tile-grid !max-w-none !grid-cols-2 lg:!grid-cols-4 max-sm:[&>li:nth-child(n+5)]:hidden min-[1200px]:[&>li:nth-child(n+5)]:hidden">{data ? data.products.map((p, i) => <ProductCard key={p.slug} product={p} eager={i < 4} />) : <TileSkeletons count={4} />}</ul>
    </section>
  );
}

/* Each book once: the cover, three real inside pages (tap one to see it), the price and a way to buy. */
function PeekCard({ book }) {
  const { pictures, sampleUrl } = book.showcase;
  const [index, setIndex] = useState(pictures.length > 1 ? 1 : 0); // opens on the first inside page; the cover is the first thumbnail
  const to = `/books/${book.slug}?format=printable`;
  const shown = pictures[index];
  const data = book.digital;
  return (
    <li className="rise flex min-w-0 flex-col overflow-hidden rounded-3xl border border-line bg-surface shadow-card transition duration-200 hover:-translate-y-1 hover:shadow-soft">
      <Link to={to} aria-label={`${book.title}, see all details`} className="block aspect-[4/5] bg-gradient-to-br from-grape-soft via-sun-soft to-mint-soft">
        <SmartImage image={shown} sizes="(max-width: 639px) 46vw, 270px" className="h-full w-full object-contain p-2" />
      </Link>
      {pictures.length > 1 && (
        <ul aria-label={`Pictures of ${book.title}`} className="grid grid-cols-4 gap-1.5 px-2.5 pt-2.5">
          {pictures.map((p, i) => (
            <li key={p.url}>
              <button type="button" onClick={() => setIndex(i)} aria-pressed={i === index} aria-label={i === 0 ? `Front cover of ${book.title}` : `Page ${i} inside ${book.title}`}
                className={`block aspect-[4/5] w-full overflow-hidden rounded-lg border-2 ${i === index ? "border-primary" : "border-line"}`}>
                <SmartImage image={p} sizes="64px" className="h-full w-full object-cover" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-1 flex-col p-3 sm:p-4">
        <h3 className="line-clamp-2 min-h-[2.6em] text-base font-semibold leading-snug sm:text-lg"><Link to={to} className="hover:text-primary">{book.title}</Link></h3>
        <p className="text-xs font-bold text-muted">{[ageText(book), book.showcase.pageCount && `${book.showcase.pageCount} pages`].filter(Boolean).join(" · ")}</p>
        {data && (
          <p className="mt-1 flex flex-wrap items-baseline gap-x-2">
            <span className="font-display text-xl font-bold">{data.pricePaise === 0 ? "Free" : rupees(data.pricePaise)}</span>
            {data.discountPercent > 0 && <s className="text-sm text-muted"><span className="sr-only">MRP </span>{rupees(data.mrpPaise)}</s>}
          </p>
        )}
        <div className="mt-auto space-y-2 pt-3">
          {data?.canBuy && <AddToCart kind="printable" slug={book.slug} title={book.title} max={1} size="sm" compact />}
          {sampleUrl && <a href={sampleUrl} target="_blank" rel="noopener noreferrer" className="flex min-h-11 items-center justify-center rounded-full text-sm font-extrabold text-primary hover:underline">Free sample</a>}
        </div>
      </div>
    </li>
  );
}

/* Printable books with their real pages. Printed books without real photos are left out here. */
function BookShelf({ data }) {
  const books = (data?.items || []).filter((x) => x.type === "book" && x.digital && x.showcase?.pictures.length).slice(0, 4);
  if (!books.length) return null;
  return (
    <section className="container-page pt-14 sm:pt-16">
      <SectionHeading eyebrow="Look inside first" title="Printable books, real pages" text="Download the PDF and print at home. See the pages before you buy." action="All books" to="/books" />
      <ul className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">{books.map((b) => <PeekCard key={b.slug} book={b} />)}</ul>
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
  { Icon: Truck, title: "Follow every order", text: "Track your parcel and see every order in My orders.", tone: "bg-sky-soft" },
  { Icon: ShieldCheck, title: "Clear rules before you pay", text: "Each item shows its price, delivery time and rules before you pay.", tone: "bg-mint-soft" },
  { Icon: UserCircle, title: "Grown-ups in charge", text: "Accounts are for adults. Signing up never asks for your child's name, age or photo.", tone: "bg-grape-soft" },
];

export default function HomePage() {
  const { status } = useAuth();
  const { hash, key } = useLocation();
  // Asked for first: it is what the visitor sees first.
  const hero = useData(() => storeApi.hero());
  const info = useData(() => storeApi.shop());
  const featured = useData(() => storeApi.products({ limit: "8" }));
  const bundles = useData(() => storeApi.bundles());
  const reads = useData(() => storeApi.showcase({ sort: "recommended", limit: "12" }));

  // The router doesn't scroll to #sections by itself.
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView();
  }, [hash, key]);

  const shop = info && !info.failed ? info : null;
  useSeo(homeSeo({ shop }));
  const list = bundles?.bundles || [];
  const picks = hero ? (hero.cards || []).map(heroCard) : null;
  const products = featured?.products || [];
  const types = featured?.filters?.types || [];
  const readBooks = (reads?.items || []).filter((x) => x.type === "book");
  const printable = readBooks.filter((b) => b.digital && b.showcase?.pictures.length);
  // Only what the store really has, named from its own data.
  const kinds = [...types.map((t) => (KINDS[t]?.label || t).toLowerCase()), ...(printable.length ? ["printable books"] : [])];

  return (
    <div className="-mb-16 pb-16">
      <Hero picks={picks} info={shop} kinds={kinds} />
      <Categories products={products} types={types} hasBooks={readBooks.length > 0} bookCover={printable[0]?.cover || readBooks[0]?.cover} />
      <ProductShelf first={featured} />
      {list.length > 0 && (
        <section className="container-page pt-14 sm:pt-16">
          <SectionHeading eyebrow="Better together" title="Book bundles" action="See in Books" to="/books?format=bundles" />
          <CardList>{list.slice(0, 3).map((b) => <BundleCard key={b.slug} bundle={b} />)}</CardList>
        </section>
      )}
      <BookShelf data={reads} />
      {shop && (
        <section className="container-page pt-14 sm:pt-16">
          <SectionHeading eyebrow="Save more" title="Today's offers" action="Go to cart" to="/cart" />
          <ShopOffers info={shop} compact />
        </section>
      )}
      <Ages />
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
              <p className="mt-1 text-on-primary/85">Create a parent account to follow your orders in one place.</p>
            </div>
            <Button to="/signup" state={{ from: "/" }} variant="sun" size="lg">Create account</Button>
          </div>
        )}
      </section>
    </div>
  );
}
