/* A shelf is asked for as soon as a finger or pointer reaches its link, so it is often there on arrival. */
import { storeApi } from "../../api/store.js";

const SHELF = { "/books": storeApi.shelf, "/shop": storeApi.products };

export const prefetchOn = (to) => {
  if (!SHELF[to]) return {};
  const warm = () => { SHELF[to]({}).catch(() => {}); }; // a failure shows on the page itself
  return { onPointerEnter: warm, onPointerDown: warm, onFocus: warm };
};
