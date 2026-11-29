import plugin from "tailwindcss/plugin";

export default {
  content: [
    "./index.html",
    "./src/**/*.{js,jsx}",
  ],
  // The site is light only. `dark:` classes are tied to a `.dark` class that
  // src/lib/lightOnly.js never lets onto the page, so they cannot activate
  // (not even from the phone's own dark mode).
  darkMode: "class",
  theme: {
    extend: {
      fontFamily: {
        inter: ['Inter', 'sans-serif'],
      },
    },
  },
  plugins: [
    // `dk:` classes are the old dark theme. The selector matches nothing.
    plugin(({ addVariant }) => {
      addVariant("dk", ".tt-no-dark &");
    }),
  ],
}
