/*
  THE thedoodle LOGO, as drawing instructions. This is the only place it is drawn: the website
  (Wordmark.jsx, Mark.jsx) and the files in public/ (npm run brand) are all made from here.
  The lettering is its own line drawing, not a font, so it looks the same everywhere.
*/
export const BRAND_COLORS = Object.freeze({ plum: "#752670", ink: "#281830", sun: "#FBC626", cream: "#FFFBF3", white: "#FFFFFF" });

/* A round letter body of radius 20, centred on x. The x-height runs from y 50 to 90. */
const round = (x) => `M${x - 20} 70a20 20 0 1 0 40 0a20 20 0 1 0-40 0`;

export const WORDMARK = Object.freeze({
  viewBox: "0 8 478 118",
  stroke: 11.5,
  the: [
    "M16 32V76Q16 90 31 89", "M6 52H30", // t
    "M49 22V90", "M49 69C49 57 57 50 66 50S83 57 83 69V90", // h
    "M103 70H143A20 20 0 1 0 137 84", // e
  ],
  doodle: [
    round(184), "M204 22V90", // d
    round(244), round(301), // o o
    round(358), "M378 22V90", // d
    "M399 22V78Q399 90 410 89", // l
    "M427 70H467A20 20 0 1 0 461 84", // e
  ],
  // The two o's look up and to the side, as if curious.
  pupils: [[249, 65], [306, 65]],
  swoosh: "M172 111C224 101 282 117 336 108S420 99 462 109",
});

/* The square sign: a "d" drawn in one go, a curious dot inside, and the same swoosh. */
export const MARK = Object.freeze({
  viewBox: "0 0 64 64",
  bowl: "M39 31.500A12 12 0 1 0 39 41",
  stem: "M39 13V43Q39.500 48 45 46.500",
  pupil: [31, 32.500],
  swoosh: "M13 55.500C21 51.500 29 58 37 54.500S47 52 52 54",
});

/* Standalone SVG text, for files and for places outside React. */
export const markSvg = ({ rounded = true, inset = 0 } = {}) => {
  const { plum, cream, sun } = BRAND_COLORS;
  const inner = `<g fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="${MARK.bowl}" stroke="${cream}" stroke-width="6.5"/><path d="${MARK.stem}" stroke="${cream}" stroke-width="6.5"/><path d="${MARK.swoosh}" stroke="${sun}" stroke-width="4"/></g><circle cx="${MARK.pupil[0]}" cy="${MARK.pupil[1]}" r="3.2" fill="${sun}"/>`;
  // inset shrinks the drawing inside a full-bleed square, for icons that phones crop to a circle.
  const body = inset ? `<g transform="translate(${32 * inset} ${32 * inset}) scale(${1 - inset})">${inner}</g>` : inner;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${MARK.viewBox}"><rect width="64" height="64" rx="${rounded ? 16 : 0}" fill="${plum}"/>${body}</svg>`;
};

export const wordmarkGroup = (onDark = false) => {
  const { plum, ink, sun, white } = BRAND_COLORS;
  const the = onDark ? white : ink;
  const doodle = onDark ? white : plum;
  const lines = (paths, color) => paths.map((d) => `<path d="${d}" stroke="${color}"/>`).join("");
  return `<g fill="none" stroke-width="${WORDMARK.stroke}" stroke-linecap="round" stroke-linejoin="round">${lines(WORDMARK.the, the)}${lines(WORDMARK.doodle, doodle)}<path d="${WORDMARK.swoosh}" stroke="${sun}" stroke-width="7"/></g>${WORDMARK.pupils.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="6.5" fill="${doodle}"/>`).join("")}`;
};

export const wordmarkSvg = (onDark = false) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${WORDMARK.viewBox}" role="img" aria-label="thedoodle">${wordmarkGroup(onDark)}</svg>`;
