import { useEffect, useState } from "react";
import { PuzzlePiece, Tag, Truck } from "@phosphor-icons/react";

import { storeApi } from "../../api/store.js";
import ProductCard from "../../components/shop/ProductCard.jsx";
import Catalog, { useCatalog } from "../../components/store/Catalog.jsx";
import { rupees } from "../../lib/money.js";
import { humanize } from "../../lib/text.js";
import { AGES, KINDS } from "../home/content.js";
import { shopSeo } from "../../seo/head.js";
import { useSeo } from "../../seo/useSeo.js";

const SORTS = [["recommended", "Recommended"], ["newest", "Newest"], ["rating", "Top rated"], ["price_low", "Price: low to high"], ["price_high", "Price: high to low"]];

/* One slim line about delivery and offers; the full coupons live on the home page and in the cart. */
function OfferStrip({ info }) {
  if (!info) return null;
  const free = info.delivery.freeAbovePaise;
  const codes = info.offers.map((o) => o.code);
  if (!(free > 0) && !codes.length) return null;
  return (
    <p className="mb-5 flex flex-wrap items-center gap-x-6 gap-y-1 rounded-2xl bg-mint-soft px-4 py-3 text-sm font-extrabold">
      {free > 0 && <span className="flex items-center gap-2"><Truck size={20} weight="duotone" className="text-cta" aria-hidden="true" /> Free delivery above {rupees(free)}</span>}
      {codes.length > 0 && <span className="flex items-center gap-2"><Tag size={20} weight="duotone" className="text-primary" aria-hidden="true" /> Coupons in your cart: {codes.join(", ")}</span>}
    </p>
  );
}

/* Flash cards, games, puzzles, toys and kits. */
export default function ShopPage() {
  const catalog = useCatalog(storeApi.products);
  const [info, setInfo] = useState(null);
  useEffect(() => { storeApi.shop().then(setInfo, () => {}); }, []);
  useSeo(shopSeo({ products: catalog.result?.products || [] }));
  const filters = catalog.result?.filters || { types: [], categories: [] };

  return (
    <Catalog
      title="Toys & games" text="Flash cards, games, puzzles and kits that teach through play." tone="sun" Icon={PuzzlePiece}
      noun="item" placeholder="Search toys and games" catalog={catalog} sorts={SORTS}
      before={<OfferStrip info={info} />}
      groups={[
        { name: "type", title: "Kind", options: filters.types.map((t) => [t, KINDS[t]?.label || humanize(t)]) },
        { name: "ages", title: "Age", options: AGES.map((a) => [a.band, `${a.range} years`]) },
        { name: "category", title: "Category", options: filters.categories.map((c) => [c, c]) },
      ]}
      items={catalog.result?.products || []}
      renderItem={(p, i) => <ProductCard key={p.slug} product={p} eager={i < 4} />}
    />
  );
}
