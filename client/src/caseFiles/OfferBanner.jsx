import { Link } from "react-router-dom";
import { rupees } from "./content";
import { offerTitle } from "./pricing";

export default function OfferBanner({ offer, slugs = [] }) {
  const title = offerTitle(offer, rupees);
  if (!title) return null;
  return (
    <aside className="cf-offer">
      <div>
        <strong>{title}</strong>
        <span>
          {offer.type === "free" ? `Add ${offer.size} to your cart and the cheapest one comes off at checkout.` : "The discount comes off at checkout."}
          {offer.repeat ? ` Applies to every ${offer.size} you add.` : " Once per order."}
        </span>
      </div>
      <Link className="cf-btn" to={`/cases/checkout${slugs.length ? `?cases=${slugs.join(",")}` : ""}`}>
        Choose your cases
      </Link>
    </aside>
  );
}
