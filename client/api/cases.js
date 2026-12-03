// Server-rendered head + readable body for Target Trek Cases.
//   GET /cases           (shop home)
//   GET /cases/:slug     (one case)       see the rewrites in vercel.json
// Crawlers and AI assistants get the title, description, canonical, Open Graph, schema.org JSON-LD and the
// page text in the first response; React then takes over. Copy comes from src/caseFiles/seo.js, the same
// module the React pages use, so both always agree. Nothing is invented: it all comes from the live case.
import { SITE_NAME, esc, fetchApi, getTemplate, getRouteAssets, assetLinkTags, renderPage, metaTags, jsonLd, send } from "./_lib.js";
import { listingSeo, caseSeo, SHOP_FAQ, SHOP_URL, SUPPORT } from "../src/caseFiles/seo.js";

const inr = (paise) => `₹${(paise / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const li = (items) => (items.length ? `<ul>${items.map((x) => `<li>${x}</li>`).join("")}</ul>` : "");
const WRAP = '<main style="max-width:880px;margin:0 auto;padding:96px 16px 48px;font-family:Inter,system-ui,sans-serif;line-height:1.7">';
const faqHtml = (faq) => `<section><h2>Questions people ask</h2>${faq.map(([q, a]) => `<h3>${esc(q)}</h3><p>${esc(a)}</p>`).join("")}</section>`;

/* The same JSON the page would fetch, inline in the HTML: the shop paints on first load with no round trip to the API.
   The page still refreshes it in the background (see client/src/caseFiles/api.js). */
const seedScript = (seed) => `<script>window.__CF_SEED__=${JSON.stringify(seed).replace(/</g, "\\u003c")}</script>`;

const head = (seo, { robots, extra = "" } = {}) =>
  metaTags({
    title: seo.title,
    description: seo.description,
    canonical: seo.canonical,
    image: seo.image,
    imageAlt: seo.imageAlt,
    type: seo.type === "product" ? "product" : "website",
    robots,
    extra: `<meta data-rh="true" name="keywords" content="${esc(seo.keywords)}" />
<meta data-rh="true" name="geo.region" content="IN" />
<meta data-rh="true" name="geo.placename" content="India" />
<meta data-rh="true" http-equiv="content-language" content="en-IN" />
${seo.price ? `<meta data-rh="true" property="product:price:amount" content="${esc(seo.price)}" />\n<meta data-rh="true" property="product:price:currency" content="INR" />` : ""}
${jsonLd(seo.jsonLd)}${extra}`,
  });

function listingBody(cases) {
  return `${WRAP}<h1>Printable murder mystery games to download</h1>
<p>${esc(SITE_NAME)} sells printable murder mystery cases in India. Each case is a PDF case file with police reports, witness statements, photographs, chats and records. Study the evidence, test the alibis and work out who did it. Made for date night, game night, birthdays, family evenings and as an instant digital gift. Nothing is shipped.</p>
<h2>Open cases</h2>${li(cases.map((c) => `<a href="/cases/${esc(c.slug)}"><strong>${esc(c.title)}</strong></a>: ${esc(c.tagline)} ${[c.players && `${esc(c.players)} players`, c.duration && esc(c.duration), c.age && `ages ${esc(c.age)}`, `${esc(c.levelName)} difficulty`, inr(c.pricePaise)].filter(Boolean).join(", ")}.`))}
${faqHtml(SHOP_FAQ)}</main>`;
}

function caseBody(item, seo) {
  return `${WRAP}<nav><a href="/cases">All cases</a> / ${esc(item.title)}</nav>
<h1>${esc(item.title)}: printable murder mystery game</h1>
<p><strong>${esc(item.tagline)}</strong></p>
<p>${esc([item.caseNumber && `Case ${item.caseNumber}`, item.place, item.year, item.players && `${item.players} players`, item.duration, item.age && `ages ${item.age}`, item.levelName && `${item.levelName} difficulty`].filter(Boolean).join(" · "))}. ${inr(item.pricePaise)}${item.mrpPaise > item.pricePaise ? ` (regular ${inr(item.mrpPaise)})` : ""}, instant PDF download.</p>
<h2>The story</h2>${(item.story || []).map((p) => `<p>${esc(p)}</p>`).join("")}
${item.suspects?.length ? `<h2>Suspects</h2>${li(item.suspects.map((s) => `<strong>${esc(s.name)}</strong>, ${esc(s.role)}. ${esc(s.note)}`))}` : ""}
${item.objectives?.length ? `<h2>Your mission</h2>${li(item.objectives.map(esc))}` : ""}
${item.peek?.length ? `<h2>Evidence inside the file</h2>${li(item.peek.map(esc))}` : ""}
${item.included?.length ? `<h2>What you get</h2>${li(item.included.map(esc))}` : ""}
${(item.images || []).map((i) => `<img src="${esc(i.url)}" alt="${esc(i.alt || item.title)}" width="320" loading="lazy" />`).join("")}
${faqHtml(seo.faq)}
<p>Questions? Email ${esc(SUPPORT)}.</p></main>`;
}

export default async function handler(req, res) {
  const slug = String(req.query.slug || "").replace(/[^a-z0-9-]/gi, "").toLowerCase();

  const [template, assets] = await Promise.all([getTemplate(req), getRouteAssets(req)]);
  if (!template) return send(res, 503, "Temporarily unavailable", { type: "text/plain; charset=utf-8", cache: "no-store" });
  const links = assetLinkTags(assets, slug ? "/cases/:slug" : "/cases");

  try {
    if (!slug) {
      const r = await fetchApi("/api/case-files");
      if (!r.ok || !r.body?.success) throw new Error("API");
      const cases = r.body.data || [];
      const seo = listingSeo(cases);
      const seed = { "/": r.body };
      if (cases[0]) {
        // the home page also shows the first case's details; fetched now so the page doesn't wait for them later
        const first = await fetchApi(`/api/case-files/${encodeURIComponent(cases[0].slug)}`, { timeout: 4000 }).catch(() => null);
        if (first?.ok && first.body?.success) seed[`/${encodeURIComponent(cases[0].slug)}`] = first.body;
      }
      return send(res, 200, renderPage(template, { head: head(seo, { robots: cases.length ? undefined : "noindex, nofollow", extra: seedScript(seed) }), bodyHtml: listingBody(cases), assetLinks: links }));
    }
    const [r, all] = await Promise.all([
      fetchApi(`/api/case-files/${encodeURIComponent(slug)}`),
      fetchApi("/api/case-files", { timeout: 4000 }).catch(() => null), // "other cases" on the page
    ]);
    if (r.status === 404) {
      const seo = { title: `Case not found | ${SITE_NAME} Cases`, description: "This case is not on the desk.", canonical: SHOP_URL, keywords: "", jsonLd: {} };
      return send(res, 404, renderPage(template, { head: head(seo, { robots: "noindex, nofollow" }), bodyHtml: `${WRAP}<h1>This case isn't here</h1><p><a href="/cases">See all cases</a></p></main>`, assetLinks: links }), { cache: "public, max-age=0, s-maxage=60" });
    }
    if (!r.ok || !r.body?.success) throw new Error("API");
    const item = r.body.data;
    const seo = caseSeo(item);
    const seed = { [`/${encodeURIComponent(slug)}`]: r.body };
    if (all?.ok && all.body?.success) seed["/"] = all.body;
    return send(res, 200, renderPage(template, { head: head(seo, { extra: seedScript(seed) }), bodyHtml: caseBody(item, seo), assetLinks: links }));
  } catch {
    // backend slow or down: serve the plain app, which loads the page itself. Never cache the failure.
    return send(res, 200, template, { cache: "public, max-age=0, s-maxage=30" });
  }
}
