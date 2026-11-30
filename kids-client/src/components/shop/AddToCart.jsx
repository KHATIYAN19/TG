import { Link } from "react-router-dom";
import { CheckCircle, Minus, Plus, ShoppingBag, Trash } from "@phosphor-icons/react";

import { cart, useInCart } from "../../lib/cart.js";
import Button from "../ui/Button.jsx";

/*
  "Add to cart", which turns into a − 2 + control once the item is in the cart, so a card never grows
  a second and third button. `quantity` is how many the first tap adds.
*/
export default function AddToCart({ kind, slug, title, quantity = 1, max = Infinity, size = "md", label = "Add to cart", showCartLink = false, compact = false }) {
  const inCart = useInCart(kind, slug);
  const item = { kind, slug };

  if (!inCart) {
    return (
      <Button type="button" variant="buy" size={size} block aria-label={`Add ${title} to cart`} onClick={() => cart.add(item, Math.min(quantity, max))}>
        <ShoppingBag size={size === "lg" ? 22 : 18} weight="fill" aria-hidden="true" /> {label}
      </Button>
    );
  }
  const tall = size === "lg" ? "h-14" : size === "md" ? "h-12" : "h-10";
  // Only one can ever be bought (a printable book): no counter, just "it's in" and a way out.
  if (max === 1) {
    return (
      <div className="space-y-2">
        <div role="group" aria-label={`${title} in your cart`} className={`flex w-full items-center justify-between overflow-hidden rounded-full bg-cta pl-4 text-on-cta ${tall}`}>
          <span aria-live="polite" className="flex items-center gap-2 whitespace-nowrap font-display font-semibold"><CheckCircle size={18} weight="fill" aria-hidden="true" /> In cart</span>
          <button type="button" className="grid h-full w-12 place-items-center hover:bg-cta-hover" aria-label={`Remove ${title} from cart`} onClick={() => cart.remove(item)}><Trash size={16} weight="bold" aria-hidden="true" /></button>
        </div>
        {showCartLink && <Button to="/cart" variant="outline" size={size === "lg" ? "md" : "sm"} block>View cart and checkout</Button>}
        {!showCartLink && !compact && <Link to="/cart" className="block text-center text-sm font-extrabold text-primary hover:underline">View cart</Link>}
      </div>
    );
  }
  const step = "grid h-full w-11 place-items-center hover:bg-cta-hover disabled:opacity-40";
  return (
    <div className="space-y-2">
      <div role="group" aria-label={`${title} in your cart`} className={`flex w-full items-center justify-between overflow-hidden rounded-full bg-cta text-on-cta ${tall}`}>
        <button type="button" className={step} aria-label={inCart > 1 ? "One less" : "Remove from cart"} onClick={() => cart.setQuantity(item, inCart - 1)}>
          {inCart > 1 ? <Minus size={16} weight="bold" aria-hidden="true" /> : <Trash size={16} weight="bold" aria-hidden="true" />}
        </button>
        <span aria-live="polite" className="whitespace-nowrap font-display font-semibold">{inCart} in cart</span>
        <button type="button" className={step} aria-label="One more" disabled={inCart >= max} onClick={() => cart.add(item, 1)}><Plus size={16} weight="bold" aria-hidden="true" /></button>
      </div>
      {showCartLink && <Button to="/cart" variant="outline" size={size === "lg" ? "md" : "sm"} block>View cart and checkout</Button>}
      {!showCartLink && !compact && <Link to="/cart" className="block text-center text-sm font-extrabold text-primary hover:underline">View cart</Link>}
    </div>
  );
}
