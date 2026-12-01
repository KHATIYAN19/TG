import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { shopHttp, messageOf } from "./api";
import { DEFAULT_CONTENTS, STEPS, rupees } from "./content";
import { CaseShell, CaseCover, Difficulty, Price, Notice, HelpLine } from "./shared";
import { sized, Heading, PinBoard, Lightbox, RedactedExhibit, SuspectFiles, PinnedQuestions, Envelopes, ClueTags } from "./evidence.jsx";
import OfferBanner from "./OfferBanner.jsx";
import "./caseDetail.css";

/*
  ONE CASE, told as an investigation: hook, photos, briefing, a statement to uncover, suspects, questions,
  sealed envelopes, then what you buy. Everything comes from the API; a section appears only when the case has
  something for it.
*/
export default function CaseDetailPage() {
  const { slug } = useParams();
  // `key` gives each case a fresh page: nothing stays uncovered or open from the last one.
  return <CaseDetail key={slug} slug={slug} />;
}

function CaseDetail({ slug }) {
  const [shop, setShop] = useState(null); // { item, offer }
  const [others, setOthers] = useState([]);
  const [error, setError] = useState(null);

  const load = useCallback(() => {
    setError(null);
    shopHttp
      .get(`/${encodeURIComponent(slug)}`)
      .then(({ data }) => setShop({ item: data.data, offer: data.offer }))
      .catch((e) => setError({ missing: e.response?.status === 404, message: messageOf(e, "We couldn't load this case.") }));
  }, [slug]);
  useEffect(load, [load]);

  useEffect(() => {
    // "More cases" is extra: the page is complete without it.
    shopHttp.get("/").then(({ data }) => setOthers(data.data.filter((c) => c.slug !== slug))).catch(() => {});
  }, [slug]);

  if (!shop) {
    return (
      <CaseShell title="Target Trek Cases" noindex={Boolean(error?.missing)}>
        <Notice
          title={error?.missing ? "This case isn't here" : error ? "That didn't load" : "Opening the file…"}
          action={
            error?.missing ? (
              <Link className="cf-btn" to="/cases">See all cases</Link>
            ) : (
              error && <button type="button" className="cf-btn" onClick={load}>Try again</button>
            )
          }
        >
          {error?.missing ? "It may have been taken off the desk, or the link is mistyped." : error?.message}
        </Notice>
      </CaseShell>
    );
  }

  return <CaseView item={shop.item} offer={shop.offer} others={others} />;
}

function CaseView({ item, offer, others }) {
  const [photo, setPhoto] = useState(null); // index of the picture shown full screen
  const checkout = `/cases/checkout?cases=${item.slug}`;
  const price = rupees(item.pricePaise);
  // older answers from the API may not carry the optional lists
  const { stages = [], peek = [], included = [], playSteps = [], images = [] } = item;
  const contents = item.contents.length ? item.contents : DEFAULT_CONTENTS;
  const steps = playSteps.length ? playSteps.map((text) => ({ text })) : STEPS;
  const hasExhibit = item.exhibit?.lines?.length > 0;

  const facts = [
    ["👥", item.players && `${item.players} players`],
    ["⏱️", item.duration],
    ["🎯", item.age && `Age ${item.age}`],
    ["📄", item.fileTitles.length > 1 ? `${item.fileTitles.length} printable PDFs` : "Printable PDF"],
  ].filter(([, value]) => value);

  const sections = [
    ["photos", "Photos", images.length > 0],
    ["case", "The case", true],
    ["statement", "Evidence", hasExhibit],
    ["suspects", "Suspects", item.suspects.length > 0],
    ["mission", "Mission", item.objectives.length > 0],
    ["envelopes", "Envelopes", stages.length > 0 || peek.length > 0],
    ["get", "What you get", true],
  ].filter(([, , show]) => show);

  return (
    <CaseShell title={`${item.title}: Printable mystery | Target Trek Cases`} description={item.tagline}>
      {/* ---------- the hook ---------- */}
      <header className="hm-hero cd-hero">
        <div className="cf-wrap">
          <nav className="cf-crumbs" aria-label="Breadcrumb">
            <Link to="/cases">All cases</Link>
            <span aria-hidden="true">/</span>
            <span aria-current="page">{item.title}</span>
          </nav>

          <div className="cd-hero-grid">
            <div className="cd-hero-head">
              <div className="cd-tags">
                <span className="hm-flag">
                  <i aria-hidden="true" /> {item.caseNumber ? `Case ${item.caseNumber}` : "Case"} · Unsolved
                </span>
                <Difficulty item={item} />
              </div>
              <h1>{item.title}</h1>
              <p className="cd-tagline">{item.tagline}</p>
              {(item.place || item.year) && <p className="cd-place">📍 {[item.place, item.year].filter(Boolean).join(" · ")}</p>}
            </div>

            <div className="cd-hero-pics">
              <PinBoard
                photos={images}
                onOpen={setPhoto}
                fallback={<CaseCover item={{ ...item, cover: null }} large />}
              />
              {images.length > 0 && <p className="cd-tap">🔍 Tap a photo to look closely</p>}
            </div>

            <div className="cd-hero-buy">
              <div className="cd-buybox">
                {item.buyLine && <p className="cd-hook">{item.buyLine}</p>}
                <Price item={item} />
                <Link className="cf-btn cf-btn--block cd-buy-btn" to={checkout}>
                  Open this case
                </Link>
                <p className="cd-assure">⚡ Download right after payment. Nothing is shipped.</p>
              </div>
              <ul className="cd-facts">
                {facts.map(([icon, value]) => (
                  <li key={value}>
                    <span aria-hidden="true">{icon}</span>
                    {value}
                  </li>
                ))}
              </ul>
              <OfferBanner offer={offer} slugs={[item.slug]} />
            </div>
          </div>
        </div>
      </header>

      <nav className="cd-nav" aria-label="On this page">
        <ul className="cf-wrap">
          {sections.map(([id, label]) => (
            <li key={id}>
              <a href={`#cd-${id}`}>{label}</a>
            </li>
          ))}
        </ul>
      </nav>

      {/* ---------- every picture: swipe on phones, a grid on wide screens ---------- */}
      {images.length > 0 && (
        <Section id="photos" kicker="Photos from the file" title="Look closely. What do you notice?">
          <ul className={`cd-photos cd-photos--${Math.min(images.length, 4)}`}>
            {images.map((image, i) => (
              <li key={image.url}>
                <button type="button" onClick={() => setPhoto(i)} aria-label={`Open picture ${i + 1}${image.alt ? `: ${image.alt}` : ""}`}>
                  <img src={sized(image.url, 640)} alt={image.alt || ""} loading="lazy" />
                  <span>🔍</span>
                </button>
                {image.alt && <p>{image.alt}</p>}
              </li>
            ))}
          </ul>
          {images.length > 1 && <p className="cd-swipe" aria-hidden="true">Swipe to see all {images.length} →</p>}
        </Section>
      )}

      <Section id="case" kicker="The briefing" title="What happened" tint>
        {item.scene && <p className="cd-scene">{item.scene}</p>}
        <div className={`cd-brief${item.victim?.name ? " cd-brief--two" : ""}`}>
          <div className="cd-report">
            <span className="cd-report-tag" aria-hidden="true">
              Confidential
            </span>
            {item.story.map((p, i) => (
              <p key={i}>{p}</p>
            ))}
          </div>
          {item.victim?.name && (
            <aside className="cd-victim">
              <span>The victim</span>
              <strong>{item.victim.name}</strong>
              <p>{item.victim.detail}</p>
            </aside>
          )}
        </div>
      </Section>

      {hasExhibit && (
        <section id="cd-statement" className="cd-sec" aria-labelledby="cd-statement-h">
          <div className="cf-wrap hm-split">
            <Heading id="cd-statement-h" kicker="Try it now" title="Uncover the first piece of evidence">
              One line at a time. Read it slowly: what would you ask next?
            </Heading>
            <RedactedExhibit
              exhibit={item.exhibit}
              after="That was one piece. The rest is waiting in the file."
              to={checkout}
              action={`Open the full file · ${price}`}
            />
          </div>
        </section>
      )}

      {item.suspects.length > 0 && (
        <Section id="suspects" kicker="Persons of interest" title={`${item.suspects.length} suspects. Who would you question first?`} lead="Tap a file to see what's against them." tint>
          <SuspectFiles suspects={item.suspects} />
        </Section>
      )}

      {item.objectives.length > 0 && (
        <Section id="mission" kicker="Pinned to the board" title="Your mission" lead="Answer these before you open the solution." cork>
          <PinnedQuestions questions={item.objectives} />
        </Section>
      )}

      {(stages.length > 0 || peek.length > 0) && (
        <Section
          id="envelopes"
          kicker="Sealed evidence"
          title={stages.length ? `${stages.length} envelopes. Open them in order.` : "What's waiting inside"}
          lead={stages.length ? "They're all in the case file. Don't skip ahead." : undefined}
        >
          {stages.length > 0 && <Envelopes stages={stages} />}
          {peek.length > 0 && <ClueTags lines={peek} label="Clues inside the file" />}
        </Section>
      )}

      {/* ---------- what you're paying for ---------- */}
      <Section id="get" kicker="Your download" title="What you get" tint>
        <div className="cd-get">
          <div>
            <ul className="cd-files">
              {item.fileTitles.map((title, i) => (
                <li key={title}>
                  <span aria-hidden="true">{i ? "🔒" : "📁"}</span>
                  <strong>{title}</strong>
                  <small>{i ? "A separate PDF. Open only when you're stuck or finished." : "PDF. Everything you need to investigate."}</small>
                </li>
              ))}
            </ul>
            {included.length > 0 ? (
              <ul className="cd-checks">
                {included.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
            ) : (
              <dl className="cd-contents">
                {contents.map((c, i) => (
                  <div key={i}>
                    <dt>{c.title}</dt>
                    <dd>{c.text}</dd>
                  </div>
                ))}
              </dl>
            )}
          </div>
          <aside className="cd-ticket" aria-label="Buy this case">
            {item.cover && <img src={sized(item.cover.url, 360)} alt="" loading="lazy" />}
            <strong>{item.title}</strong>
            <Price item={item} />
            <Link className="cf-btn cf-btn--block cd-buy-btn" to={checkout}>
              Get this case
            </Link>
            <p>UPI · Cards · Net banking</p>
          </aside>
        </div>
      </Section>

      <Section id="play" kicker="Your investigation" title="How to play">
        <ol className="cd-steps">
          {steps.map((s, i) => (
            <li key={i}>
              {s.title && <strong>{s.title}</strong>}
              <span>{s.text}</span>
            </li>
          ))}
        </ol>
        {item.goodFor && (
          <p className="cd-goodfor">
            <strong>Good for</strong>
            {item.goodFor}
          </p>
        )}
      </Section>

      <section className="cd-final" aria-label="Buy this case">
        <div className="cf-wrap">
          <span className="hm-stamp" aria-hidden="true">
            Case open
          </span>
          <h2>{item.buyLine || "Ready to open the file?"}</h2>
          <Price item={item} />
          <Link className="cf-btn cf-btn--block cd-buy-btn" to={checkout}>
            Open this case
          </Link>
          <HelpLine />
        </div>
      </section>

      {others.length > 0 && <MoreCases current={item} others={others.slice(0, 3)} />}

      <div className="cf-buybar">
        <Price item={item} />
        <Link className="cf-btn" to={checkout}>
          Open this case
        </Link>
      </div>

      {images.length > 0 && <Lightbox photos={images} index={photo} onChange={setPhoto} />}
    </CaseShell>
  );
}

function MoreCases({ current, others }) {
  return (
    <section className="cd-sec cd-sec--tint" aria-labelledby="cd-more-h">
      <div className="cf-wrap">
        <Heading id="cd-more-h" kicker="Still on the desk" title={others.length === 1 ? "Another case is waiting" : "More cases are waiting"} />
        <ul className="cd-more">
          {others.map((c) => (
            <li key={c.slug}>
              {c.cover ? <img src={sized(c.cover.url, 360)} alt="" loading="lazy" /> : <i style={{ background: c.tone }} />}
              <div>
                <h3>{c.title}</h3>
                <p>{c.tagline}</p>
                <b>{rupees(c.pricePaise)}</b>
                <div className="cd-more-actions">
                  <Link className="cf-btn" to={`/cases/${c.slug}`}>
                    Read the case
                  </Link>
                  <Link className="cf-btn cf-btn--ghost" to={`/cases/checkout?cases=${current.slug},${c.slug}`}>
                    Get both
                  </Link>
                </div>
              </div>
            </li>
          ))}
        </ul>
        <p className="cf-more-link">
          <Link to="/cases">← See all cases</Link>
        </p>
      </div>
    </section>
  );
}

function Section({ id, kicker, title, lead, tint = false, cork = false, children }) {
  return (
    <section id={`cd-${id}`} className={`cd-sec${tint ? " cd-sec--tint" : ""}${cork ? " hm-cork" : ""}`} aria-labelledby={`cd-${id}-h`}>
      <div className="cf-wrap">
        <Heading id={`cd-${id}-h`} kicker={kicker} title={title}>
          {lead}
        </Heading>
        {children}
      </div>
    </section>
  );
}
