/* A set on the same shelf as the books: the same card, marked as a bundle, with what it saves. */
import { rupees } from "../../lib/money.js";
import { BuyBundle } from "./BundleAction.jsx";
import Tile from "./Tile.jsx";

export default function BundleTile({ bundle, eager }) {
  const printable = bundle.format === "digital";
  return (
    <Tile
      to={`/bundles/${bundle.slug}`} title={bundle.title} image={bundle.cover || bundle.covers?.[0]} eager={eager}
      kicker={`${printable ? "Printable" : "Printed"} set · ${bundle.bookCount} books`}
      badge={bundle.badge} flag="Bundle"
      price={bundle.pricePaise} mrp={bundle.separatePaise} discount={bundle.discountPercent}
      note={bundle.savingsPaise > 0 ? `You save ${rupees(bundle.savingsPaise)}` : ""}
    >
      <BuyBundle bundle={bundle} />
    </Tile>
  );
}
