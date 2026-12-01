import { Link } from "react-router-dom";
import { Printer } from "@phosphor-icons/react";

import { ageText } from "../../api/store.js";
import { rupees } from "../../lib/money.js";
import AddToCart from "../shop/AddToCart.jsx";
import Button from "../ui/Button.jsx";
import Tile from "./Tile.jsx";

/*
  A book on a shelf. It shows the printed copy, unless only a printable one is sold or the shopper is
  looking at printable books; then it takes the printable look. Either goes in the cart like any toy.
*/
export default function BookTile({ book, eager, format }) {
  const printable = Boolean(book.digital) && (format === "digital" || !book.physical);
  const to = `/books/${book.slug}${printable ? "?format=printable" : ""}`;
  const shown = printable ? book.digital : book.physical;
  return (
    <Tile
      to={to} title={book.title} image={book.cover} eager={eager} rating={book.rating} printable={printable}
      kicker={[printable ? "Printable book · PDF" : "Printed book", ageText(book)].filter(Boolean).join(" · ")}
      badge={book.badge} flag={printable ? "Printable" : book.isNewArrival ? "New" : ""}
      price={shown?.pricePaise} mrp={shown?.mrpPaise} discount={shown?.discountPercent}
      note={!printable && shown?.availability === "few_left" ? "Only a few left" : ""}
    >
      {shown?.canBuy
        ? <AddToCart kind={printable ? "printable" : "book"} slug={book.slug} title={book.title} max={printable ? 1 : shown.maxPerOrder} size="sm" />
        : <Button to={to} variant="outline" size="sm" block>{shown?.availability === "out_of_stock" ? "Sold out · View" : "View book"}</Button>}
      {!printable && book.digital?.canBuy && (
        <Link to={`/books/${book.slug}?format=printable`} className="mt-2 flex min-h-9 items-center justify-center gap-1.5 rounded-full bg-grape-soft px-3 text-center text-xs font-extrabold text-primary hover:underline">
          <Printer size={15} weight="duotone" aria-hidden="true" /> Printable {book.digital.isFree ? "free" : rupees(book.digital.pricePaise)}
        </Link>
      )}
    </Tile>
  );
}
