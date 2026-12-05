/*
  A toy or game on a shelf: a big square picture on one calm background (swipe, or hover on a computer,
  to see the next picture), the age, a line about what is in the box, the price and one button.
  Everything shown is the product's own data.
*/
import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Package } from "@phosphor-icons/react";

import { ageText } from "../../api/store.js";
import { rupees } from "../../lib/money.js";
import { humanize } from "../../lib/text.js";
import SmartImage from "../store/SmartImage.jsx";
import { RatingLine } from "../store/Stars.jsx";
import Button from "../ui/Button.jsx";
import AddToCart from "./AddToCart.jsx";

export default function ProductCard({ product, eager }) {
  const to = `/shop/${product.slug}`;
  const pictures = product.pictures?.length ? product.pictures : product.cover ? [product.cover] : [];
  const strip = useRef(null);
  const [at, setAt] = useState(0);
  const age = ageText(product);
  const inBox = product.boxContents?.length ? `In the box: ${product.boxContents.slice(0, 2).join(" · ")}` : "";

  const show = (i) => strip.current?.scrollTo({ left: i * strip.current.clientWidth, behavior: "smooth" });
  // On a computer the next picture shows while the pointer is over the card.
  const hover = (i) => () => { if (pictures.length > 1 && window.matchMedia("(hover: hover)").matches) show(i); };

  return (
    <li onMouseEnter={hover(1)} onMouseLeave={hover(0)} className="group flex min-w-0 flex-col overflow-hidden rounded-3xl border border-line bg-surface shadow-card transition duration-200 hover:-translate-y-1 hover:shadow-soft">
      <div className="relative bg-surface-2">
        <div ref={strip} onScroll={(e) => setAt(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))} className="no-scrollbar flex aspect-square snap-x snap-mandatory overflow-x-auto">
          {pictures.length ? pictures.map((p, i) => (
            <Link key={p.url} to={to} tabIndex={i === 0 ? 0 : -1} aria-label={i === 0 ? product.title : undefined} aria-hidden={i === 0 ? undefined : "true"} className="relative block w-full shrink-0 snap-center">
              <SmartImage image={p} eager={eager && i === 0} sizes="(max-width: 639px) 46vw, (max-width: 1199px) 30vw, 300px" className="absolute inset-0 h-full w-full object-contain p-3 sm:p-4" />
            </Link>
          )) : <Link to={to} className="grid w-full shrink-0 place-items-center text-primary"><Package size={56} weight="duotone" aria-hidden="true" /></Link>}
        </div>
        <span className="pointer-events-none absolute left-2.5 top-2.5 flex flex-col items-start gap-1.5">
          {age && <span className="rounded-full bg-surface px-2.5 py-1 text-[0.7rem] font-extrabold leading-none shadow-card">{age}</span>}
          {product.badge && <span className="rounded-full bg-primary px-2.5 py-1 text-[0.7rem] font-extrabold uppercase leading-none tracking-wide text-on-primary">{product.badge}</span>}
        </span>
        {product.discountPercent > 0 && <span className="pointer-events-none absolute right-2.5 top-2.5 rounded-full bg-sale px-2 py-1 text-xs font-extrabold leading-none text-on-cta">−{product.discountPercent}%</span>}
        {pictures.length > 1 && (
          <span className="absolute inset-x-0 bottom-2 flex justify-center gap-1.5">
            {pictures.map((p, i) => (
              <button key={p.url} type="button" onClick={() => show(i)} aria-label={`Show picture ${i + 1} of ${product.title}`} aria-current={i === at}
                className="grid h-6 w-6 place-items-center"><span className={`h-2 w-2 rounded-full ${i === at ? "bg-primary" : "bg-ink/25"}`} /></button>
            ))}
          </span>
        )}
      </div>

      <div className="flex flex-1 flex-col p-3 sm:p-4">
        <p className="text-xs font-extrabold uppercase tracking-wide text-muted">{humanize(product.productType)}</p>
        <h3 className="mt-0.5 line-clamp-2 text-base font-semibold leading-snug sm:text-lg"><Link to={to} className="hover:text-primary">{product.title}</Link></h3>
        {inBox && <p className="mt-1 line-clamp-2 text-sm text-muted">{inBox}</p>}
        {product.rating?.count > 0 && <div className="mt-1"><RatingLine rating={product.rating} /></div>}
        <p className="mt-2 flex flex-wrap items-baseline gap-x-2">
          <span className="font-display text-2xl font-bold">{rupees(product.pricePaise)}</span>
          {product.discountPercent > 0 && <s className="text-sm text-muted"><span className="sr-only">MRP </span>{rupees(product.mrpPaise)}</s>}
        </p>
        {product.availability === "few_left" && <p className="text-xs font-extrabold text-sale">Only a few left</p>}
        <div className="mt-auto pt-3">
          {product.canBuy
            ? <AddToCart kind="product" slug={product.slug} title={product.title} max={product.maxPerOrder} size="sm" />
            : <Button to={to} variant="outline" size="sm" block>{product.availability === "out_of_stock" ? "Sold out · View" : "View"}</Button>}
        </div>
      </div>
    </li>
  );
}
