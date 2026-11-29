import { Link } from "react-router-dom";

import { PRODUCT } from "../../config/product.js";
import Wordmark from "../brand/Wordmark.jsx";

export default function Logo({ onDark }) {
  return (
    <Link to="/" className="flex min-h-11 w-fit shrink-0 items-center rounded-xl" aria-label={`${PRODUCT.name} home`}>
      <Wordmark onDark={onDark} title={PRODUCT.name} className="h-8 sm:h-9" />
    </Link>
  );
}
