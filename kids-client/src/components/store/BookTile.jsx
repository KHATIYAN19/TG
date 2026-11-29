import { ageText } from "../../api/store.js";
import AddToCart from "../shop/AddToCart.jsx";
import Button from "../ui/Button.jsx";
import Tile from "./Tile.jsx";

/* A printed book on a shelf. It goes in the cart like any toy. */
export default function BookTile({ book, eager }) {
  const to = `/books/${book.slug}`;
  const printed = book.physical;
  return (
    <Tile
      to={to} title={book.title} image={book.cover} eager={eager} rating={book.rating}
      kicker={["Printed book", ageText(book)].filter(Boolean).join(" · ")}
      badge={book.badge} flag={book.isNewArrival ? "New" : ""}
      price={printed?.pricePaise} mrp={printed?.mrpPaise} discount={printed?.discountPercent}
      note={printed?.availability === "few_left" ? "Only a few left" : ""}
    >
      {printed?.canBuy
        ? <AddToCart kind="book" slug={book.slug} title={book.title} size="sm" />
        : <Button to={to} variant="outline" size="sm" block>{printed?.availability === "out_of_stock" ? "Sold out · View" : "View book"}</Button>}
    </Tile>
  );
}
