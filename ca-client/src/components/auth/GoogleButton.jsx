/*
  Google's own sign-in button (Google Identity Services). `onCredential` receives the Google ID
  token; the server verifies it, and nothing is trusted from the browser.
*/
import { useEffect, useRef, useState } from "react";


const SRC = "https://accounts.google.com/gsi/client";
let loader = null;
let initializedFor = null;
let currentHandler = null; // Google keeps one callback per page, so it forwards to the visible button

const loadGoogle = () => {
  if (window.google?.accounts?.id) return Promise.resolve();
  loader ||= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SRC;
    script.async = true;
    script.onload = resolve;
    script.onerror = () => { loader = null; script.remove(); reject(new Error("Google script failed to load")); };
    document.head.appendChild(script);
  });
  return loader;
};

export default function GoogleButton({ clientId, text = "continue_with", disabled = false, onCredential }) {
  const wrapper = useRef(null);
  const slot = useRef(null);
  const [width, setWidth] = useState(0);
  const [failed, setFailed] = useState(false);

  useEffect(() => { currentHandler = onCredential; });

  // Google's button has a fixed pixel width (200 to 400), so it is redrawn when the space changes.
  useEffect(() => {
    const node = wrapper.current;
    if (!node) return undefined;
    const measure = () => setWidth(Math.max(200, Math.min(400, Math.floor(node.clientWidth))));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [failed]);

  useEffect(() => {
    if (!width) return undefined;
    let cancelled = false;
    loadGoogle()
      .then(() => {
        if (cancelled || !slot.current) return;
        if (initializedFor !== clientId) {
          window.google.accounts.id.initialize({
            client_id: clientId,
            callback: (response) => response?.credential && currentHandler?.(response.credential),
            ux_mode: "popup",
          });
          initializedFor = clientId;
        }
        slot.current.replaceChildren();
        window.google.accounts.id.renderButton(slot.current, {
          type: "standard",
          theme: "outline",
          size: "large",
          shape: "pill",
          logo_alignment: "center",
          text,
          width,
        });
      })
      .catch(() => !cancelled && setFailed(true));
    return () => { cancelled = true; };
  }, [clientId, text, width]);

  if (failed) {
    return <p className="text-center text-xs text-muted">Google sign-in couldn't load. Check your connection or ad blocker.</p>;
  }

  return (
    <div ref={wrapper} aria-busy={disabled} inert={disabled} className={`min-h-11 w-full ${disabled ? "opacity-60" : ""}`}>
      <div ref={slot} className="google-slot flex justify-center" />
    </div>
  );
}
