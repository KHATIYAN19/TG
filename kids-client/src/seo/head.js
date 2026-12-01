/*
  What each public page tells search, answer and AI engines: title, description, canonical address, share card
  and schema.org data. The browser (useSeo.js) and the server (api/render.js) both build it from here.
  Only facts from the store go in: no rating without real ratings, no claim the page doesn't show.
*/
import { PRODUCT, SUPPORT_EMAIL } from "../config/product.js";
import { policyPath, POLICIES } from "../pages/legal/content.js";
import { bookFaq, homeFaq, productFaq, siteFaq } from "./faq.js";

const SITE = PRODUCT.url;
export const abs = (path = "/") => `${SITE}${path}`;
export const DEFAULT_IMAGE = abs("/og-image.png");
export const HOME_TITLE = `${PRODUCT.name} | Books, printable worksheets, games and toys for kids`;
export const HOME_DESCRIPTION = "Online store in India for children's books, printable PDF books, activity sets, flash cards, games and toys. For parents and guardians. No account needed.";

/* Pictures in the database have links that expire. This address stays the same and forwards to a fresh one. */
export const imageUrl = (kind, slug) => abs(`/seo-image/${kind}/${slug}`);

/* One line, cut at a word. */
export const clip = (text, max = 160) => {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  return `${cut.slice(0, cut.lastIndexOf(" ") > max / 2 ? cut.lastIndexOf(" ") : cut.length).replace(/[,;:.\s]+$/, "")}…`;
};
const branded = (title) => (title.toLowerCase().includes(PRODUCT.name) ? title : `${title} | ${PRODUCT.name}`);

/* ---------- schema.org ---------- */
const ORG_ID = abs("/#organization");
const organization = {
  "@type": "Organization", "@id": ORG_ID, name: PRODUCT.name, url: abs("/"),
  logo: abs("/icon-512.png"), description: PRODUCT.tagline, email: SUPPORT_EMAIL,
  contactPoint: { "@type": "ContactPoint", contactType: "customer support", email: SUPPORT_EMAIL, areaServed: "IN" },
};
const website = { "@type": "WebSite", "@id": abs("/#website"), name: PRODUCT.name, url: abs("/"), publisher: { "@id": ORG_ID }, inLanguage: "en-IN" };

const crumbs = (items) => ({
  "@type": "BreadcrumbList",
  itemListElement: [["Home", "/"], ...items].map(([name, path], i) => ({ "@type": "ListItem", position: i + 1, name, item: abs(path) })),
});
const faqPage = (list) => list.length && {
  "@type": "FAQPage",
  mainEntity: list.map(({ q, a }) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })),
};
const itemList = (name, items) => items.length && {
  "@type": "ItemList", name,
  itemListElement: items.map((x, i) => ({ "@type": "ListItem", position: i + 1, name: x.title, url: abs(x.path) })),
};

const AVAILABILITY = { in_stock: "InStock", few_left: "LimitedAvailability", backorder: "BackOrder", out_of_stock: "OutOfStock" };
const offer = (url, paise, availability, name) => ({
  "@type": "Offer", url, priceCurrency: "INR", price: (paise / 100).toFixed(2), itemCondition: "https://schema.org/NewCondition",
  seller: { "@id": ORG_ID }, ...(name ? { name } : {}), ...(availability ? { availability: `https://schema.org/${availability}` } : {}),
});
/* "Sold out" is only said when it is; when ordering is closed for another reason, nothing is claimed. */
const stockOf = (availability, canBuy) => (availability === "out_of_stock" ? "OutOfStock" : canBuy ? AVAILABILITY[availability] || "InStock" : null);
const rating = (r) => (r?.count > 0 && r.average > 0 ? { aggregateRating: { "@type": "AggregateRating", ratingValue: r.average, ratingCount: r.count, bestRating: 5, worstRating: 1 } } : {});
const audience = ({ ageMin, ageMax }) => (ageMin !== null && ageMax !== null ? { audience: { "@type": "PeopleAudience", suggestedMinAge: ageMin, suggestedMaxAge: ageMax }, typicalAgeRange: `${ageMin}-${ageMax}` } : {});
const compact = (object) => Object.fromEntries(Object.entries(object).filter(([, v]) => v !== null && v !== undefined && v !== "" && v !== false && !(Array.isArray(v) && !v.length)));

/* ---------- one builder per page ---------- */
const page = ({ path, title, description, image = DEFAULT_IMAGE, imageAlt, type = "website", graph = [], noindex = false }) => ({
  path, title, description: clip(description), image, imageAlt: imageAlt || `${PRODUCT.name} logo`, type, noindex,
  jsonld: noindex ? null : { "@context": "https://schema.org", "@graph": graph.filter(Boolean) },
});

export const listingOf = (kind) => (x) => ({ title: x.title, path: kind === "book" ? `/books/${x.slug}` : kind === "bundle" ? `/bundles/${x.slug}` : `/shop/${x.slug}` });

export const homeSeo = ({ shop } = {}) => page({
  path: "/", title: HOME_TITLE, description: HOME_DESCRIPTION,
  graph: [organization, website, faqPage(homeFaq(shop))],
});

export const booksSeo = ({ books = [], bundles = [] } = {}) => page({
  path: "/books", title: branded("Kids' books and printable PDF books"),
  description: "Printed books delivered in India and printable PDF books to download and print today, with age guidance and clear prices. Book bundles cost less than buying one by one.",
  graph: [organization, crumbs([["Books", "/books"]]), itemList("Children's books", [...bundles.map(listingOf("bundle")), ...books.map(listingOf("book"))])],
});

export const shopSeo = ({ products = [] } = {}) => page({
  path: "/shop", title: branded("Toys, games and flash cards for kids"),
  description: "Flash cards, board games, puzzles, learning kits and toys that teach through play. See ages, what's in the box and the return rules before you pay.",
  graph: [organization, crumbs([["Toys & games", "/shop"]]), itemList("Toys and games", products.map(listingOf("product")))],
});

export const bookSeo = (book) => {
  const path = `/books/${book.slug}`;
  const url = abs(path);
  const { physical: p, digital: d } = book;
  const description = book.seo.metaDescription || book.shortDescription || book.description || `${book.title}, a children's book.`;
  const image = book.images?.length ? imageUrl("book", book.slug) : DEFAULT_IMAGE;
  const binding = p?.binding === "hardcover" ? "Hardcover" : p?.binding === "paperback" ? "Paperback" : null;
  const offers = [
    p && offer(url, p.pricePaise, stockOf(p.availability, p.canBuy), "Printed book"),
    d && offer(url, d.pricePaise, d.canBuy ? "InStock" : null, "Printable download"),
  ].filter(Boolean);
  return page({
    path, title: branded(book.seo.metaTitle || book.title), description, image, imageAlt: `Cover of ${book.title}`, type: "product",
    graph: [
      organization,
      crumbs([["Books", "/books"], [book.title, path]]),
      compact({
        "@type": offers.length ? ["Product", "Book"] : "Book", "@id": `${url}#book`, name: book.title, url, image,
        description: clip(book.description || description, 1000), category: book.categories.join(", "), sku: book.slug,
        brand: book.publisher ? { "@type": "Brand", name: book.publisher } : null,
        author: book.authors.map((name) => ({ "@type": name.toLowerCase() === PRODUCT.name ? "Organization" : "Person", name })),
        illustrator: book.illustrators.map((name) => ({ "@type": "Person", name })),
        publisher: book.publisher ? { "@type": "Organization", name: book.publisher } : null,
        inLanguage: book.languages, numberOfPages: book.pageCount, isbn: book.isbn13 || book.isbn10,
        bookEdition: book.edition, datePublished: book.publicationDate ? String(book.publicationDate).slice(0, 10) : null,
        bookFormat: p && binding ? `https://schema.org/${binding}` : !p && d ? "https://schema.org/EBook" : null,
        ...audience(book), ...rating(book.rating), offers,
      }),
      faqPage(bookFaq(book)),
    ],
  });
};

export const productSeo = (product) => {
  const path = `/shop/${product.slug}`;
  const url = abs(path);
  const description = product.seo.metaDescription || product.shortDescription || product.description || product.title;
  const image = product.images?.length ? imageUrl("product", product.slug) : DEFAULT_IMAGE;
  return page({
    path, title: branded(product.seo.metaTitle || product.title), description, image, imageAlt: product.title, type: "product",
    graph: [
      organization,
      crumbs([["Toys & games", "/shop"], [product.title, path]]),
      compact({
        "@type": "Product", "@id": `${url}#product`, name: product.title, url, image, sku: product.slug,
        description: clip(product.description || description, 1000), category: product.categories.join(", "),
        brand: product.brand ? { "@type": "Brand", name: product.brand } : null,
        material: product.material, countryOfOrigin: product.countryOfOrigin,
        ...audience(product), ...rating(product.rating),
        offers: offer(url, product.pricePaise, stockOf(product.availability, product.canBuy)),
      }),
      faqPage(productFaq(product)),
    ],
  });
};

export const bundleSeo = (bundle) => {
  const path = `/bundles/${bundle.slug}`;
  const url = abs(path);
  const image = bundle.cover ? imageUrl("bundle", bundle.slug) : DEFAULT_IMAGE;
  const description = bundle.summary || `${bundle.title}: ${bundle.bookCount} ${bundle.format === "digital" ? "printable" : "printed"} books in one set.`;
  return page({
    path, title: branded(`${bundle.title}: ${bundle.bookCount}-book bundle`), description, image, imageAlt: bundle.title, type: "product",
    graph: [
      organization,
      crumbs([["Books", "/books"], [bundle.title, path]]),
      { "@type": "Product", "@id": `${url}#bundle`, name: bundle.title, url, image, sku: bundle.slug, description: clip(bundle.description || description, 1000), offers: offer(url, bundle.pricePaise, bundle.soldOut ? "OutOfStock" : bundle.canBuy ? "InStock" : null) },
      itemList(`Books in ${bundle.title}`, bundle.books.filter((b) => b.soldAlone).map(listingOf("book"))),
    ],
  });
};

export const policySeo = (slug) => {
  const policy = POLICIES.find((p) => p.slug === slug);
  const path = policyPath(slug);
  return page({
    path, title: branded(policy.title), description: `${policy.summary} ${policy.highlights[0]}`,
    graph: [organization, crumbs([[policy.title, path]]), { "@type": slug === "contact" ? "ContactPage" : "WebPage", name: policy.title, url: abs(path), description: policy.summary, publisher: { "@id": ORG_ID } }],
  });
};

export const faqSeo = ({ shop } = {}) => page({
  path: "/faq", title: branded("Help and frequently asked questions"),
  description: "Answers about printable books, delivery in India, payment, cancellations, returns, refunds and contacting us.",
  graph: [organization, crumbs([["Help & FAQs", "/faq"]]), faqPage(siteFaq(shop).flatMap(([, list]) => list))],
});

export const notFoundSeo = () => page({ path: null, title: branded("Page not found"), description: HOME_DESCRIPTION, noindex: true });

/* The tags for a page, as [tag, attributes]. One list, so the server and the browser can't drift apart. */
export const headTags = (seo) => {
  const url = seo.path === null ? null : abs(seo.path);
  const meta = (key, name, content) => ["meta", { [key]: name, content }];
  return [
    meta("name", "description", seo.description),
    meta("name", "robots", seo.noindex ? "noindex, follow" : "index, follow, max-image-preview:large, max-snippet:-1"),
    url && !seo.noindex && ["link", { rel: "canonical", href: url }],
    meta("property", "og:type", seo.type),
    meta("property", "og:site_name", PRODUCT.name),
    meta("property", "og:locale", "en_IN"),
    meta("property", "og:title", seo.title),
    meta("property", "og:description", seo.description),
    url && meta("property", "og:url", url),
    meta("property", "og:image", seo.image),
    meta("property", "og:image:alt", seo.imageAlt),
    meta("name", "twitter:card", "summary_large_image"),
    meta("name", "twitter:title", seo.title),
    meta("name", "twitter:description", seo.description),
    meta("name", "twitter:image", seo.image),
  ].filter(Boolean);
};

/* Text inside <script> must never be able to close it, whatever a listing says. */
export const jsonText = (value) => JSON.stringify(value).replace(/</g, "\\u003c");
