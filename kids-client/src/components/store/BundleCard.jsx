/* A set of printed books: their covers fanned out, what's inside, what you save, and one button for the cart. */
import { Link } from "react-router-dom";
import { CheckCircle, Package } from "@phosphor-icons/react";

import { rupees } from "../../lib/money.js";
import AddToCart from "../shop/AddToCart.jsx";
import Button from "../ui/Button.jsx";
import SmartImage from "./SmartImage.jsx";

const SHOWN = 3;

/* The bundle's own picture; without one, the covers of its books side by side. */
function Picture({ bundle }) {
  if (bundle.cover) return <SmartImage image={bundle.cover} sizes="(max-width: 640px) 92vw, 320px" className="absolute inset-0 h-full w-full object-contain p-4" />;
  if (!bundle.covers?.length) return <span className="absolute inset-0 grid place-items-center"><Package size={72} weight="duotone" className="text-primary" aria-hidden="true" /></span>;
  const middle = (bundle.covers.length - 1) / 2;
  return (
    <ul aria-hidden="true" className="absolute inset-0 flex items-center justify-center px-6">
      {bundle.covers.map((cover, i) => (
        <li key={cover.url} className="-mx-4 aspect-[3/4] w-[34%] max-w-36 overflow-hidden rounded-xl border-[3px] border-surface bg-surface shadow-soft" style={{ transform: `rotate(${(i - middle) * 7}deg) translateY(${Math.abs(i - middle) * 8}px)`, zIndex: i }}>
          <img src={cover.url} alt="" loading="lazy" className="h-full w-full object-cover" />
        </li>
      ))}
    </ul>
  );
}

export const CardList = ({ children, className = "", ...props }) => <ul className={`grid gap-5 md:grid-cols-2 xl:grid-cols-3 ${className}`} {...props}>{children}</ul>;

export default function BundleCard({ bundle }) {
  const to = `/bundles/${bundle.slug}`;
  const more = bundle.bookCount - SHOWN;
  return (
    <li className="flex flex-col overflow-hidden rounded-3xl border border-line bg-surface shadow-card transition hover:-translate-y-1 hover:shadow-soft">
      <Link to={to} tabIndex={-1} aria-hidden="true" className="relative block aspect-[16/10] bg-sun-soft">
        <Picture bundle={bundle} />
        <span className="absolute left-3 top-3 rounded-full bg-primary px-3 py-1 text-xs font-extrabold text-on-primary">Bundle of {bundle.bookCount} books</span>
        {bundle.discountPercent > 0 && <span className="absolute right-3 top-3 rounded-full bg-sale px-2.5 py-1 text-xs font-extrabold text-on-cta">−{bundle.discountPercent}%</span>}
      </Link>
      <div className="flex flex-1 flex-col p-5">
        <h3 className="text-xl font-semibold leading-snug"><Link to={to} className="hover:text-primary">{bundle.title}</Link></h3>
        {bundle.subtitle && <p className="mt-0.5 text-sm text-muted">{bundle.subtitle}</p>}
        <ul className="mt-3 space-y-1.5">
          {bundle.bookTitles.slice(0, SHOWN).map((title) => (
            <li key={title} className="flex gap-2 text-sm font-bold"><CheckCircle size={18} weight="fill" className="shrink-0 text-success" aria-hidden="true" /> <span className="min-w-0 truncate">{title}</span></li>
          ))}
          {more > 0 && <li className="pl-[1.625rem] text-sm text-muted">+ {more} more</li>}
        </ul>
        <div className="mt-auto pt-4">
          <p className="flex flex-wrap items-baseline gap-x-2">
            <span className="font-display text-3xl font-bold">{rupees(bundle.pricePaise)}</span>
            {bundle.savingsPaise > 0 && <s className="text-muted">{rupees(bundle.separatePaise)}</s>}
          </p>
          {bundle.savingsPaise > 0 && <p className="text-sm font-extrabold text-success">You save {rupees(bundle.savingsPaise)}</p>}
          <div className="mt-3 grid grid-cols-[auto_1fr] items-start gap-2">
            <Button to={to} variant="outline" size="sm">Details</Button>
            {bundle.canBuy
              ? <AddToCart kind="bundle" slug={bundle.slug} title={bundle.title} max={bundle.maxPerOrder} size="sm" />
              : <Button type="button" variant="outline" size="sm" block disabled>{bundle.soldOut ? "Sold out" : "Not on sale now"}</Button>}
          </div>
        </div>
      </div>
    </li>
  );
}
