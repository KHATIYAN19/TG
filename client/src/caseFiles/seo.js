/*
  SEO, GEO and AEO for Target Trek Cases, in one plain module.
  Used by the React pages (react-helmet) AND by api/cases.js (server-rendered head for crawlers), so a search
  engine and a visitor are told the same thing. No imports from React; only plain data in, plain data out.

  SEO  titles, descriptions, canonical, Open Graph, Twitter cards, breadcrumbs, product and collection schema.
  GEO  India targeting (en-IN, INR, areaServed IN) and facts an AI assistant can quote: who, how long, how much.
  AEO  question-and-answer blocks (FAQPage) that are also shown on the page, written as direct answers.
  Nothing here is invented: every fact comes from the case itself. No ratings or reviews are made up.
*/

export const SITE = "https://www.targettrek.in";
export const SHOP_NAME = "Target Trek Cases";
export const SUPPORT = "supporttargettrek@gmail.com";

/* THE logo of the shop. Change these two lines to change it everywhere (search results, social cards, schema). */
export const SHOP_LOGO = `${SITE}/brand/target-trek-cases-logo-512.png`;
export const SHARE_IMAGE = `${SITE}/brand/target-trek-cases-share.png`; // 1200x630, used when a case has no picture

export const SHOP_URL = `${SITE}/cases`;
export const caseUrl = (slug) => `${SITE}/cases/${slug}`;

/* Words people search for, in the order that matters. Used as the keywords tag and woven into the copy. */
export const SHOP_KEYWORDS = [
  "printable murder mystery game",
  "murder mystery game India",
  "mystery game for couples",
  "detective game download",
  "whodunit PDF",
  "murder mystery party game",
  "family game night India",
  "birthday party game",
  "gift for mystery lovers",
  "digital gift India",
  "date night ideas at home",
  "crime case file game",
  "solve the murder game",
  "escape room at home",
  "Target Trek Cases",
];

const inr = (paise) => `₹${(paise / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const clip = (text = "", max = 160) => {
  const t = String(text).replace(/\s+/g, " ").trim();
  return t.length <= max ? t : `${t.slice(0, max - 1).trim()}…`;
};
const sentence = (t = "") => (/[.!?…]$/.test(t.trim()) ? t.trim() : `${t.trim()}.`);
const orgNode = { "@type": "Organization", "@id": `${SITE}/#organization`, name: "Target Trek", url: SITE };
const shopNode = {
  "@type": "Organization",
  "@id": `${SHOP_URL}#shop`,
  name: SHOP_NAME,
  url: SHOP_URL,
  logo: { "@type": "ImageObject", url: SHOP_LOGO, width: 512, height: 512 },
  image: SHOP_LOGO,
  email: SUPPORT,
  areaServed: { "@type": "Country", name: "India" },
  parentOrganization: orgNode,
  description: "Printable murder mystery games to download. Study the evidence, test the alibis and work out who did it.",
};

const breadcrumbs = (items) => ({
  "@type": "BreadcrumbList",
  itemListElement: items.map(([name, url], i) => ({ "@type": "ListItem", position: i + 1, name, item: url })),
});

const faqNode = (faq) =>
  faq.length
    ? { "@type": "FAQPage", mainEntity: faq.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) }
    : null;

const graph = (...nodes) => ({ "@context": "https://schema.org", "@graph": nodes.filter(Boolean) });

/* ---------------------------------------------------------------- questions people ask (AEO) */
export const SHOP_FAQ = [
  ["What is a printable murder mystery game?", "It is a murder mystery you download as a PDF and print. You get a case file with police reports, witness statements, photographs, chats and records, and your group studies the evidence to work out who did it. There is no host, no app and nothing to assemble."],
  ["How do I play a murder mystery game at home?", "Print the case file, spread the pages on a table and split the reading between players. Compare the statements against the records, find the person whose story does not fit, then agree on who did it, how and why. Only then open the separate hints and solution file."],
  ["How many people can play, and how long does it take?", "Each case page lists its own numbers. Most cases suit two to six players and take about two to four hours, so they work for a couple on a date night as well as a group of friends or a family."],
  ["Is it a good gift?", "Yes. It downloads the moment payment is done, so it works as a last-minute gift for couples, mystery fans, birthdays and festive family evenings. Print it, put it in a folder or an envelope, and hand it over. Nothing is shipped, so there is no waiting."],
  ["Is it suitable for a birthday party or game night?", "Yes. A case is a ready-made game night: no preparation, no host who must stay out of the game. Most cases are for age 16 and above because they deal with crime, so check the age shown on the case before you choose."],
  ["Do I need a printer or an account?", "A printer is best, because laying the pages out side by side is half the fun, and a local print shop works too. No account is needed: your name, email and mobile number are enough."],
  ["How do I receive the case, and is anything shipped?", "Nothing is shipped. You can download straight after payment and a private link is emailed to you. Each case has two PDFs: the case file, and a separate hints and solution file."],
  ["How much does a mystery case cost?", "Prices are in Indian rupees and paid once, with no subscription. They are shown on each case. Pay by UPI, cards or net banking. When the shop has an offer, such as buying three cases and getting one free, it is shown on the page."],
  ["Which mystery should I start with?", "Look at the difficulty on each case: it goes from 1 to 5. Start lower if it is your first time. Every case is a separate story with its own suspects, so you can play them in any order."],
  ["Who do I contact if something goes wrong?", `Email ${SUPPORT} and the team will help.`],
];

/* ---------------------------------------------------------------- the shop home: /cases */
export function listingSeo(cases = []) {
  const n = cases.length;
  const names = cases.slice(0, 4).map((c) => c.title);
  const lowest = n ? Math.min(...cases.map((c) => c.pricePaise).filter((p) => p > 0)) : 0;
  const title = "Printable Murder Mystery Games to Download | Target Trek Cases";
  const description = clip(
    `Download a printable murder mystery in India: ${n ? `${n} case${n > 1 ? "s" : ""} (${names.join(", ")})` : "case files"} with evidence, alibis and a hidden killer. For couples, friends and family${lowest ? `, from ${inr(lowest)}` : ""}. Instant PDF, no shipping.`,
    160
  );
  const list = {
    "@type": "ItemList",
    name: "Printable murder mystery cases",
    numberOfItems: n,
    itemListElement: cases.map((c, i) => ({ "@type": "ListItem", position: i + 1, url: caseUrl(c.slug), name: c.title, ...(c.cover?.url ? { image: c.cover.url } : {}) })),
  };
  return {
    title,
    description,
    keywords: SHOP_KEYWORDS.join(", "),
    canonical: SHOP_URL,
    image: cases[0]?.cover?.url || SHARE_IMAGE,
    imageAlt: "Target Trek Cases: printable murder mystery games",
    type: "website",
    jsonLd: graph(
      shopNode,
      { "@type": "WebSite", "@id": `${SITE}/#website`, url: SITE, name: "Target Trek", inLanguage: "en-IN", publisher: orgNode },
      {
        "@type": "CollectionPage",
        "@id": `${SHOP_URL}#page`,
        url: SHOP_URL,
        name: title,
        description,
        inLanguage: "en-IN",
        isPartOf: { "@id": `${SITE}/#website` },
        about: { "@type": "Thing", name: "Murder mystery games" },
        primaryImageOfPage: cases[0]?.cover?.url,
        mainEntity: list,
      },
      breadcrumbs([["Target Trek", SITE], ["Cases", SHOP_URL]]),
      faqNode(SHOP_FAQ)
    ),
  };
}

/* ---------------------------------------------------------------- one case: /cases/:slug */
export function caseFaq(item) {
  const where = [item.place, item.year].filter(Boolean).join(", ");
  const off = item.mrpPaise > item.pricePaise ? Math.round((1 - item.pricePaise / item.mrpPaise) * 100) : 0;
  const files = (item.fileTitles || []).length ? item.fileTitles.join(" and ") : "the case file and a separate hints and solution file";
  const out = [
    [`What is ${item.title}?`, `${item.title} is a printable murder mystery case${item.caseNumber ? ` (case ${item.caseNumber})` : ""}${where ? ` set at ${where}` : ""}. ${sentence(item.tagline || "")} You download the evidence, study it and decide who did it.`.replace(/\s+/g, " ")],
  ];
  if (item.players || item.duration) out.push([`How many people can play ${item.title}, and how long does it take?`, `${item.title} is for ${item.players ? `${item.players} players` : "a small group"}${item.duration ? ` and takes about ${item.duration}` : ""}${item.age ? `, for ages ${item.age}` : ""}.`]);
  if (item.levelName) out.push([`How hard is ${item.title}?`, `It is rated ${item.levelName}, ${item.level} out of 5. ${item.level >= 4 ? "Expect conflicting statements and at least two people who are lying." : item.level <= 2 ? "It is a gentle first case." : "It is a solid case for a group that has played a mystery before."}`]);
  out.push([`What do I get with ${item.title}?`, `You get ${files}, as PDFs.${(item.included || []).length ? ` ${item.included.map(sentence).join(" ")}` : ""} Nothing is shipped.`]);
  out.push([`How much does ${item.title} cost?`, `${inr(item.pricePaise)}${off ? `, ${off}% off the regular price of ${inr(item.mrpPaise)}` : ""}, paid once in Indian rupees by UPI, card or net banking. The download is available straight after payment.`]);
  out.push([`Is ${item.title} a good gift?`, `Yes. It is a digital gift that arrives instantly, so it suits birthdays, anniversaries and last-minute plans for ${item.age ? "mystery lovers aged " + item.age : "mystery lovers"}, couples and friends. Print it and wrap the pages in a folder.`]);
  out.push([`Do I need to print ${item.title}?`, "It plays best printed, with the pages laid out on a table, but a print shop is fine. No app or account is needed."]);
  return out;
}

export function caseSeo(item, { offerEnds } = {}) {
  const url = caseUrl(item.slug);
  const images = (item.images || []).map((i) => i.url).filter(Boolean);
  const cover = item.cover?.url || images[0] || SHARE_IMAGE;
  const players = item.players ? `${item.players} players` : "";
  const title = `${item.title}: Printable Murder Mystery Game | Target Trek Cases`;
  const description = clip(
    `${item.tagline ? `${sentence(item.tagline)} ` : ""}Printable murder mystery${players ? ` for ${players}` : ""}${item.duration ? `, ${item.duration}` : ""}. Instant PDF, ${inr(item.pricePaise)}. For game night, date night and gifts.`,
    160
  );
  const faq = caseFaq(item);
  const keywords = [`${item.title} murder mystery`, `${item.title} printable mystery game`, ...(item.place ? [`${item.place} mystery`] : []), ...SHOP_KEYWORDS].join(", ");
  const product = {
    "@type": ["Product", "Game"],
    "@id": `${url}#product`,
    name: item.title,
    description: clip([item.tagline, ...(item.story || []).slice(0, 1)].filter(Boolean).join(" "), 500),
    url,
    image: images.length ? images : [cover],
    sku: item.slug,
    mpn: item.caseNumber || item.slug,
    category: "Printable murder mystery game",
    brand: { "@type": "Brand", name: SHOP_NAME },
    inLanguage: "en-IN",
    ...(item.players ? { numberOfPlayers: { "@type": "QuantitativeValue", unitText: "players", value: item.players } } : {}),
    audience: { "@type": "PeopleAudience", ...(parseInt(item.age, 10) ? { suggestedMinAge: parseInt(item.age, 10) } : {}), name: "Mystery and crime fans, couples, friends and families" },
    additionalProperty: [
      item.levelName && { "@type": "PropertyValue", name: "Difficulty", value: `${item.levelName} (${item.level} of 5)` },
      item.duration && { "@type": "PropertyValue", name: "Play time", value: item.duration },
      { "@type": "PropertyValue", name: "Format", value: "Printable PDF, instant download" },
    ].filter(Boolean),
    keywords: SHOP_KEYWORDS.slice(0, 8).join(", "),
    offers: {
      "@type": "Offer",
      url,
      price: String((item.pricePaise / 100).toFixed(2)),
      priceCurrency: "INR",
      availability: "https://schema.org/InStock",
      itemCondition: "https://schema.org/NewCondition",
      priceValidUntil: offerEnds || `${new Date().getFullYear() + 1}-12-31`,
      eligibleRegion: { "@type": "Country", name: "India" },
      seller: { "@id": `${SHOP_URL}#shop` },
      deliveryLeadTime: { "@type": "QuantitativeValue", value: 0, unitCode: "DAY" },
    },
  };
  return {
    title,
    description,
    keywords,
    canonical: url,
    image: cover,
    imageAlt: item.cover?.alt || `${item.title}: printable murder mystery case file`,
    type: "product",
    price: (item.pricePaise / 100).toFixed(2),
    faq,
    jsonLd: graph(shopNode, product, breadcrumbs([["Target Trek", SITE], ["Cases", SHOP_URL], [item.title, url]]), faqNode(faq)),
  };
}
