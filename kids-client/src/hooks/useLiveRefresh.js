import { useEffect, useRef } from "react";

const EVERY_MS = 20000;

/* Asks again while the page is being looked at, and as soon as the shopper comes back to it: others are buying too. */
export function useLiveRefresh(refresh, enabled = true) {
  const latest = useRef(refresh);
  latest.current = refresh;
  useEffect(() => {
    if (!enabled) return undefined;
    const run = () => { if (document.visibilityState === "visible") latest.current(); };
    const timer = setInterval(run, EVERY_MS);
    document.addEventListener("visibilitychange", run);
    window.addEventListener("focus", run);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", run);
      window.removeEventListener("focus", run);
    };
  }, [enabled]);
}
