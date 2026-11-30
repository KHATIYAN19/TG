/* Keeps the <head> right as the shopper moves around. Pass null while the page is still loading. */
import { useEffect } from "react";

import { headTags, HOME_DESCRIPTION, HOME_TITLE, jsonText } from "./head.js";

const MARK = "data-seo";
const clear = () => document.head.querySelectorAll(`[${MARK}]`).forEach((el) => el.remove());

const add = (tag, attributes) => {
  const el = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) el.setAttribute(name, value);
  el.setAttribute(MARK, "");
  document.head.appendChild(el);
  return el;
};

const apply = (seo) => {
  clear(); // also removes what the server (or index.html) put there
  document.title = seo.title;
  for (const [tag, attributes] of headTags(seo)) add(tag, attributes);
  if (seo.jsonld) add("script", { type: "application/ld+json" }).textContent = jsonText(seo.jsonld);
};

export function useSeo(seo) {
  const key = seo ? JSON.stringify(seo) : "";
  useEffect(() => {
    if (!key) return undefined;
    apply(JSON.parse(key));
    // Leaving: nothing of this page may stay behind on the next one.
    return () => {
      clear();
      document.title = HOME_TITLE;
      add("meta", { name: "description", content: HOME_DESCRIPTION });
    };
  }, [key]);
}

/* Cart, checkout, account and search pages: never listed. */
export function useNoIndex(active = true) {
  useEffect(() => {
    if (!active) return undefined;
    document.head.querySelectorAll('meta[name="robots"]').forEach((el) => el.remove());
    const el = add("meta", { name: "robots", content: "noindex, follow" });
    return () => el.remove();
  }, [active]);
}
