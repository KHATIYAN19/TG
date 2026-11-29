import { ageText } from "../../api/store.js";
import { humanize } from "../../lib/text.js";
import Tile from "../store/Tile.jsx";
import Button from "../ui/Button.jsx";
import AddToCart from "./AddToCart.jsx";

export default function ProductCard({ product, eager }) {
  const to = `/shop/${product.slug}`;
  return (
    <Tile
      to={to} title={product.title} image={product.cover} eager={eager} rating={product.rating}
      kicker={[humanize(product.productType), ageText(product)].filter(Boolean).join(" · ")}
      badge={product.badge} flag={product.isNewArrival ? "New" : ""}
      price={product.pricePaise} mrp={product.mrpPaise} discount={product.discountPercent}
      note={product.availability === "few_left" ? "Only a few left" : ""}
    >
      {product.canBuy
        ? <AddToCart kind="product" slug={product.slug} title={product.title} max={product.maxPerOrder} size="sm" />
        : <Button to={to} variant="outline" size="sm" block>{product.availability === "out_of_stock" ? "Sold out · View" : "View"}</Button>}
    </Tile>
  );
}
