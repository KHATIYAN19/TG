/* The two ways to buy a set (a printed one goes in the cart, a printable one is paid for at once), plus "View set". */
import { LockSimple } from "@phosphor-icons/react";

import { checkoutPath } from "../../lib/orderKeys.js";
import AddToCart from "../shop/AddToCart.jsx";
import Button from "../ui/Button.jsx";

export function BuyBundle({ bundle, size = "sm", compact = false }) {
  if (!bundle.canBuy) return <Button type="button" variant="outline" size={size} block disabled>{bundle.soldOut ? "Sold out" : "Not on sale now"}</Button>;
  if (bundle.format === "digital") {
    return <Button to={checkoutPath("bundle", bundle.slug)} variant="buy" size={size} block><LockSimple size={size === "lg" ? 20 : 16} weight="fill" aria-hidden="true" /> Buy the set</Button>;
  }
  return <AddToCart compact={compact} showCartLink={size === "lg"} kind="bundle" slug={bundle.slug} title={bundle.title} max={bundle.maxPerOrder} size={size} />;
}

export default function BundleAction({ bundle }) {
  return (
    <div className="grid grid-cols-[auto_1fr] items-start gap-2">
      <Button to={`/bundles/${bundle.slug}`} variant="outline" size="sm">View set</Button>
      <BuyBundle bundle={bundle} />
    </div>
  );
}
