import { Link } from "react-router-dom";
import { Minus, Plus, ShoppingBag, Trash } from "@phosphor-icons/react";

import { cart, useCartLimit, useInCart } from "../../lib/cart.js";
import Button from "../ui/Button.jsx";

/*
  "Add to cart", which turns into a − 2 + control once the item is in the cart (or "Remove from cart" when
  only one can be bought), so a card never grows a second and third button. `quantity` is how many the first tap adds.
  `max` is the most this page was told can be had; what the cart has learnt since then wins if it is lower.
*/
export default function AddToCart({ kind, slug, title, quantity = 1, max = Infinity, size = "md", label = "Add to cart", showCartLink = false, compact = false }) {
  const inCart = useInCart(kind, slug);
  const limit = useCartLimit(kind, slug);
  const item = { kind, slug };
  const cap = inCart ? Math.min(max, limit ?? Infinity) : max;
  const soldOut = cap <= 0;

  if (!inCart) {
    if (soldOut) return <Button type="button" variant="outline" size={size} block disabled>Sold out</Button>;
    return (
      <Button type="button" variant="buy" size={size} block aria-label={`Add ${title} to cart`} onClick={() => cart.add(item, quantity, max)}>
        <ShoppingBag size={size === "lg" ? 22 : 18} weight="fill" aria-hidden="true" /> {label}
      </Button>
    );
  }
  const cartLink = (
    <>
      {showCartLink && <Button to="/cart" variant="outline" size={size === "lg" ? "md" : "sm"} block>View cart and checkout</Button>}
      {!showCartLink && !compact && <Link to="/cart" className="block text-center text-sm font-extrabold text-primary hover:underline">View cart</Link>}
    </>
  );
  // Only one can ever be bought (a printable book): no counter, just a plain way to take it out.
  if (kind === "printable") {
    return (
      <div className="space-y-2">
        <Button type="button" variant="outline" size={size} block aria-label={`Remove ${title} from cart`} onClick={() => cart.remove(item)}>
          <Trash size={size === "lg" ? 22 : 18} weight="bold" aria-hidden="true" /> Remove from cart
        </Button>
        {cartLink}
      </div>
    );
  }
  const tall = size === "lg" ? "h-14" : size === "md" ? "h-12" : "h-10";
  const step = `grid h-full w-11 place-items-center disabled:cursor-not-allowed disabled:opacity-40 ${soldOut ? "" : "enabled:hover:bg-cta-hover"}`;
  const removeStep = "grid h-full w-11 place-items-center text-danger hover:bg-danger-soft";
  return (
    <div className="space-y-2">
      <div role="group" aria-label={`${title} in your cart`} className={`flex w-full items-center justify-between overflow-hidden rounded-full ${soldOut ? "border border-line bg-surface-2 text-muted" : "bg-cta text-on-cta"} ${tall}`}>
        <button type="button" className={soldOut ? removeStep : step} aria-label={inCart > 1 && !soldOut ? "One less" : "Remove from cart"} onClick={() => (soldOut ? cart.remove(item) : cart.setQuantity(item, inCart - 1))}>
          {inCart > 1 && !soldOut ? <Minus size={16} weight="bold" aria-hidden="true" /> : <Trash size={16} weight="bold" aria-hidden="true" />}
        </button>
        <span aria-live="polite" className="whitespace-nowrap font-display font-semibold">{soldOut ? 0 : inCart} in cart</span>
        <button type="button" className={step} aria-label="One more" disabled={inCart >= cap} onClick={() => cart.add(item, 1, max)}><Plus size={16} weight="bold" aria-hidden="true" /></button>
      </div>
      {!compact && (soldOut || inCart >= cap) && <p role="status" className={`text-center text-xs font-extrabold ${soldOut ? "text-danger" : "text-muted"}`}>{soldOut ? "Sold out" : `Maximum reached: ${cap}`}</p>}
      {cartLink}
    </div>
  );
}
