import { Link } from "react-router-dom";

import AddToCart from "../../components/shop/AddToCart.jsx";
import Button from "../../components/ui/Button.jsx";
import { checkoutPath } from "../../lib/orderKeys.js";

/* The printed copy goes in the cart with anything else; ordering it alone stays as a quiet second way. */
export default function BuyPhysical({ book }) {
  if (!book.physical.canBuy) {
    return <Button type="button" variant="outline" size="lg" block disabled>{book.physical.availability === "out_of_stock" ? "Printed book: sold out" : "Printed copies: ordering opens soon"}</Button>;
  }
  return (
    <div className="space-y-2">
      <AddToCart kind="book" slug={book.slug} title={book.title} max={book.physical.maxPerOrder} size="lg" showCartLink />
      <p className="text-center text-sm text-muted">
        No account needed. <Link to={checkoutPath("book", book.slug, "physical")} className="link">Order this book only</Link>
      </p>
    </div>
  );
}
