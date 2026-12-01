/*
  Where each page is scrolled to, for the whole site (pages must not scroll to the top by themselves).
    a new page            starts at the top
    Back and Forward      return to where that page was left
    a filter on one page  leaves the page where it is
  The router's own <ScrollRestoration> isn't enough: our pages load their content after they open, so
  on Back the page is still too short to scroll. Here we keep trying until it is tall enough.
*/
import { useEffect, useLayoutEffect, useRef } from "react";
import { useLocation, useNavigationType } from "react-router-dom";

const STORE = "kids.scroll"; // so Back still works after a reload or a trip to the payment page
const KEPT = 50;
const GIVE_UP_MS = 8000;
const SETTLED_MS = 500;
const TOUCHED = ["wheel", "touchstart", "pointerdown", "keydown"];
const NEW_CONTENT = ["page", "q", "slug", "type"]; // changing one of these shows something else

const read = () => {
  try { return new Map(JSON.parse(sessionStorage.getItem(STORE)) || []); } catch { return new Map(); }
};
const positions = read();

const jump = (top) => window.scrollTo({ top, left: 0, behavior: "instant" });

/* Goes back to `top` as the page fills in. Stops once it holds, or as soon as the visitor touches the page. */
const restore = (top, done) => {
  const started = performance.now();
  let reachedAt = 0;
  let frame = 0;
  const stop = () => {
    cancelAnimationFrame(frame);
    TOUCHED.forEach((name) => window.removeEventListener(name, stop));
    done();
  };
  const step = (now) => {
    if (Math.abs(window.scrollY - top) > 2) { jump(top); reachedAt = 0; }
    if (Math.abs(window.scrollY - top) <= 2) reachedAt ||= now;
    if ((reachedAt && now - reachedAt > SETTLED_MS) || now - started > GIVE_UP_MS) stop();
    else frame = requestAnimationFrame(step);
  };
  TOUCHED.forEach((name) => window.addEventListener(name, stop, { passive: true }));
  jump(top);
  frame = requestAnimationFrame(step);
  return stop;
};

const showsSomethingElse = (before, after) => {
  if (before.pathname !== after.pathname || before.search === after.search) return true;
  const [a, b] = [new URLSearchParams(before.search), new URLSearchParams(after.search)];
  return NEW_CONTENT.some((name) => a.get(name) !== b.get(name));
};

export function useScrollMemory() {
  const location = useLocation();
  const type = useNavigationType();
  const current = useRef(location.key);
  const previous = useRef(null);
  const restoring = useRef(false);

  useEffect(() => {
    window.history.scrollRestoration = "manual";
    const remember = () => { if (!restoring.current) positions.set(current.current, window.scrollY); };
    const keep = () => {
      try { sessionStorage.setItem(STORE, JSON.stringify([...positions].slice(-KEPT))); } catch { /* storage blocked */ }
    };
    window.addEventListener("scroll", remember, { passive: true });
    window.addEventListener("pagehide", keep);
    return () => {
      window.removeEventListener("scroll", remember);
      window.removeEventListener("pagehide", keep);
    };
  }, []);

  // Before the new page is painted, so the old position never flashes on it.
  useLayoutEffect(() => {
    const before = previous.current;
    previous.current = location;
    current.current = location.key;

    // Back, Forward, or a reload.
    if (type === "POP") {
      const top = positions.get(location.key) || 0;
      restoring.current = true;
      const done = () => { restoring.current = false; };
      return restore(top, done);
    }
    // A link to a section (#…) is scrolled to by its own page.
    if (!location.hash && (!before || showsSomethingElse(before, location))) jump(0);
    positions.set(location.key, window.scrollY);
    return undefined;
  }, [location.key]); // eslint-disable-line react-hooks/exhaustive-deps
}
