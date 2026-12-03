import { useId, useState } from "react";
import { REVIEWS } from "./content";
import { CaseCover } from "./shared";
import { sized } from "./evidence.jsx";
import "./storefront.css";

/*
  Storefront pieces shared by /cases and the case page: the buy hooks (flow strip, spec rows, reviews, tabs).
  Nothing here invents numbers: reviews come from REVIEWS in content.js and the section stays hidden until it has some.
*/

/* A rough "torn paper" edge between sections. `tone` is the colour of the section above it. */
export function TornEdge({ tone = "ink" }) {
  return <div className={`sf-torn sf-torn--${tone}`} aria-hidden="true" />;
}

/* Pay -> download -> print -> solve. The digital answer to a delivery timeline. */
export function FlowStrip({ compact = false }) {
  const steps = [
    ["💳", "Pay", "UPI, card or net banking"],
    ["⚡", "Download", "Instantly, plus a link by email"],
    ["🖨️", "Print", "Home or any print shop"],
    ["🔎", "Solve", "Tonight, with your people"],
  ];
  return (
    <ol className={`sf-flow${compact ? " sf-flow--compact" : ""}`} aria-label="From payment to playing">
      {steps.map(([icon, title, text]) => (
        <li key={title}>
          <span aria-hidden="true">{icon}</span>
          <b>{title}</b>
          {!compact && <small>{text}</small>}
        </li>
      ))}
    </ol>
  );
}

/* Difficulty / players / time as a row of labelled specs, easy to compare across cards. */
export function Specs({ item }) {
  const rows = [
    ["Difficulty", item.level ? `${item.level}/5 ${item.levelName || ""}`.trim() : null],
    ["Players", item.players],
    ["Time", item.duration],
  ].filter(([, v]) => v);
  return (
    <dl className="sf-specs">
      {rows.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

const avg = (list) => list.reduce((s, r) => s + r.stars, 0) / list.length;

export function ratingSummary(reviews = REVIEWS) {
  return reviews.length ? { count: reviews.length, average: Math.round(avg(reviews) * 10) / 10 } : null;
}

/* Real customer reviews only. Renders nothing until REVIEWS has entries. */
export function Reviews({ title = "What detectives say", reviews = REVIEWS }) {
  if (!reviews.length) return null;
  const { average, count } = ratingSummary(reviews);
  return (
    <section className="sf-reviews hm-sec" aria-labelledby="sf-rev-h">
      <div className="cf-wrap">
        <p className="sf-rev-sum">
          <span className="sf-stars" aria-hidden="true">★★★★★</span>
          <b>{average.toFixed(1)}</b> out of 5 · {count} review{count > 1 ? "s" : ""}
        </p>
        <h2 id="sf-rev-h">{title}</h2>
        <ul className="sf-rev-list">
          {reviews.map((r) => (
            <li key={`${r.name}-${r.quote.slice(0, 12)}`} className="sf-rev">
              <span className="sf-stars" role="img" aria-label={`${r.stars} out of 5 stars`}>
                {"★".repeat(r.stars)}
                {"☆".repeat(5 - r.stars)}
              </span>
              <blockquote>“{r.quote}”</blockquote>
              <p>
                <b>{r.name}</b>
                {r.detail && <span> · {r.detail}</span>}
              </p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/* Accessible tabs: arrow keys move between them. `tabs` is [{ id, label, content }]. */
export function Tabs({ tabs, label }) {
  const uid = useId();
  const [active, setActive] = useState(tabs[0]?.id);
  const onKey = (e, i) => {
    const next = e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : null;
    if (next === null) return;
    e.preventDefault();
    const t = tabs[(next + tabs.length) % tabs.length];
    setActive(t.id);
    document.getElementById(`${uid}-tab-${t.id}`)?.focus();
  };
  return (
    <div className="sf-tabs">
      <div className="sf-tablist" role="tablist" aria-label={label}>
        {tabs.map((t, i) => (
          <button
            key={t.id}
            id={`${uid}-tab-${t.id}`}
            type="button"
            role="tab"
            aria-selected={active === t.id}
            aria-controls={`${uid}-panel-${t.id}`}
            tabIndex={active === t.id ? 0 : -1}
            onClick={() => setActive(t.id)}
            onKeyDown={(e) => onKey(e, i)}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tabs.map((t) => (
        <div key={t.id} id={`${uid}-panel-${t.id}`} role="tabpanel" aria-labelledby={`${uid}-tab-${t.id}`} hidden={active !== t.id} className="sf-panel">
          {t.content}
        </div>
      ))}
    </div>
  );
}

/* The case's pictures: one big photo, a row of thumbnails, and a magnifier that opens it full screen. */
export function Gallery({ item, images, onOpen }) {
  const [i, setI] = useState(0);
  const main = images[i];
  return (
    <div className="sf-gallery">
      <button type="button" className="sf-gal-main" onClick={() => images.length && onOpen(i)} disabled={!images.length} aria-label={images.length ? "Look closely: open this picture full screen" : undefined}>
        {main ? <img src={sized(main.url, 1100)} alt={main.alt || item.title} /> : <CaseCover item={{ ...item, cover: null }} large />}
        {images.length > 0 && <span className="sf-gal-zoom" aria-hidden="true">🔍</span>}
      </button>
      {images.length > 1 && (
        <ul className="sf-gal-thumbs" aria-label="Pictures">
          {images.map((img, n) => (
            <li key={img.url}>
              <button type="button" aria-current={n === i} aria-label={`Show picture ${n + 1}`} onClick={() => setI(n)}>
                <img src={sized(img.url, 160)} alt="" loading="lazy" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
