import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import App from "./App.jsx";
import { captureAttribution } from "./lib/attribution.js";
import { initMetaPixel } from "./lib/metaPixel.js";
import "./styles/index.css";

/*
  Pages are downloaded as they are opened. A tab left open across a new release would ask for files that
  are gone, so it reloads once to get the new ones (once a minute at most, never in a loop).
*/
window.addEventListener("vite:preloadError", () => {
  try {
    if (Date.now() - Number(sessionStorage.getItem("kids.reloaded") || 0) < 60_000) return;
    sessionStorage.setItem("kids.reloaded", String(Date.now()));
  } catch { return; }
  window.location.reload();
});

// Save a Meta-ad visit (?aff=meta, fbclid, paid utm) before anything else, then start the pixel (a no-op without VITE_META_PIXEL_ID).
captureAttribution();
initMetaPixel();

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <App />
  </StrictMode>
);
