/* The evidence-board pieces shared by the home page and each case page. Everything shown comes from the case's own details. */
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import "./evidence.css";

/* Cloudinary can send a phone a much smaller picture. Other links are used as they are. */
export const sized = (url, width) => {
  if (!url) return url;
  if (url.includes("res.cloudinary.com") && url.includes("/image/upload/")) return url.replace("/image/upload/", `/image/upload/f_auto,q_auto,c_limit,w_${width}/`);
  // our own pictures: the server makes (and keeps) a smaller copy, ~60 KB instead of ~500 KB
  if (url.includes("/api/case-files/media/") && !url.includes("?")) return `${url}?w=${width}`;
  return url;
};

/* "Envelope A: The Morning After" -> ["Envelope A", "The Morning After"] */
const stageParts = (title) => {
  const at = title.indexOf(":");
  return at > 0 ? [title.slice(0, at).trim(), title.slice(at + 1).trim()] : ["", title];
};

export function Heading({ id, kicker, title, children }) {
  return (
    <div className="hm-heading">
      <p>{kicker}</p>
      <h2 id={id}>{title}</h2>
      {children && <div>{children}</div>}
    </div>
  );
}

/* Up to three pinned photos joined by red string. With `onOpen`, tapping one opens it. */
export function PinBoard({ photos, note, onOpen, fallback }) {
  const shown = photos.slice(0, 3);
  return (
    <div className={`hm-board hm-board--${Math.max(shown.length, 1)}`}>
      {shown.length > 1 && (
        <svg className="hm-string" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <path d="M24 12 L74 20 L48 62 L24 12" />
        </svg>
      )}
      {shown.length
        ? shown.map((photo, i) => {
            const picture = <img src={sized(photo.url, i ? 420 : 640)} alt={photo.alt || "Evidence from the case"} />;
            return (
              <figure key={photo.url} className={`hm-photo hm-photo--${i + 1}`}>
                {onOpen ? (
                  <button type="button" onClick={() => onOpen(i)} aria-label={`Look closely: ${photo.alt || `picture ${i + 1}`}`}>
                    {picture}
                  </button>
                ) : (
                  picture
                )}
              </figure>
            );
          })
        : fallback}
      {note && (
        <span className="hm-sticky" aria-hidden="true">
          {note}
        </span>
      )}
    </div>
  );
}

/* Full-screen picture viewer: arrows, swipe and Escape. `index` is null when closed. */
export function Lightbox({ photos, index, onChange }) {
  const dialog = useRef(null);
  const touch = useRef(null);
  const open = index !== null;

  useEffect(() => {
    const node = dialog.current;
    if (!node) return;
    if (open && !node.open) node.showModal();
    if (!open && node.open) node.close();
  }, [open]);

  const step = (by) => onChange((index + by + photos.length) % photos.length);
  const photo = open ? photos[index] : null;

  return (
    <dialog
      ref={dialog}
      className="hm-light"
      aria-label="Evidence photo"
      onClose={() => onChange(null)}
      onClick={(e) => e.target === dialog.current && onChange(null)}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight") step(1);
        if (e.key === "ArrowLeft") step(-1);
      }}
      onTouchStart={(e) => (touch.current = e.touches.length === 1 ? e.touches[0].clientX : null)}
      onTouchEnd={(e) => {
        const moved = touch.current === null ? 0 : e.changedTouches[0].clientX - touch.current;
        if (Math.abs(moved) > 50 && photos.length > 1) step(moved < 0 ? 1 : -1);
      }}
    >
      {photo && (
        <>
          <button type="button" className="hm-light-close" onClick={() => onChange(null)}>
            Close ✕
          </button>
          <img src={sized(photo.url, 1400)} alt={photo.alt || ""} />
          <div className="hm-light-bar">
            {photos.length > 1 && (
              <button type="button" onClick={() => step(-1)} aria-label="Previous picture">
                ←
              </button>
            )}
            <p>
              {photo.alt}
              <span>
                {index + 1} of {photos.length}
              </span>
            </p>
            {photos.length > 1 && (
              <button type="button" onClick={() => step(1)} aria-label="Next picture">
                →
              </button>
            )}
          </div>
        </>
      )}
    </dialog>
  );
}

/* A real exhibit with its later lines blacked out, to be uncovered one by one. */
export function RedactedExhibit({ exhibit, after, to, action }) {
  const [shown, setShown] = useState(Math.max(Math.min(2, exhibit.lines.length - 1), 1));
  const left = exhibit.lines.length - shown;
  return (
    <figure className="hm-doc">
      <figcaption>
        <span>{exhibit.label}</span>
        {exhibit.title}
      </figcaption>
      <div aria-live="polite">
        {exhibit.lines.map((line, i) =>
          i < shown ? (
            <p key={i} className={/^Q[.:]/.test(line) ? "hm-q" : ""}>
              {line}
            </p>
          ) : (
            // the black bar stands in for the words: nothing to read until it is uncovered
            <p key={i} className="hm-redacted">
              <span aria-hidden="true" style={{ width: `${Math.min(100, 35 + line.length)}%` }} />
              <b className="cf-sr">Hidden line</b>
            </p>
          )
        )}
      </div>
      {left > 0 ? (
        <button type="button" className="cf-btn cf-btn--block" onClick={() => setShown((n) => n + 1)}>
          Uncover the next line ({left} left)
        </button>
      ) : (
        <div className="hm-after">
          <p>{after}</p>
          <Link className="cf-btn cf-btn--block" to={to}>
            {action}
          </Link>
        </div>
      )}
    </figure>
  );
}

/* Suspect files that open on tap. */
export function SuspectFiles({ suspects }) {
  const [open, setOpen] = useState(() => new Set());
  const flip = (i) =>
    setOpen((before) => {
      const next = new Set(before);
      if (!next.delete(i)) next.add(i);
      return next;
    });
  return (
    <ul className="hm-suspects">
      {suspects.map((s, i) => (
        <li key={i}>
          <button type="button" className={`hm-suspect${open.has(i) ? " on" : ""}`} onClick={() => flip(i)} aria-expanded={open.has(i)}>
            <span className="hm-mug" aria-hidden="true">
              <svg viewBox="0 0 64 64">
                <circle cx="32" cy="23" r="13" />
                <path d="M7 64c2-17 12-24 25-24s23 7 25 24z" />
              </svg>
              <b>?</b>
            </span>
            <span className="hm-sus-name">{s.name}</span>
            <span className="hm-sus-role">{s.role}</span>
            {open.has(i) ? <span className="hm-sus-note">{s.note}</span> : <span className="hm-sus-tap">Open file</span>}
          </button>
        </li>
      ))}
    </ul>
  );
}

export function PinnedQuestions({ questions }) {
  return (
    <ol className="hm-notes">
      {questions.map((q, i) => (
        <li key={i}>
          <span aria-hidden="true">?</span>
          {q}
        </li>
      ))}
    </ol>
  );
}

export function Envelopes({ stages }) {
  return (
    <ol className="hm-envelopes">
      {stages.map((stage, i) => {
        const [label, name] = stageParts(stage.title);
        return (
          <li key={i}>
            <span className="hm-flap" aria-hidden="true">
              <b>{i + 1}</b>
            </span>
            <div>
              {label && <small>{label}</small>}
              <h3>{name}</h3>
              <p>{stage.text}</p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export function ClueTags({ lines, label }) {
  return (
    <ul className="hm-tags" aria-label={label}>
      {lines.map((line) => (
        <li key={line}>{line}</li>
      ))}
    </ul>
  );
}
