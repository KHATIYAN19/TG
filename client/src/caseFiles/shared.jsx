import { useEffect } from "react";
import { Helmet } from "react-helmet-async";
import { offPercent, rupees } from "./content";
import { sized } from "./evidence.jsx";
import { CaseHeader, CaseFooter, SUPPORT_EMAIL } from "./CaseChrome.jsx";
import "./caseFiles.css";
import "./storefront.css";

/* The Cases fonts (Oswald, Special Elite, Inter) are linked in index.html, so they start loading with the page. */

/* `theme="noir"`: the dark, blood-stained look some cases use. `barSpace`: the page has a pay bar fixed to the bottom of the phone screen, so leave room under the footer. */
export function CaseShell({ title, description, noindex = false, barSpace = false, theme = "", seo = null, children }) {
  // the app shell carries the home page's own description and social tags: drop them so a case has one of each
  useEffect(() => {
    if (!seo) return;
    document.head.querySelectorAll('meta[name="description"],meta[name="twitter:card"],meta[property^="og:"],link[rel="canonical"]').forEach((el) => {
      if (!el.hasAttribute("data-rh")) el.remove();
    });
  }, [seo?.canonical]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className={`cf${barSpace ? " cf--bar" : ""}${theme ? theme.split(" ").map((t) => ` cf--${t}`).join("") : ""}`}>
      <Helmet>
        <title>{seo?.title || title}</title>
        {(seo?.description || description) && <meta name="description" content={seo?.description || description} />}
        {noindex && <meta name="robots" content="noindex,nofollow" />}
        {seo && !noindex && <meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1" />}
        {seo && <link rel="canonical" href={seo.canonical} />}
        {seo && <meta name="keywords" content={seo.keywords} />}
        {seo && <meta name="geo.region" content="IN" />}
        {seo && <meta name="geo.placename" content="India" />}
        {seo && <meta httpEquiv="content-language" content="en-IN" />}
        {seo && <meta property="og:type" content={seo.type} />}
        {seo && <meta property="og:site_name" content="Target Trek" />}
        {seo && <meta property="og:locale" content="en_IN" />}
        {seo && <meta property="og:title" content={seo.title} />}
        {seo && <meta property="og:description" content={seo.description} />}
        {seo && <meta property="og:url" content={seo.canonical} />}
        {seo && <meta property="og:image" content={seo.image} />}
        {seo && <meta property="og:image:alt" content={seo.imageAlt} />}
        {seo && <meta name="twitter:card" content="summary_large_image" />}
        {seo && <meta name="twitter:title" content={seo.title} />}
        {seo && <meta name="twitter:description" content={seo.description} />}
        {seo && <meta name="twitter:image" content={seo.image} />}
        {seo?.price && <meta property="product:price:amount" content={seo.price} />}
        {seo?.price && <meta property="product:price:currency" content="INR" />}
        {seo && <script type="application/ld+json">{JSON.stringify(seo.jsonLd).replace(/</g, "\\u003c")}</script>}
      </Helmet>
      <CaseHeader />
      <main>{children}</main>
      <CaseFooter />
    </div>
  );
}

/* The admin's first picture; until there is one, a case folder drawn in CSS. */
export function CaseCover({ item, large = false }) {
  if (item.cover?.url) {
    return (
      <div className={`cf-photo${large ? " cf-photo--lg" : ""}`}>
        <img src={sized(item.cover.url, large ? 960 : 640)} alt={item.cover.alt || item.title} loading={large ? "eager" : "lazy"} decoding="async" />
      </div>
    );
  }
  return (
    <div className={`cf-cover${large ? " cf-cover--lg" : ""}`} style={{ "--tone": item.tone }} aria-hidden="true">
      <div className="cf-folder">
        {item.caseNumber && <span className="cf-cover-no">Case {item.caseNumber}</span>}
        <span className="cf-cover-title">{item.title}</span>
        <span className="cf-cover-meta">{[item.place, item.year].filter(Boolean).join(" · ")}</span>
        <span className="cf-stamp">Unsolved</span>
      </div>
    </div>
  );
}

export function Difficulty({ item }) {
  return (
    <span className="cf-level">
      <span className="cf-dots" aria-hidden="true">
        {[1, 2, 3, 4, 5].map((n) => (
          <i key={n} className={n <= item.level ? "on" : ""} />
        ))}
      </span>
      {item.levelName}
      <span className="cf-sr"> (difficulty {item.level} of 5)</span>
    </span>
  );
}

export function Price({ item }) {
  const off = offPercent(item);
  return (
    <p className="cf-price">
      <strong>{rupees(item.pricePaise)}</strong>
      {off > 0 && (
        <>
          <span className="cf-sr">, regular price </span>
          <s>{rupees(item.mrpPaise)}</s>
          <em>{off}% off</em>
        </>
      )}
    </p>
  );
}

export function HelpLine() {
  return (
    <p className="cf-helpline">
      <span aria-hidden="true">💬</span>
      <span>
        For any help, email <a href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent("Help with Target Trek Cases")}`}>{SUPPORT_EMAIL}</a>
      </span>
    </p>
  );
}

export function Notice({ title, children, action }) {
  return (
    <div className="cf-wrap cf-notice" role="status">
      <h1>{title}</h1>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}
