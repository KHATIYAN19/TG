/*
  The words of each page as plain HTML, for readers that don't run JavaScript (many AI and share-card bots).
  The app replaces it as soon as it starts, so it must say the same things the app says.
*/
import { SUPPORT_EMAIL } from "../src/config/product.js";
import { ageText } from "../src/lib/ages.js";
import { rupees } from "../src/lib/money.js";
import { POLICIES, policyPath } from "../src/pages/legal/content.js";
import { bookFaq, deliveryText, homeFaq, productFaq, siteFaq } from "../src/seo/faq.js";
import { escape as e } from "./_lib.js";

const when = (value, html) => (value && (!Array.isArray(value) || value.length) ? html : "");
const p = (text) => when(text, `<p>${e(text)}</p>`);
const link = (href, text) => `<a class="link" href="${e(href)}">${e(text)}</a>`;
const ul = (items) => when(items, `<ul class="list-disc space-y-1 pl-5">${items.map((x) => `<li>${x}</li>`).join("")}</ul>`);
const section = (title, body) => when(body, `<section class="space-y-3"><h2 class="text-2xl font-bold">${e(title)}</h2>${body}</section>`);
const facts = (rows) => ul(rows.filter(([, v]) => v).map(([label, v]) => `<strong>${e(label)}:</strong> ${e(v)}`));
const faq = (title, list) => section(title, list.map(({ q, a }) => `<h3 class="font-bold">${e(q)}</h3><p>${e(a)}</p>`).join(""));
const picture = (src, alt) => when(src, `<img src="${e(src)}" alt="${e(alt)}" width="320" height="320" class="h-auto w-80 max-w-full object-contain">`);

const NAV = `<nav aria-label="Main"><ul class="flex flex-wrap gap-4">${[["/", "Home"], ["/shop", "Toys & games"], ["/books", "Books"], ["/faq", "Help & FAQs"]].map(([h, t]) => `<li>${link(h, t)}</li>`).join("")}</ul></nav>`;
const FOOT = `<footer><ul class="flex flex-wrap gap-4 text-sm">${POLICIES.map((x) => `<li>${link(policyPath(x.slug), x.title)}</li>`).join("")}</ul></footer>`;
export const frame = (body) => `<div class="container-page space-y-8 py-6">${NAV}<main class="space-y-8">${body}</main>${FOOT}</div>`;

const bookPrice = (b) => [b.physical && `Printed ${rupees(b.physical.pricePaise)}`, b.digital && `Printable ${b.digital.isFree ? "free" : rupees(b.digital.pricePaise)}`].filter(Boolean).join(", ");
const bookLine = (b) => `${link(`/books/${b.slug}`, b.title)} ${e([ageText(b), bookPrice(b)].filter(Boolean).join(" · "))}. ${e(b.shortDescription)}`;
const productLine = (x) => `${link(`/shop/${x.slug}`, x.title)} ${e([ageText(x), rupees(x.pricePaise)].filter(Boolean).join(" · "))}. ${e(x.shortDescription)}`;
const setName = (b) => (b.format === "digital" ? "printable set" : "printed set");
const bundleLine = (b) => `${link(`/bundles/${b.slug}`, b.title)} ${e(`${b.bookCount}-book ${setName(b)} · ${rupees(b.pricePaise)}`)}. ${e(b.summary)}`;
const shelves = ({ books = [], products = [], bundles = [] }) =>
  section("Books", ul(books.map(bookLine))) + section("Toys, games and flash cards", ul(products.map(productLine))) + section("Book bundles", ul(bundles.map(bundleLine)));

export const homeHtml = ({ shop, books, products }) => frame(
  `<h1 class="text-4xl font-bold">Play, read and grow together</h1>
  <p>thedoodle is an online store in India for children's books, printable books, flash cards, games and toys, bought by parents and other adults.</p>
  ${p(deliveryText(shop))}${shelves({ books, products })}${faq("Questions parents ask", homeFaq(shop))}<p>${link("/faq", "All questions")}</p>`);

export const listHtml = (title, intro, lists) => frame(`<h1 class="text-4xl font-bold">${e(title)}</h1><p>${e(intro)}</p>${shelves(lists)}`);

export const bookHtml = (book, image, related = []) => frame(
  `<article class="space-y-6"><h1 class="text-4xl font-bold">${e(book.title)}</h1>${p(book.subtitle)}
  ${when(book.authors, `<p>By ${e(book.authors.join(", "))}</p>`)}${picture(image, `Cover of ${book.title}`)}${p(book.shortDescription)}${p(bookPrice(book))}
  ${section("About this book", p(book.description) + ul(book.highlights.map(e)))}
  ${section("Inside", ul(book.tableOfContents.map(e)))}
  ${section("Details", facts([["Age", ageText(book)], ["Pages", book.pageCount], ["Language", book.languages.join(", ")], ["Categories", book.categories.join(", ")], ["Publisher", book.publisher], ["ISBN-13", book.isbn13], ["Skills it builds", book.audience.skills.join(", ")]]))}
  ${section("For parents", (book.safety.hasSmallParts ? p("Contains small parts. Choking hazard.") : "") + p(book.safety.warnings) + p(book.safety.contentNotes))}
  ${section("Get this book in a set", ul((book.bundles || []).map(bundleLine)))}
  ${faq("Quick answers", bookFaq(book))}</article>${section("More books", ul(related.map(bookLine)))}`);

export const productHtml = (item, image, related = []) => frame(
  `<article class="space-y-6"><h1 class="text-4xl font-bold">${e(item.title)}</h1>${picture(image, item.title)}${p(item.shortDescription)}<p>${e(rupees(item.pricePaise))}, including taxes</p>
  ${section("About", p(item.description) + ul(item.highlights.map(e)))}
  ${section("What's in the box", ul(item.boxContents.map(e)))}
  ${section("How to use it", p(item.howToUse))}
  ${section("Details", facts([["Age", ageText(item)], ["Brand", item.brand], ["Material", item.material], ["Country of origin", item.countryOfOrigin], ["Maker / packer", item.manufacturer], ...item.specifications.map((s) => [s.name, s.value])]))}
  ${section("For parents", (item.safety.hasSmallParts ? p("Contains small parts. Choking hazard.") : "") + p(item.safety.warnings))}
  ${faq("Quick answers", productFaq(item))}</article>${section("You may also like", ul(related.map(productLine)))}`);

export const bundleHtml = (bundle, image) => frame(
  `<article class="space-y-6"><h1 class="text-4xl font-bold">${e(bundle.title)}</h1>${p(bundle.subtitle)}${picture(image, bundle.title)}<p>${e(`${bundle.bookCount} books in one ${setName(bundle)} for ${rupees(bundle.pricePaise)}`)}</p>
  ${section("About this bundle", p(bundle.description) + ul(bundle.highlights.map(e)))}
  ${section("The books in this bundle", ul(bundle.books.map((b) => (b.soldAlone ? link(`/books/${b.slug}`, b.title) : e(b.title)))))}</article>`);

export const faqHtml = (shop) => frame(`<h1 class="text-4xl font-bold">Help &amp; FAQs</h1>${siteFaq(shop).map(([group, list]) => faq(group, list)).join("")}<p>Email ${e(SUPPORT_EMAIL)}</p>`);

export const policyHtml = (policy, shop) => frame(
  `<article class="space-y-6"><h1 class="text-4xl font-bold">${e(policy.title)}</h1><p>${e(policy.summary)}</p>${section("In short", ul(policy.highlights.map(e)))}
  ${policy.live === "delivery" ? p(deliveryText(shop)) : ""}
  ${policy.sections.map((s) => section(s.title,
    (s.text || []).map(p).join("") + ul((s.points || []).map(e))
    + (s.table ? `<table><thead><tr>${s.table.head.map((h) => `<th>${e(h)}</th>`).join("")}</tr></thead><tbody>${s.table.rows.map((r) => `<tr>${r.map((c) => `<td>${e(c)}</td>`).join("")}</tr>`).join("")}</tbody></table>` : "")
    + (s.after || []).map(p).join(""))).join("")}</article>`);

export const notFoundHtml = () => frame(`<h1 class="text-4xl font-bold">This page wandered off</h1><p>${link("/", "Go home")}</p>`);
