/* On a book's page: the sets this book is part of, with every book in them and what the set saves. */
import { Link } from "react-router-dom";
import { BookOpen, Printer } from "@phosphor-icons/react";

import { rupees } from "../../lib/money.js";
import { SectionHeading } from "../ui/PageHero.jsx";
import BundleAction from "./BundleAction.jsx";

const SHOWN = 6;

/* The format being looked at comes first; otherwise the shop's own order stays. */
export const bundlesFor = (bundles, format) => [...bundles].sort((a, b) => (b.format === format) - (a.format === format));

function Offer({ bundle, current }) {
  const printed = bundle.format === "physical";
  const Icon = printed ? BookOpen : Printer;
  const to = `/bundles/${bundle.slug}`;
  const more = bundle.items.length - SHOWN;
  return (
    <li className="flex flex-col gap-4 rounded-3xl border-2 border-line bg-surface p-4 shadow-card sm:p-5">
      <div>
        <p className="flex flex-wrap gap-2 text-xs font-extrabold uppercase tracking-wide">
          <span className={`flex items-center gap-1 rounded-full px-3 py-1 ${printed ? "bg-sky-soft" : "bg-grape-soft"}`}><Icon size={14} weight="bold" aria-hidden="true" /> {printed ? "Printed set" : "Printable set"} · {bundle.bookCount} books</span>
          {bundle.badge && <span className="rounded-full bg-sun px-3 py-1 text-on-accent">{bundle.badge}</span>}
        </p>
        <h3 className="mt-2 text-xl font-semibold leading-snug"><Link to={to} className="hover:text-primary">{bundle.title}</Link></h3>
      </div>

      <ul className="grid grid-cols-3 gap-3 sm:grid-cols-6 md:grid-cols-3 xl:grid-cols-6">
        {bundle.items.slice(0, SHOWN).map((item, i) => {
          const here = item.slug === current;
          const picture = (
            <span className={`grid aspect-[3/4] place-items-center overflow-hidden rounded-xl bg-surface-2 ${here ? "ring-[3px] ring-primary" : "border border-line"}`}>
              {item.cover
                ? <img src={item.cover.url} srcSet={item.cover.srcset || undefined} sizes="120px" alt="" loading="lazy" className="h-full w-full object-cover" />
                : <BookOpen size={28} weight="duotone" className="text-muted" aria-hidden="true" />}
            </span>
          );
          const name = <span className="mt-1 line-clamp-2 break-words text-xs font-bold leading-tight">{item.title}</span>;
          return (
            <li key={`${item.title}-${i}`}>
              {item.slug && !here
                ? <Link to={`/books/${item.slug}${printed ? "" : "?format=printable"}`} className="block hover:text-primary">{picture}{name}</Link>
                : <div>{picture}{name}</div>}
              {here && <span className="mt-0.5 block text-xs font-extrabold text-primary">This book</span>}
            </li>
          );
        })}
      </ul>
      {more > 0 && <Link to={to} className="link text-sm">+ {more} more in this set</Link>}

      <div className="mt-auto space-y-3 border-t border-line pt-3">
        <div>
          <p className="flex flex-wrap items-baseline gap-x-2">
            <span className="font-display text-3xl font-bold">{rupees(bundle.pricePaise)}</span>
            {bundle.savingsPaise > 0 && <s className="text-muted">{rupees(bundle.separatePaise)}</s>}
            {bundle.discountPercent > 0 && <span className="rounded-full bg-sale px-2.5 py-0.5 text-xs font-extrabold text-on-cta">{bundle.discountPercent}% off</span>}
          </p>
          {bundle.savingsPaise > 0 && <p className="text-sm font-extrabold text-success">You save {rupees(bundle.savingsPaise)} on the set</p>}
        </div>
        <BundleAction bundle={bundle} />
      </div>
    </li>
  );
}

export default function BundleOffers({ bundles, format, current }) {
  if (!bundles?.length) return null;
  return (
    <section id="book-bundles" aria-label="Bundles with this book" className="mt-12 scroll-mt-24">
      <SectionHeading eyebrow="Better together" title="Get this book in a set" text="One price for several books, including this one." />
      <ul className="grid gap-5 md:grid-cols-2">{bundlesFor(bundles, format).map((b) => <Offer key={b.slug} bundle={b} current={current} />)}</ul>
    </section>
  );
}
