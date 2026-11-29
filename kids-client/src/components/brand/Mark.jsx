import { BRAND_COLORS, MARK } from "./art.js";

/* The square "d" sign, for small spaces. Decorative: put the name in text beside it. */
export default function Mark({ className = "h-10 w-10" }) {
  const { plum, cream, sun } = BRAND_COLORS;
  return (
    <svg viewBox={MARK.viewBox} aria-hidden="true" className={`shrink-0 ${className}`}>
      <rect width="64" height="64" rx="16" fill={plum} />
      <g fill="none" strokeLinecap="round" strokeLinejoin="round">
        <path d={MARK.bowl} stroke={cream} strokeWidth="6.5" />
        <path d={MARK.stem} stroke={cream} strokeWidth="6.5" />
        <path d={MARK.swoosh} stroke={sun} strokeWidth="4" />
      </g>
      <circle cx={MARK.pupil[0]} cy={MARK.pupil[1]} r="3.2" fill={sun} />
    </svg>
  );
}
