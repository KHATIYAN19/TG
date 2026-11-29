/* Color NAMES only. The values live in src/theme/theme.css. */
const token = (name) => `rgb(var(--${name}) / <alpha-value>)`;
const NAMES = [
  "bg", "surface", "surface-2", "line", "field-line", "ink", "body", "muted",
  "primary", "primary-hover", "primary-2", "on-primary", "soft", "soft-line",
  "mark", "mark-ink",
  "danger", "danger-soft", "danger-line",
  "warn", "warn-soft", "warn-line",
  "success", "success-soft",
  "panel-from", "panel-to", "panel-ink", "panel-muted",
];

export default {
  content: ["./index.html", "./src/**/*.{js,jsx}"],
  theme: {
    // Replaces Tailwind's palette, so only theme colors can be used. No `dark:` classes are needed.
    colors: { transparent: "transparent", current: "currentColor", ...Object.fromEntries(NAMES.map((n) => [n, token(n)])) },
    extend: {
      // The same fonts as the main Target Trek site.
      fontFamily: {
        sans: ["Manrope", "ui-sans-serif", "system-ui", "-apple-system", "Segoe UI", "Roboto", "sans-serif"],
        display: ["Bricolage Grotesque", "Manrope", "ui-sans-serif", "system-ui", "sans-serif"],
      },
      boxShadow: { card: "var(--shadow-card)" },
      screens: { xs: "400px", split: "960px" },
    },
  },
  plugins: [],
};
