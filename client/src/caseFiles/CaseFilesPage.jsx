import { useCallback, useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { getShop, peekShop, prefetchShop, messageOf } from "./api";
import { DEFAULT_CONTENTS, STEPS, PLAY_WAYS, EVIDENCE_TYPES, TRUST_POINTS, ORDERS_SOLD, rupees } from "./content";
import { CaseShell, CaseCover, Difficulty, Price } from "./shared";
import { listingSeo, SHOP_FAQ } from "./seo.js";
import { SUPPORT_EMAIL } from "./CaseChrome.jsx";
import OfferBanner from "./OfferBanner.jsx";
import { sized, Heading, PinBoard, RedactedExhibit, SuspectFiles, PinnedQuestions, Envelopes, ClueTags } from "./evidence.jsx";

/*
  THE HOME PAGE: an evidence board.
  The teasers (statement, suspects, questions, envelopes) are the first published case's own public details, so
  they update when that case is edited in the admin. A block with nothing to show is left out.
*/

export default function CaseFilesPage() {
  const [shop, setShop] = useState(() => {
    const known = peekShop("/"); // last answer, so a reload paints at once
    return known ? { cases: known.data, offer: known.offer } : null;
  }); // { cases, offer }
  const [lead, setLead] = useState(null); // full details of the first case
  const [error, setError] = useState("");

  const load = useCallback(() => {
    setError("");
    getShop("/")
      .then((body) => setShop({ cases: body.data, offer: body.offer }))
      .catch((e) => setError(messageOf(e, "We couldn't load the cases.")));
  }, []);
  useEffect(load, [load]);

  const cases = shop?.cases;
  const first = cases?.[0]?.slug;
  useEffect(() => {
    if (!first) return;
    // Only the teasers need this: if it fails, the rest of the page still works.
    getShop(`/${encodeURIComponent(first)}`).then((body) => setLead(body.data)).catch(() => {});
  }, [first]);

  /* "How it works" and "Cases" in the header point at a section. Run again once content has pushed it into place. */
  const { hash, key } = useLocation();
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView();
  }, [hash, key, cases, lead]);

  const casePath = lead ? `/cases/${lead.slug}` : "";

  return (
    <CaseShell
      title="Target Trek Cases: Printable mystery games"
      description="Everyone has an alibi. Someone is lying. Download a printable mystery, study the evidence and work out who did it."
      noindex={Boolean(cases && !cases.length)}
      seo={cases?.length ? listingSeo(cases) : null}
    >
      <Hero featured={cases?.[0]} lead={lead} />

      <ul className="hm-trust" aria-label="Why people like it">
        {TRUST_POINTS.map(([icon, text]) => (
          <li key={text}>
            <span aria-hidden="true">{icon}</span> {text}
          </li>
        ))}
      </ul>

      <section className="hm-sec" id="cases" aria-labelledby="hm-cases-h">
        <div className="cf-wrap">
          <Heading id="hm-cases-h" kicker="Where most detectives start" title={cases?.length === 1 ? "The open case" : "Open cases"}>
            Pick a file. Nobody has told you the ending yet.
          </Heading>
          {error ? (
            <div className="hm-state" role="alert">
              <p>{error}</p>
              <button type="button" className="cf-btn" onClick={load}>
                Try again
              </button>
            </div>
          ) : !cases ? (
            <p className="hm-state" role="status">
              Opening the files…
            </p>
          ) : !cases.length ? (
            <p className="hm-state">No cases are open yet. Please check back soon.</p>
          ) : (
            <>
              {cases.length > 1 && <OfferBanner offer={shop.offer} />}
              <ul className={`hm-cases${cases.length === 1 ? " hm-cases--one" : cases.length === 2 ? " hm-cases--two" : ""}`}>
                {cases.map((item) => (
                  <CaseCard key={item.slug} item={item} bestseller={!!item.bestseller} />
                ))}
              </ul>
            </>
          )}
        </div>
      </section>

      <section className="hm-sec hm-tint" aria-labelledby="hm-file-h">
        <div className="cf-wrap">
          <Heading id="hm-file-h" kicker="What's in the case file?" title="Real evidence. You just print it.">
            Every case is built from the kind of material an investigator would actually get.
          </Heading>
          <ul className="hm-evtypes">
            {EVIDENCE_TYPES.map(([icon, label]) => (
              <li key={label}>
                <span aria-hidden="true">{icon}</span>
                {label}
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="hm-sec" aria-labelledby="hm-play-h">
        <div className="cf-wrap">
          <Heading id="hm-play-h" kicker="Who is it for?" title="Play it your way">
            One case, any table. Everyone reads a different piece of the file.
          </Heading>
          <ul className="hm-play">
            {PLAY_WAYS.map(([icon, title, text]) => (
              <li key={title} className="cf-conf">
                <span aria-hidden="true">{icon}</span>
                <h3>{title}</h3>
                <p>{text}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="hm-sec" id="how" aria-labelledby="hm-how-h">
        <div className="cf-wrap">
          <Heading id="hm-how-h" kicker="Your investigation" title="How it works" />
          <ol className="hm-steps">
            {STEPS.map((step) => (
              <li key={step.title}>
                <h3>{step.title}</h3>
                <p>{step.text}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="hm-sec hm-tint" aria-labelledby="hm-happy-h">
        <div className="cf-wrap hm-happy cf-conf">
          <div className="hm-happy-num" aria-hidden="true">
            {ORDERS_SOLD}
            <small>orders solved</small>
          </div>
          <div>
            <p className="hm-stars" aria-hidden="true">
              ★★★★★
            </p>
            <h2 id="hm-happy-h">{ORDERS_SOLD} order delivered, and the detectives are happy</h2>
            <p>
              Real people have already printed a case, spread it across a table and argued over who did it. Yours could be
              next.
            </p>
          </div>
        </div>
      </section>

      {lead?.exhibit?.lines?.length > 0 && <Statement lead={lead} />}
      {lead?.suspects?.length > 0 && <Suspects lead={lead} />}

      {lead?.objectives?.length > 0 && (
        <section className="hm-sec hm-cork" aria-labelledby="hm-q-h">
          <div className="cf-wrap">
            <Heading id="hm-q-h" kicker="Pinned to the board" title="Questions nobody has answered">
              Crack all of them before you open the solution.
            </Heading>
            <PinnedQuestions questions={lead.objectives} />
          </div>
        </section>
      )}

      <Inside lead={lead} />

      <section className="hm-sec cf-seo" id="occasions" aria-labelledby="cf-seo-h">
        <div className="cf-wrap">
          <Heading id="cf-seo-h" kicker="Murder mystery games in India" title="A mystery for every kind of evening" />
          <div className="cf-seo-grid">
            <article>
              <h3>Date night at home</h3>
              <p>A printable mystery for couples is a screen-free date: two people, one table, one liar. Split the evidence, compare notes and see who spots the clue first.</p>
            </article>
            <article>
              <h3>Game night and parties</h3>
              <p>A ready-made murder mystery party game for two to six friends. No host and no preparation: print the case file, hand out the papers and argue it out.</p>
            </article>
            <article>
              <h3>Birthdays and gifts</h3>
              <p>A different kind of gift for mystery lovers. It is a digital gift, delivered the moment you pay, so it works even at the last minute. Print it and wrap the pages in a folder.</p>
            </article>
            <article>
              <h3>Family weekends</h3>
              <p>Spread the case on the floor and let everyone play detective. Pick a lower difficulty for a first case; every case is its own story with its own suspects.</p>
            </article>
          </div>
          <p className="hm-small">
            Each case is a printable PDF with FIRs, forensic reports, bank statements, phone chats and suspect interviews, plus a separate hints and solution file. Prices are in rupees, paid once by UPI, card or net banking. Nothing is shipped.
          </p>
        </div>
      </section>

      <section className="hm-sec" id="faq" aria-labelledby="hm-faq-h">
        <div className="cf-wrap hm-faq-wrap">
          <Heading id="hm-faq-h" kicker="Questions?" title="Answered." />
          <div className="hm-faq">
            {SHOP_FAQ.map(([q, a]) => (
              <details key={q}>
                <summary>{q}</summary>
                <p>{a}</p>
              </details>
            ))}
          </div>
          <p className="hm-small">
            All sales are final for digital downloads. See our <Link to="/refund-policy">Refund Policy</Link>.
          </p>
        </div>
      </section>

      <section className="hm-vision" aria-label="Our promise">
        <div className="cf-wrap">
          <p className="hm-kicker-q">Entertainment that makes you think</p>
          <p className="hm-quote">Sharpen your observation. Challenge your mind. Uncover the truth.</p>
        </div>
      </section>

      <section className="hm-final" aria-labelledby="hm-final-h">
        <div className="cf-wrap">
          <span className="hm-stamp" aria-hidden="true">
            Case open
          </span>
          <h2 id="hm-final-h">{lead?.buyLine || "The file is waiting. Solve your first case."}</h2>
          {lead ? (
            <Link className="cf-btn hm-big" to={casePath}>
              Open the case
            </Link>
          ) : (
            <a className="cf-btn hm-big" href="#cases">
              See the cases
            </a>
          )}
        </div>
      </section>
    </CaseShell>
  );
}

function Hero({ featured, lead }) {
  const photos = lead?.images?.length ? lead.images.slice(0, 3) : featured?.cover ? [featured.cover] : [];
  return (
    <header className="hm-hero cf-conf">
      <div className="cf-wrap hm-hero-grid">
        <div className="hm-hero-text">
          <p className="hm-flag">
            <i aria-hidden="true" /> Confidential · Case file
          </p>
          <h1>
            Everyone has an alibi. <em>Someone is lying.</em>
          </h1>
          <p className="hm-lead">
            Open the file, study the evidence and catch the one detail that doesn&apos;t fit. Then say who did it, before you
            read the solution.
          </p>
          {featured && (
            <p className="hm-teletype">
              <span>
                {featured.caseNumber ? `Case ${featured.caseNumber}` : "Latest case"} · {featured.title}
              </span>
              {featured.tagline}
            </p>
          )}
          <div className="hm-actions">
            {featured ? (
              <Link className="cf-btn hm-big" to={`/cases/${featured.slug}`}>
                Open this case · {rupees(featured.pricePaise)}
              </Link>
            ) : (
              <a className="cf-btn hm-big" href="#cases">
                See the cases
              </a>
            )}
            <a className="cf-btn cf-btn--ghost hm-big" href="#how">
              How it works
            </a>
          </div>
          <p className="hm-proof">
            <span aria-hidden="true">★★★★★</span> <b>{ORDERS_SOLD} order sold</b> · loved by our detectives
          </p>
        </div>

        <PinBoard
          photos={photos}
          note="Who is lying?"
          fallback={<CaseCover item={{ ...(featured || { title: "The first case", tone: "#1f4e5f" }), cover: null }} large />}
        />
      </div>
    </header>
  );
}

function Statement({ lead }) {
  return (
    <section className="hm-sec" aria-labelledby="hm-st-h">
      <div className="cf-wrap hm-split">
        <Heading id="hm-st-h" kicker="Try it now" title="Read one piece of evidence">
          This is from <b>{lead.title}</b>. Uncover it line by line. What bothers you?
        </Heading>
        <RedactedExhibit
          exhibit={lead.exhibit}
          after="Something not sitting right? The rest of the evidence is in the file."
          to={`/cases/${lead.slug}`}
          action="Investigate this case"
        />
      </div>
    </section>
  );
}

function Suspects({ lead }) {
  return (
    <section className="hm-sec hm-tint" aria-labelledby="hm-sus-h">
      <div className="cf-wrap">
        <Heading id="hm-sus-h" kicker="Persons of interest" title={`${lead.suspects.length} suspects. Who would you question first?`}>
          Tap a file to see what&apos;s against them.
        </Heading>
        <SuspectFiles suspects={lead.suspects} />
      </div>
    </section>
  );
}

function CaseCard({ item, bestseller = false }) {
  const tone = item.level <= 2 ? "easy" : item.level <= 3 ? "med" : "hard";
  return (
    <li className="hm-case cf-conf" onPointerEnter={() => prefetchShop(`/${encodeURIComponent(item.slug)}`)} onFocus={() => prefetchShop(`/${encodeURIComponent(item.slug)}`)}>
      <div className="hm-case-pic">
        <CaseCover item={item.cover ? { ...item, cover: { ...item.cover, url: sized(item.cover.url, 640) } } : item} />
        {bestseller && <span className="hm-best">★ Bestseller</span>}
        {item.caseNumber && <span className="hm-case-no">Case {item.caseNumber}</span>}
        <span className="hm-stamp" aria-hidden="true">
          Unsolved
        </span>
      </div>
      <div className="hm-case-body">
        <span className={`hm-lvl hm-lvl--${tone}`}>
          <Difficulty item={item} />
        </span>
        <h3>
          <Link to={`/cases/${item.slug}`}>{item.title}</Link>
        </h3>
        <p>{item.tagline}</p>
        <ul className="hm-chips">
          {[item.players && `👥 ${item.players} players`, item.duration && `⏱️ ${item.duration}`, item.age && `🎯 ${item.age}`]
            .filter(Boolean)
            .map((chip) => (
              <li key={chip}>{chip}</li>
            ))}
        </ul>
        <div className="hm-case-foot">
          <Price item={item} />
          <span className="cf-btn" aria-hidden="true">
            Open case →
          </span>
        </div>
      </div>
    </li>
  );
}

/* The first case's envelopes and clues; until it has some, the usual contents of a case. */
function Inside({ lead }) {
  const stages = lead?.stages || [];
  const peek = lead?.peek || [];
  return (
    <section className="hm-sec hm-tint" aria-labelledby="hm-in-h">
      <div className="cf-wrap">
        <Heading id="hm-in-h" kicker="Sealed evidence" title={stages.length ? `${stages.length} envelopes. Open them in order.` : "What's inside a case"}>
          {stages.length ? "Each one changes what you thought you knew." : undefined}
        </Heading>
        {stages.length > 0 ? (
          <Envelopes stages={stages} />
        ) : (
          <ul className="hm-contents">
            {DEFAULT_CONTENTS.map((c) => (
              <li key={c.title}>
                <h3>{c.title}</h3>
                <p>{c.text}</p>
              </li>
            ))}
          </ul>
        )}
        {peek.length > 0 && <ClueTags lines={peek} label={`Inside ${lead.title}`} />}
      </div>
    </section>
  );
}
