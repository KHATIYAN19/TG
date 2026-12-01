/* The top of the books page: what's here, one big search, and the four shelves to switch between. */
import { BookOpen, Books, Package, Printer, Star } from "@phosphor-icons/react";

import { Crumbs } from "../ui/PageHero.jsx";
import { SearchField } from "./Catalog.jsx";

/* [value in the address, short name (phones), full name, icon] */
export const SHELVES = [
  ["", "All", "All books", Books],
  ["bundles", "Bundles", "Bundles", Package],
  ["digital", "Printable", "Printable books", Printer],
  ["physical", "Printed", "Printed books", BookOpen],
];

/* Four equal parts, so every choice is on screen even on the narrowest phone. */
function ShelfSwitch({ value, onChange }) {
  return (
    <div role="group" aria-label="Kind of book" className="relative mx-auto -mt-8 grid w-[calc(100%-1rem)] max-w-3xl grid-cols-4 gap-0.5 min-[360px]:gap-1 rounded-3xl border border-line bg-surface p-1.5 shadow-soft sm:-mt-9 sm:rounded-full">
      {SHELVES.map(([id, short, label, Icon]) => {
        const on = value === id;
        return (
          <button key={id || "all"} type="button" aria-pressed={on} aria-label={label} onClick={() => onChange(id)}
            className={`flex min-h-14 min-w-0 flex-col items-center justify-center gap-1 rounded-2xl font-display text-[0.72rem] min-[360px]:text-[0.8rem] font-semibold leading-none transition sm:min-h-12 sm:flex-row sm:gap-2 sm:rounded-full sm:text-base ${on ? "bg-primary text-on-primary shadow-card" : "text-ink hover:bg-grape-soft"}`}>
            <Icon size={22} weight={on ? "fill" : "duotone"} className="shrink-0" aria-hidden="true" />
            <span className="max-w-full truncate sm:hidden">{short}</span>
            <span className="hidden max-w-full truncate sm:inline">{label}</span>
          </button>
        );
      })}
    </div>
  );
}

export default function BooksHero({ catalog, shelf, onShelf }) {
  return (
    <header className="container-page pt-3 sm:pt-5">
      <div className="hidden sm:block"><Crumbs items={[["Books"]]} /></div>
      <div className="relative overflow-hidden rounded-[1.75rem] bg-gradient-to-br from-sky-soft via-grape-soft to-sun-soft px-4 pb-14 pt-6 text-center sm:rounded-[2.5rem] sm:px-10 sm:pb-16 sm:pt-10">
        <span aria-hidden="true" className="float absolute -left-10 -top-10 h-32 w-32 rounded-full bg-sun opacity-30" />
        <span aria-hidden="true" className="float-late absolute -bottom-12 -right-8 h-36 w-36 rounded-full bg-coral opacity-25" />
        <span aria-hidden="true" className="float absolute left-[8%] top-1/3 hidden -rotate-12 rounded-2xl bg-surface p-3 text-primary shadow-card lg:block"><BookOpen size={40} weight="duotone" /></span>
        <span aria-hidden="true" className="float-late absolute right-[8%] top-1/4 hidden rotate-12 rounded-2xl bg-surface p-3 text-primary shadow-card lg:block"><Star size={40} weight="duotone" /></span>
        <div className="relative">
          <h1 className="text-3xl font-bold leading-tight sm:text-5xl">Books they'll love</h1>
          <p className="mx-auto mt-2 max-w-xl text-sm text-muted sm:text-lg">Printed books delivered to your door, and printable books to download and print today.</p>
          <div className="mx-auto mt-4 max-w-2xl sm:mt-6">
            <SearchField catalog={catalog} placeholder="Search books or authors" large />
          </div>
        </div>
      </div>
      <ShelfSwitch value={shelf} onChange={onShelf} />
    </header>
  );
}
