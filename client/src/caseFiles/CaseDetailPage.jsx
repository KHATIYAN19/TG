import { useCallback, useEffect, useState } from "react";
import { trackViewContent } from "../lib/metaPixel";
import { Link, useParams } from "react-router-dom";
import { getShop, peekShop, messageOf } from "./api";
import { DEFAULT_CONTENTS, STEPS, rupees, offPercent } from "./content";
import { CaseShell, CaseCover, Difficulty, Price, Notice, HelpLine } from "./shared";
import { sized, Heading, PinBoard, Lightbox, RedactedExhibit, SuspectFiles, PinnedQuestions, Envelopes, ClueTags } from "./evidence.jsx";
import { caseSeo } from "./seo.js";
import OfferBanner from "./OfferBanner.jsx";
import { DeliveryChecker, forMode, useDeliveryInfo } from "./delivery.jsx";
import { Reviews, Tabs, Gallery } from "./storefront.jsx";
import { quote } from "./pricing";
import { NOIR_CASES, WEDDING_CASES, NoirDefs, Splatter, DripEdge, HeroLens, LensPhoto, ClassifiedStrip, Garland, Petals, Mandala, RingsDivider, ThreeActs } from "./noir.jsx";
import "./caseDetail.css";
import "./noir.css";
import "./wedding.css";

/* The dark horror and wedding looks (noir.jsx, noir.css, wedding.css) are switched off: every case uses the light paper page. Set to true to bring them back. */
const DARK_THEMES = false;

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
  const [shop, setShop] = useState(() => {
    const known = peekShop(`/${encodeURIComponent(slug)}`); // last answer, so a reload paints at once
    return known ? { item: known.data, offer: known.offer } : null;
  }); // { item, offer }
  const [others, setOthers] = useState(() => (peekShop("/")?.data || []).filter((c) => c.slug !== slug));
  const [error, setError] = useState(null);

  const load = useCallback(() => {
    setError(null);
    getShop(`/${encodeURIComponent(slug)}`)
      .then((body) => setShop({ item: body.data, offer: body.offer }))
      .catch((e) => setError({ missing: e.response?.status === 404, message: messageOf(e, "We couldn't load this case.") }));
  }, [slug]);
  useEffect(load, [load]);

  useEffect(() => {
    // "More cases" is extra: the page is complete without it.
    getShop("/").then((body) => setOthers(body.data.filter((c) => c.slug !== slug))).catch(() => {});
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
  const physical = useDeliveryInfo().mode === "physical";
  useEffect(() => {
    // Meta pixel ViewContent, tagged with the visitor's ad campaign when they came from a Meta ad
    if (item?.slug && item.pricePaise > 0) trackViewContent({ id: item.slug, title: item.title, price: item.pricePaise / 100, currency: "INR" });
  }, [item?.slug]); // eslint-disable-line react-hooks/exhaustive-deps
  const [photo, setPhoto] = useState(null); // index of the picture shown full screen
  const noir = DARK_THEMES && NOIR_CASES.has(item.slug);
  const seo = caseSeo(item);
  const wedding = DARK_THEMES && WEDDING_CASES.has(item.slug);
  const checkout = `/cases/checkout?cases=${item.slug}`;
  const price = rupees(item.pricePaise);
  // older answers from the API may not carry the optional lists
  const { stages = [], peek = [], included = [], playSteps = [], images = [] } = item;
  const contents = item.contents.length ? item.contents : DEFAULT_CONTENTS;
  const steps = playSteps.length ? playSteps.map((text) => ({ text })) : STEPS;
  const hasExhibit = item.exhibit?.lines?.length > 0;
  const off = offPercent(item);

  const sections = [
    ["photos", "Photos", images.length > 0],
    ["case", "The case", true],
    ["statement", "Evidence", hasExhibit],
    ["suspects", "Suspects", item.suspects.length > 0],
    ["mission", "Mission", item.objectives.length > 0],
    ["envelopes", "Envelopes", stages.length > 0 || peek.length > 0],
    ["get", "The kit", true],
    ["faq", "FAQ", true],
  ].filter(([, , show]) => show);

  return (
    <CaseShell title={`${item.title}: Printable mystery | Target Trek Cases`} description={item.tagline} seo={seo} theme={wedding ? "noir wedding" : noir ? "noir" : ""}>
      {noir && <NoirDefs />}
      {/* ---------- the hook ---------- */}
      <header className="hm-hero cd-hero">
        {noir && (
          <>
            <Splatter className="nr-splat--a" />
            <Splatter className="nr-splat--b" />
            <span className="nr-dust" aria-hidden="true" />
          </>
        )}
        {wedding && (
          <>
            <Garland />
            <Mandala className="wd-mandala--hero" />
            <Petals />
          </>
        )}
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
              {noir && <ClassifiedStrip suspects={item.suspects.length} envelopes={stages.length} photos={images.length} />}
            </div>

            <div className="cd-hero-pics">
              <Gallery item={item} images={images} onOpen={setPhoto} />
              {images.length > 0 && <p className="cd-tap">🔍 Tap a photo to look closely</p>}
            </div>

            <div className="cd-hero-buy">
              <div className="cd-buybox">
                <p className="cd-bb-kicker">
                  <span>The full case file</span>
                  {off > 0 && <b>{off}% off</b>}
                </p>
                {item.buyLine && <p className="cd-hook">{item.buyLine}</p>}
                <p className="cd-bb-price">
                  <strong>{price}</strong>
                  {off > 0 && (
                    <>
                      <span className="cf-sr">, regular price </span>
                      <s>{rupees(item.mrpPaise)}</s>
                    </>
                  )}
                </p>
                {off > 0 && <p className="cd-bb-save">You save {rupees(item.mrpPaise - item.pricePaise)} today</p>}
                <Link className="cf-btn cf-btn--block cd-buy-btn" to={checkout}>
                  Get this case
                </Link>
                <DeliveryChecker compact />
                <ul className="cd-bb-trust">
                  <li>{physical ? "📦 Delivered to your door" : "⚡ Instant download"}</li>
                  <li>🔒 Secure payment</li>
                  <li>{physical ? "↩ Replacement if wrong item" : "🚫 Nothing shipped"}</li>
                </ul>
                <p className="cd-bb-pay">UPI · Cards · Net banking</p>
                {noir && <p className="nr-sealed">The ending stays sealed inside the file.</p>}
              </div>
              <OfferBanner offer={offer} slugs={[item.slug]} />
            </div>
          </div>
        </div>
        {noir && <DripEdge className="nr-edge--hero" />}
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

      {wedding && (
        <section className="cd-sec wd-acts-sec" aria-label="The story in three acts">
          <Mandala className="wd-mandala--acts" />
          <div className="cf-wrap">
            <Heading id="wd-acts-h" kicker="One night, three crimes" title="A wedding. A robbery. A murder.">
              Everyone came to celebrate. Someone came to disappear.
            </Heading>
            <ThreeActs />
          </div>
        </section>
      )}

      {/* ---------- every picture: swipe on phones, a grid on wide screens ---------- */}
      {images.length > 0 && (
        <Section id="photos" kicker="Photos from the file" title="Look closely. What do you notice?" lead={noir ? "Move the lens over each photograph. Small things matter here." : undefined}>
          <ul className={`cd-photos cd-photos--${Math.min(images.length, 4)}`}>
            {images.map((image, i) => (
              <li key={image.url}>
                {noir ? (
                  <LensPhoto image={image} index={i} onOpen={setPhoto} />
                ) : (
                  <button type="button" onClick={() => setPhoto(i)} aria-label={`Open picture ${i + 1}${image.alt ? `: ${image.alt}` : ""}`}>
                    <img src={sized(image.url, 640)} alt={image.alt || ""} loading="lazy" />
                    <span>🔍</span>
                  </button>
                )}
                {image.alt && <p>{image.alt}</p>}
              </li>
            ))}
          </ul>
          {images.length > 1 && <p className="cd-swipe" aria-hidden="true">Swipe to see all {images.length} →</p>}
        </Section>
      )}

      {wedding && <RingsDivider />}
      <Section id="case" kicker="The briefing" title="What happened" tint>
        {item.scene && <p className="cd-scene">{item.scene}</p>}
        <div className={`cd-brief${item.victim?.name ? " cd-brief--two" : ""}`}>
          <div className="cd-report">
            <span className="cd-report-tag" aria-hidden="true">
              Confidential
            </span>
            {noir && (
              <>
                <span className="nr-clip" aria-hidden="true" />
                <header className="nr-letterhead">
                  <b>Target Trek Cases</b>
                  <span>Office of Inquiry · Sealed file</span>
                </header>
                <dl className="nr-memo">
                  <div><dt>File</dt><dd>{item.caseNumber ? `Case ${item.caseNumber}` : "Case"}</dd></div>
                  <div><dt>Re</dt><dd>{item.title}</dd></div>
                  <div><dt>Class</dt><dd>Eyes only</dd></div>
                </dl>
              </>
            )}
            {item.story.map((p, i) => (
              <p key={i}>{p}</p>
            ))}
            {noir && (
              <>
                <p className="nr-sign">Filed by the Office of Inquiry. Do not copy. Do not share the ending.</p>
                <Splatter className="nr-splat--paper" />
                <span className="nr-ring" aria-hidden="true" />
              </>
            )}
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

      {/* ---------- what you're paying for: one tabbed block, like a product page ---------- */}
      <Section id="get" kicker="The kit" title={`Inside ${item.title}`} tint>
        <div className="cd-get">
          <Tabs
            label={`About ${item.title}`}
            tabs={[
              {
                id: "included",
                label: "What's included",
                content: (
                  <>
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
                  </>
                ),
              },
              {
                id: "play",
                label: "How to play",
                content: (
                  <>
                    <ol className="cd-steps">
                      {steps.map((s, i) => (
                        <li key={i}>
                          {s.title && <strong>{s.title}</strong>}
                          <span>{s.text}</span>
                        </li>
                      ))}
                    </ol>
                    <p className="sf-golden">Golden rule: if you get stuck, go back to the start of the file and read it again.</p>
                    {item.goodFor && (
                      <p className="cd-goodfor">
                        <strong>Good for</strong>
                        {item.goodFor}
                      </p>
                    )}
                  </>
                ),
              },
            ]}
          />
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

      <Reviews title={`Detectives on the file`} />

      <Section id="faq" kicker="Questions" title={`About ${item.title}`}>
        <div className="hm-faq cd-faq">
          {seo.faq.map(([q, a0]) => { const a = forMode(a0, physical); return (
            <details key={q}>
              <summary>{q}</summary>
              <p>{a}</p>
            </details>
          ); })}
        </div>
      </Section>

      <section className="cd-final" aria-label="Buy this case">
        {noir && <DripEdge className="nr-edge--final" />}
        {wedding && <Garland className="wd-garland--final" />}
        <div className="cf-wrap">
          <span className="hm-stamp" aria-hidden="true">
            Case open
          </span>
          <h2>{item.buyLine || "Ready to open the file?"}</h2>
          <Price item={item} />
          <Link className="cf-btn cf-btn--block cd-buy-btn" to={checkout}>
            Get this case
          </Link>
          <HelpLine />
        </div>
      </section>

      {others.length > 0 && <MoreCases current={item} others={others.slice(0, 3)} offer={offer} />}

      <div className="cf-buybar">
        <Price item={item} />
        <Link className="cf-btn" to={checkout}>
          Get this case
        </Link>
      </div>

      {images.length > 0 && <Lightbox photos={images} index={photo} onChange={setPhoto} />}
    </CaseShell>
  );
}

/* The other cases, laid out like a shelf of files: cover, number, difficulty, what's inside, price, and a two-case price. */
function MoreCases({ current, others, offer }) {
  return (
    <section className="cd-sec cd-more-sec" aria-labelledby="cd-more-h">
      <div className="cf-wrap">
        <Heading id="cd-more-h" kicker="Still on the desk" title={others.length === 1 ? "Another case is waiting" : "Keep investigating"}>
          Every case is a separate file with its own suspects and its own liar. Pick the next one, or open two together.
        </Heading>
        <ul className="cd-more">
          {others.map((c) => {
            const both = quote([current.pricePaise, c.pricePaise], offer);
            const tone = c.level <= 2 ? "easy" : c.level <= 3 ? "med" : "hard";
            const facts = [c.players && `👥 ${c.players} players`, c.duration && `⏱️ ${c.duration}`, c.age && `🎯 Age ${c.age}`].filter(Boolean);
            return (
              <li key={c.slug} className="cd-mc">
                <Link className="cd-mc-pic" to={`/cases/${c.slug}`} tabIndex={-1} aria-hidden="true">
                  {c.cover ? <img src={sized(c.cover.url, 560)} alt="" loading="lazy" /> : <i style={{ background: c.tone }} />}
                  
                  {c.caseNumber && <span className="cd-mc-no">Case {c.caseNumber}</span>}
                  <span className="cd-mc-stamp">Unsolved</span>
                </Link>
                <div className="cd-mc-body">
                  <p className="cd-mc-meta">{[c.place, c.year].filter(Boolean).join(" · ") || "Case file"}</p>
                  <h3>
                    <Link to={`/cases/${c.slug}`}>{c.title}</Link>
                  </h3>
                  <p className="cd-mc-tag">{c.tagline}</p>
                  <div className={`hm-lvl hm-lvl--${tone}`}>
                    <Difficulty item={c} />
                  </div>
                  {facts.length > 0 && (
                    <ul className="hm-chips">
                      {facts.map((f) => (
                        <li key={f}>{f}</li>
                      ))}
                    </ul>
                  )}
                  <div className="cd-mc-foot">
                    <Price item={c} />
                    <Link className="cf-btn" to={`/cases/${c.slug}`}>
                      Read the case
                    </Link>
                  </div>
                  <Link className="cd-mc-pair" to={`/cases/checkout?cases=${current.slug},${c.slug}`}>
                    <span>
                      Get this and <b>{current.title}</b>
                    </span>
                    <strong>
                      {both.discountPaise > 0 && <s>{rupees(both.subtotalPaise)}</s>}
                      {rupees(both.totalPaise)}
                    </strong>
                    {both.discountPaise > 0 && <em>Save {rupees(both.discountPaise)}</em>}
                  </Link>
                </div>
              </li>
            );
          })}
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
