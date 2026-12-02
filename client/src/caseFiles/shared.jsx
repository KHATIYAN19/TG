import { Helmet } from "react-helmet-async";
import { offPercent, rupees } from "./content";
import { CaseHeader, CaseFooter, SUPPORT_EMAIL } from "./CaseChrome.jsx";
import "./caseFiles.css";

const FONTS =
  "https://fonts.googleapis.com/css2?family=Special+Elite&family=Oswald:wght@500;600;700&family=Inter:wght@400;500;600;700&display=swap";

/* `theme="noir"`: the dark, blood-stained look some cases use. `barSpace`: the page has a pay bar fixed to the bottom of the phone screen, so leave room under the footer. */
export function CaseShell({ title, description, noindex = false, barSpace = false, theme = "", children }) {
  return (
    <div className={`cf${barSpace ? " cf--bar" : ""}${theme ? ` cf--${theme}` : ""}`}>
      <Helmet>
        <title>{title}</title>
        {description && <meta name="description" content={description} />}
        {noindex && <meta name="robots" content="noindex,nofollow" />}
        <link rel="stylesheet" href={FONTS} />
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
        <img src={item.cover.url} alt={item.cover.alt || item.title} loading={large ? "eager" : "lazy"} />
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
