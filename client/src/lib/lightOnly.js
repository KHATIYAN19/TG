/*
  The website is light only.

  Many pages still read the saved "theme" value (and the classes on <html>) to
  decide how to draw themselves. Pinning both to "light" before React renders
  means a visitor who chose dark in the past gets the light site too.
*/
try {
  window.localStorage.setItem("theme", "light");
} catch {
  /* storage blocked: every theme reader already falls back to light */
}

const root = document.documentElement;
root.classList.remove("dark");
root.setAttribute("data-theme", "light");
root.style.colorScheme = "light";
