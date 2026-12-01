/*
  The one card for everything on a shelf: toys, games and books look and line up the same.
  Picture on top, then name, rating, price, and one main action pinned to the bottom.
*/
import { Link } from "react-router-dom";
import { Package } from "@phosphor-icons/react";

import { rupees } from "../../lib/money.js";
import PrintableArt from "./PrintableArt.jsx";
import SmartImage from "./SmartImage.jsx";
import { RatingLine } from "./Stars.jsx";

const BG = ["bg-sky-soft", "bg-sun-soft", "bg-mint-soft", "bg-coral-soft", "bg-grape-soft"];
const tint = (text) => BG[[...text].reduce((t, c) => t + c.charCodeAt(0), 0) % BG.length];

/*
  How wide the picture really is on screen. It sits whole inside a 4:3 box, so a tall cover fills only part
  of the card; asking for the card's width would download about four times the pixels needed.
*/
const sizesFor = (image) => {
  const share = image.width && image.height ? Math.min(1, (0.75 * image.width) / image.height) : 1;
  return `(max-width: 639px) ${Math.round(92 * share)}vw, (max-width: 1199px) ${Math.round(46 * share)}vw, ${Math.round(340 * share)}px`;
};

export default function Tile({ to, title, image, kicker, badge, flag, rating, price, mrp, discount, priceNote, note, eager, printable, children }) {
  return (
    <li className="group flex min-w-0 flex-col overflow-hidden rounded-3xl border border-line bg-surface shadow-card transition duration-200 hover:-translate-y-1 hover:shadow-soft">
      <Link to={to} tabIndex={-1} aria-hidden="true" className={`relative block aspect-[4/3] overflow-hidden ${printable ? "bg-gradient-to-br from-grape-soft via-sun-soft to-mint-soft" : tint(title)}`}>
        {printable
          ? <span className="grid h-full place-items-center p-5"><PrintableArt image={image} eager={eager} sizes="180px" className="h-full" /></span>
          : image
          ? <SmartImage image={image} eager={eager} sizes={sizesFor(image)} className="h-full w-full object-contain p-3 transition duration-300 group-hover:scale-[1.04] sm:p-4" />
          : <span className="grid h-full place-items-center text-primary"><Package size={56} weight="duotone" /></span>}
        <span className="absolute left-2.5 top-2.5 flex flex-col items-start gap-1.5">
          {badge && <span className="rounded-full bg-primary px-2.5 py-1 text-[0.7rem] font-extrabold uppercase leading-none tracking-wide text-on-primary">{badge}</span>}
          {flag && <span className="rounded-full bg-sun px-2.5 py-1 text-[0.7rem] font-extrabold uppercase leading-none tracking-wide text-on-accent">{flag}</span>}
        </span>
        {discount > 0 && <span className="absolute right-2.5 top-2.5 rounded-full bg-sale px-2 py-1 text-xs font-extrabold leading-none text-on-cta">−{discount}%</span>}
      </Link>

      <div className="flex flex-1 flex-col p-4">
        {kicker && <p className="line-clamp-2 text-xs font-extrabold uppercase leading-[1.3] tracking-wide text-muted">{kicker}</p>}
        <h3 className="mt-1 line-clamp-2 text-lg font-semibold leading-[1.3] sm:min-h-[2.6em]">
          <Link to={to} className="hover:text-primary">{title}</Link>
        </h3>
        <div className="mt-1.5 flex min-h-6 items-center">
          {/* The space is kept without ratings too, so prices line up across the shelf. */}
          <RatingLine rating={rating} />
        </div>
        {price !== undefined && (
          <p className="mt-2 flex flex-wrap items-baseline gap-x-2">
            <span className="font-display text-2xl font-bold">{price === 0 ? "Free" : rupees(price)}</span>
            {discount > 0 && <s className="text-sm text-muted"><span className="sr-only">MRP </span>{rupees(mrp)}</s>}
            {priceNote && <span className="text-xs font-bold text-muted">{priceNote}</span>}
          </p>
        )}
        {note && <p className="mt-0.5 text-xs font-extrabold text-sale">{note}</p>}
        <div className="mt-auto pt-3">{children}</div>
      </div>
    </li>
  );
}

export const TileSkeletons = ({ count = 4 }) =>
  Array.from({ length: count }, (_, i) => (
    <li key={i} aria-hidden="true" className="overflow-hidden rounded-3xl border border-line bg-surface">
      <div className="aspect-[4/3] animate-pulse bg-surface-2" />
      <div className="space-y-3 p-4"><div className="h-4 w-3/4 animate-pulse rounded bg-surface-2" /><div className="h-4 w-1/2 animate-pulse rounded bg-surface-2" /><div className="h-10 animate-pulse rounded-full bg-surface-2" /></div>
    </li>
  ));
