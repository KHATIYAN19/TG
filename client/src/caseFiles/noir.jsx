/* "Noir" dressing for one case page: blood stains, a magnifying lens, a confidential letter. Decoration only:
   everything is aria-hidden except the photo lens, which is a pointer-only extra on top of the normal photo. */
import { useRef, useState } from "react";
import { sized } from "./evidence.jsx";

/* Cases that get the dark treatment. Others keep the paper look. */
export const NOIR_CASES = new Set(["the-neighbours", "the-last-sangeet"]);
/* Of those, the ones set at a wedding get marigolds, fairy lights and a mandala on top of the blood. */
export const WEDDING_CASES = new Set(["the-last-sangeet"]);

/* One shared roughen filter, so the stains have ragged edges instead of clean circles. */
export function NoirDefs() {
  return (
    <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden="true" focusable="false">
      <filter id="nr-rough" x="-20%" y="-20%" width="140%" height="140%">
        <feTurbulence type="fractalNoise" baseFrequency=".05" numOctaves="3" seed="7" result="n" />
        <feDisplacementMap in="SourceGraphic" in2="n" scale="9" />
      </filter>
    </svg>
  );
}

/* A splatter with streaks and one slow drip. Colour comes from `color` in CSS. */
export function Splatter({ className = "" }) {
  return (
    <svg className={`nr-splat ${className}`} viewBox="0 0 200 200" aria-hidden="true" focusable="false">
      <g filter="url(#nr-rough)" fill="currentColor">
        <circle cx="100" cy="100" r="30" />
        <circle cx="142" cy="78" r="11" />
        <circle cx="62" cy="60" r="9" />
        <circle cx="158" cy="128" r="7" />
        <circle cx="48" cy="128" r="12" />
        <circle cx="118" cy="162" r="8" />
        <circle cx="84" cy="176" r="5" />
        <circle cx="172" cy="58" r="4" />
        <circle cx="28" cy="92" r="5" />
        <circle cx="128" cy="40" r="6" />
        <path d="M100 88 L178 54 L106 112 Z" />
        <path d="M92 106 L26 152 L98 116 Z" />
        <path d="M96 122 q5 34 0 52 q-1 8 -4 0 q-3 -22 -2 -52 Z" className="nr-run" />
      </g>
    </svg>
  );
}

/* Blood running down from the top edge of a section. */
const DRIPS = [[40, 34], [120, 62], [205, 26], [290, 48], [380, 78], [470, 30], [545, 56], [640, 40], [720, 70], [810, 28], [890, 52], [985, 82], [1070, 36], [1150, 58]];
export function DripEdge({ className = "" }) {
  return (
    <svg className={`nr-edge ${className}`} viewBox="0 0 1200 96" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <g filter="url(#nr-rough)" fill="currentColor">
        <rect x="-10" y="-6" width="1220" height="18" />
        {DRIPS.map(([x, h], i) => (
          <path key={x} className="nr-drip" style={{ animationDelay: `${(i % 5) * 0.35}s` }} d={`M${x - 4} 8 V${h} a4.5 4.5 0 0 0 9 0 V8 Z`} />
        ))}
      </g>
    </svg>
  );
}

/* A brass magnifying glass resting on the board. It is only decoration: it stays where it is. */
export function HeroLens({ children }) {
  return (
    <div className="nr-lensarea">
      {children}
      <div className="nr-glass" aria-hidden="true">
        <i className="nr-glass-ring" />
        <i className="nr-glass-glare" />
        <i className="nr-glass-handle" />
      </div>
    </div>
  );
}

/* A photo that shows a round zoomed circle under the mouse. Touch and keyboard still just open it. */
const ZOOM = 2.6;
const LENS = 150;
export function LensPhoto({ image, index, onOpen }) {
  const img = useRef(null);
  const lens = useRef(null);
  const [armed, setArmed] = useState(false);

  const move = (e) => {
    if (e.pointerType !== "mouse" || !img.current || !lens.current) return;
    const el = img.current;
    const r = el.getBoundingClientRect();
    const nw = el.naturalWidth || r.width;
    const nh = el.naturalHeight || r.height;
    // the picture is letterboxed inside its frame (object-fit: contain)
    const k = Math.min(r.width / nw, r.height / nh);
    const dw = nw * k;
    const dh = nh * k;
    const ox = (r.width - dw) / 2;
    const oy = (r.height - dh) / 2;
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    const inside = x >= ox && x <= ox + dw && y >= oy && y <= oy + dh;
    const s = lens.current.style;
    s.opacity = inside ? 1 : 0;
    s.transform = `translate(${x - LENS / 2}px, ${y - LENS / 2}px)`;
    s.backgroundSize = `${dw * ZOOM}px ${dh * ZOOM}px`;
    s.backgroundPosition = `${LENS / 2 - (x - ox) * ZOOM}px ${LENS / 2 - (y - oy) * ZOOM}px`;
  };
  const leave = () => lens.current && (lens.current.style.opacity = 0);

  return (
    <button
      type="button"
      className="nr-lensphoto"
      onClick={() => onOpen(index)}
      onPointerEnter={() => setArmed(true)}
      onPointerMove={move}
      onPointerLeave={leave}
      aria-label={`Open picture ${index + 1}${image.alt ? `: ${image.alt}` : ""}`}
    >
      <img ref={img} src={sized(image.url, 640)} alt={image.alt || ""} loading="lazy" />
      {armed && <span ref={lens} className="nr-lens" style={{ backgroundImage: `url(${sized(image.url, 1400)})` }} aria-hidden="true" />}
      <span className="nr-lens-hint" aria-hidden="true">🔍</span>
    </button>
  );
}

/* Counts that come from the case itself: nothing here is invented. */
export function ClassifiedStrip({ suspects, envelopes, photos }) {
  const parts = [
    suspects > 0 && `${suspects} suspects`,
    envelopes > 0 && `${envelopes} sealed envelopes`,
    photos > 0 && `${photos} photographs`,
    "1 truth",
  ].filter(Boolean);
  return (
    <p className="nr-strip">
      <b>Classified</b>
      {parts.map((p) => (
        <span key={p}>{p}</span>
      ))}
    </p>
  );
}

/* ---------- the wedding dressing: all decoration, aria-hidden ---------- */

/* A strand of marigolds hung across the top, a few of them stained. Flowers are drawn once and repeated. */
const BLOOMS = Array.from({ length: 26 }, (_, i) => i);
export function Garland({ className = "" }) {
  return (
    <svg className={`wd-garland ${className}`} viewBox="0 0 1300 90" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <path d="M0 8 Q 325 70 650 8 T 1300 8" className="wd-thread" />
      {BLOOMS.map((i) => {
        const x = (i / (BLOOMS.length - 1)) * 1300;
        const y = 8 + 34 * Math.sin(((x % 650) / 650) * Math.PI);
        const stained = i === 5 || i === 13 || i === 20;
        return (
          <g key={i} transform={`translate(${x} ${y})`}>
            <g className={`wd-bloom${stained ? " wd-bloom--blood" : ""}`} style={{ animationDelay: `${(i % 7) * 0.4}s` }}>
              <circle r="13" className="wd-p1" />
              <circle r="8.5" className="wd-p2" />
              <circle r="4" className="wd-p3" />
              <path d={`M0 12 v${14 + (i % 4) * 5}`} className="wd-tassel" />
            </g>
          </g>
        );
      })}
    </svg>
  );
}

/* Petals drifting down, a few dark red. */
export function Petals() {
  return (
    <span className="wd-petals" aria-hidden="true">
      {Array.from({ length: 14 }, (_, i) => (
        <i key={i} style={{ left: `${(i * 37) % 100}%`, animationDelay: `${(i * 1.7) % 11}s`, animationDuration: `${11 + (i % 5) * 2.5}s` }} className={i % 4 === 3 ? "wd-petal wd-petal--red" : "wd-petal"} />
      ))}
    </span>
  );
}

/* A faint mandala behind a section, drawn from rotated ellipses. */
export function Mandala({ className = "" }) {
  return (
    <svg className={`wd-mandala ${className}`} viewBox="-100 -100 200 200" aria-hidden="true" focusable="false">
      <g fill="none" stroke="currentColor" strokeWidth="1">
        {Array.from({ length: 16 }, (_, i) => (
          <ellipse key={i} rx="14" ry="62" transform={`rotate(${i * 22.5})`} />
        ))}
        {Array.from({ length: 12 }, (_, i) => (
          <circle key={i} r="5" cy="-78" transform={`rotate(${i * 30})`} />
        ))}
        <circle r="30" />
        <circle r="92" />
        <circle r="98" strokeDasharray="2 5" />
      </g>
    </svg>
  );
}

/* A divider between sections: two small rings and a line. */
export function RingsDivider() {
  return (
    <div className="wd-divider" aria-hidden="true">
      <i />
      <span>
        <b />
        <b />
      </span>
      <i />
    </div>
  );
}

/* The three things that happen in this story, taken from the case's own briefing. */
const ACTS = [
  { icon: "💍", kicker: "Act one", title: "The wedding", text: "Aanya weds Rohan on 14 February. At the Sangeet the groom quarrels with the bride, then drives away with his best man.", tone: "gold" },
  { icon: "💎", kicker: "Act two", title: "The robbery", text: "The strong room at Villa Aranya is opened and emptied: ₹3.8 crore of jewellery, gone. Only a few people had the code.", tone: "plum" },
  { icon: "🔥", kicker: "Act three", title: "The murder", text: "By dawn a black SUV is burning in an abandoned mill, with a body in the driver's seat. Whose body is it?", tone: "blood" },
];
export function ThreeActs() {
  return (
    <ol className="wd-acts">
      {ACTS.map((a) => (
        <li key={a.title} className={`wd-act wd-act--${a.tone}`}>
          <span className="wd-act-icon" aria-hidden="true">{a.icon}</span>
          <small>{a.kicker}</small>
          <h3>{a.title}</h3>
          <p>{a.text}</p>
        </li>
      ))}
    </ol>
  );
}
