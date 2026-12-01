/* Color NAMES only. The values live in src/styles/theme.css. */
const token = (name) => `rgb(var(--${name}) / <alpha-value>)`;
const NAMES = [
  "bg", "surface", "surface-2", "line", "field-line", "ink", "muted",
  "primary", "primary-hover", "on-primary",
  "cta", "cta-hover", "on-cta", "header", "band", "edge", "footer", "orange", "sale",
  "sun", "coral", "mint", "sky", "grape", "on-accent",
  "sun-soft", "coral-soft", "mint-soft", "sky-soft", "grape-soft",
  "success", "danger", "danger-soft",
];

export default {
  content: ["./index.html", "./src/**/*.{js,jsx}"],
  theme: {
    // Replaces Tailwind's palette, so only theme colors can be used.
    colors: { transparent: "transparent", current: "currentColor", ...Object.fromEntries(NAMES.map((n) => [n, token(n)])) },
    extend: {
      fontFamily: {
        display: ["Fredoka", "Nunito", "system-ui", "-apple-system", "sans-serif"],
        body: ["Nunito", "system-ui", "-apple-system", "sans-serif"],
      },
      borderRadius: { blob: "1.25rem" },
      // A loading bar that runs across its track, for waits with no known length.
      keyframes: { slide: { from: { transform: "translateX(-100%)" }, to: { transform: "translateX(300%)" } } },
      animation: { slide: "slide 1s ease-in-out infinite" },
      boxShadow: {
        card: "0 1px 2px rgb(var(--ink) / 0.04), 0 6px 20px -12px rgb(var(--ink) / 0.14)",
        soft: "0 18px 40px -18px rgb(var(--ink) / 0.28)",
        buy: "0 10px 20px -10px rgb(var(--cta) / 0.7)",
      },
    },
  },
  plugins: [],
};
