import { humanize } from "../../lib/text.js";
import { Badge } from "../ui/index.jsx";

const TONES = { published: "green", draft: "amber", archived: "purple", trash: "red", ready: "green", queued: "blue", processing: "blue", uploading: "blue", failed: "red" };
export const StatusPill = ({ status }) => <Badge tone={TONES[status]}>{humanize(status)}</Badge>;

const STOCK = { in_stock: ["In stock", "green"], low_stock: ["Low stock", "amber"], out_of_stock: ["Out of stock", "red"], backorder: ["Backorder", "blue"], not_tracked: ["Not tracked", "gray"] };
export const StockPill = ({ state, count }) =>
  state ? <Badge tone={STOCK[state][1]}>{STOCK[state][0]}{state === "not_tracked" ? "" : `: ${count}`}</Badge> : null;
