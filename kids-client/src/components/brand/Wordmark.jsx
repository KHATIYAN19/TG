import { BRAND_COLORS, WORDMARK } from "./art.js";

/* "thedoodle", drawn. Give it a height with className; the width follows. */
export default function Wordmark({ onDark, className = "h-8", title = "thedoodle" }) {
  const { plum, ink, sun, white } = BRAND_COLORS;
  const doodle = onDark ? white : plum;
  return (
    <svg viewBox={WORDMARK.viewBox} role="img" aria-label={title} className={`w-auto ${className}`}>
      <g fill="none" strokeWidth={WORDMARK.stroke} strokeLinecap="round" strokeLinejoin="round">
        {WORDMARK.the.map((d) => <path key={d} d={d} stroke={onDark ? white : ink} />)}
        {WORDMARK.doodle.map((d) => <path key={d} d={d} stroke={doodle} />)}
        <path d={WORDMARK.swoosh} stroke={sun} strokeWidth="7" />
      </g>
      {WORDMARK.pupils.map(([x, y]) => <circle key={x} cx={x} cy={y} r="6.5" fill={doodle} />)}
    </svg>
  );
}
