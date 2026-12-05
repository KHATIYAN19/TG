/*
  One wide row for a book: a big viewer on the left (the front cover first), four thumbnails under it
  (cover and three inside pages), the facts and the buying buttons on the right. A thumbnail changes the
  viewer in place, with no navigation; the viewer opens the picture big for reading.
  Everything shown comes from the book's data; a fact the book doesn't have is simply not shown.
*/
import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowsOutSimple, FileText, Camera } from "@phosphor-icons/react";

import { ageText } from "../../api/store.js";
import { rupees } from "../../lib/money.js";
import AddToCart from "../shop/AddToCart.jsx";
import Button from "../ui/Button.jsx";
import ImageZoom from "./ImageZoom.jsx";
import SmartImage from "./SmartImage.jsx";

/* "Squiggle Garden (Missions 1-5): pencil control" -> "Squiggle Garden": the name, the rest is in the title. */
const shortTopic = (text) => text.split(/\s*[(:]/)[0].trim() || text;

const label = (image, i, total, title) => (i === 0 ? `Front cover of ${title}` : `Page ${i} of ${total - 1} inside ${title}`);

/* The big picture. It opens full screen for reading. */
function Viewer({ shown, label, needsPhotos, illustration, to, eager, onZoom }) {
  return shown ? (
    <button type="button" onClick={onZoom} aria-label={`Open ${label.toLowerCase()} big`}
      className="group relative grid aspect-[19/20] w-full place-items-center overflow-hidden rounded-2xl border border-line bg-surface-2 min-[700px]:aspect-auto min-[700px]:h-full min-[700px]:min-h-[26rem]">
      <SmartImage image={shown} eager={eager} sizes="(max-width: 699px) 92vw, 380px" className="h-full w-full object-contain" />
      {illustration && <span className="absolute inset-x-2 top-2 rounded-xl bg-surface/95 px-3 py-1.5 text-left text-xs font-extrabold shadow-card">Illustration. The actual book may look different.</span>}
      <span aria-hidden="true" className="absolute bottom-2 right-2 grid h-10 w-10 place-items-center rounded-full bg-surface text-primary shadow-card"><ArrowsOutSimple size={20} weight="bold" /></span>
    </button>
  ) : (
    <Link to={to} className="grid aspect-[19/20] w-full place-items-center rounded-2xl border border-dashed border-line bg-surface-2 p-6 text-center">
      <span><Camera size={40} weight="duotone" className="mx-auto text-primary" aria-hidden="true" />
        <span className="mt-2 block font-display font-semibold">{needsPhotos ? "Real photos coming soon" : "No picture yet"}</span></span>
    </Link>
  );
}

/* Cover and three inside pages: each one shows itself in the big picture, no page change. */
function Thumbs({ pictures, index, onPick, title }) {
  if (pictures.length < 2) return null;
  return (
    <ul aria-label="Pictures of this book" className="grid grid-cols-4 gap-2">
      {pictures.map((picture, i) => (
        <li key={picture.url}>
          <button type="button" onClick={() => onPick(i)} aria-pressed={i === index} aria-label={label(picture, i, pictures.length, title)}
            className={`block aspect-[4/5] w-full overflow-hidden rounded-xl border-2 bg-surface-2 ${i === index ? "border-primary" : "border-line hover:border-primary/50"}`}>
            <SmartImage image={picture} sizes="90px" className="h-full w-full object-cover" />
          </button>
        </li>
      ))}
    </ul>
  );
}

export default function BookRow({ book, printable, eager }) {
  const { showcase } = book;
  const data = printable ? book.digital : book.physical;
  const to = `/books/${book.slug}${printable ? "?format=printable" : ""}`;
  const { pictures } = showcase;
  // A printable book opens on its first inside page, so the real pages are what a parent sees first; the cover is the first thumbnail.
  const [index, setIndex] = useState(printable && pictures.length > 1 ? 1 : 0);
  const [zoom, setZoom] = useState(false);
  const shown = pictures[index];
  const facts = [ageText(book), showcase.pageCount && `${showcase.pageCount} pages`, book.languages.join(", ")].filter(Boolean);

  return (
    <li className="group relative grid grid-cols-[minmax(0,1fr)] gap-4 rounded-3xl border border-line bg-surface p-3 shadow-card transition hover:shadow-soft min-[700px]:grid-cols-[minmax(0,380px)_minmax(0,1fr)] min-[700px]:gap-6 min-[700px]:p-5">
      <div className="relative z-10 min-w-0 min-[700px]:h-full">
        <Viewer shown={shown} label={shown ? label(shown, index, pictures.length, book.title) : ""} needsPhotos={showcase.needsPhotos} illustration={showcase.illustration} to={to} eager={eager} onZoom={() => setZoom(true)} />
      </div>
      {zoom && shown && <ImageZoom image={shown} title={label(shown, index, pictures.length, book.title)} onClose={() => setZoom(false)} />}

      <div className="flex min-w-0 flex-col">
        <h2 className="break-words text-2xl font-bold leading-tight"><Link to={to} className="after:absolute after:inset-0 after:rounded-3xl after:content-[''] group-hover:text-primary">{book.title}</Link></h2>
        {facts.length > 0 && <p className="mt-1 font-bold text-muted">{facts.join(" · ")}</p>}
        {showcase.highlights.length > 0 && <p className="mt-2 text-sm">{showcase.highlights[0]}</p>}
        {showcase.topics.length > 0 && (
          <ul aria-label="Topics" className="pointer-events-none mt-3 flex flex-wrap gap-1.5">
            {showcase.topics.map((t) => <li key={t} title={t} className="max-w-full truncate rounded-full bg-sky-soft px-3 py-1 text-xs font-extrabold">{shortTopic(t)}</li>)}
          </ul>
        )}

        <div className="mt-auto pt-4">
          {data && (
            <p className="flex flex-wrap items-baseline gap-x-2">
              <span className="font-display text-3xl font-bold">{data.pricePaise === 0 ? "Free" : rupees(data.pricePaise)}</span>
              {data.discountPercent > 0 && <><s className="text-muted"><span className="sr-only">MRP </span>{rupees(data.mrpPaise)}</s><span className="rounded-full bg-sale px-2 py-0.5 text-xs font-extrabold text-on-cta">−{data.discountPercent}%</span></>}
            </p>
          )}
          <div className="relative z-10 mt-3 grid gap-2 min-[500px]:grid-cols-2">
            {data?.canBuy
              ? <AddToCart kind={printable ? "printable" : "book"} slug={book.slug} title={book.title} max={printable ? 1 : data.maxPerOrder} compact />
              : <Button to={to} variant="outline" block>{data?.availability === "out_of_stock" ? "Sold out · View" : "View book"}</Button>}
            {showcase.sampleUrl && (
              <a href={showcase.sampleUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-12 items-center justify-center gap-2 rounded-full border-2 border-primary/25 px-4 font-display font-semibold text-primary hover:border-primary hover:bg-grape-soft">
                <FileText size={20} weight="duotone" aria-hidden="true" /> Free sample
              </a>
            )}
          </div>
          <div className="relative z-10 mt-3"><Thumbs pictures={pictures} index={index} onPick={setIndex} title={book.title} /></div>
          <Link to={to} className="relative z-10 mt-2 flex min-h-11 items-center text-sm font-extrabold text-primary hover:underline">See all details and pictures →</Link>
        </div>
      </div>
    </li>
  );
}
