import { useEffect, useRef, useState } from "react";

const CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID;
const SRC = "https://accounts.google.com/gsi/client";

export const googleEnabled = Boolean(CLIENT_ID);

let loader = null;
const loadGsi = () => {
  if (window.google?.accounts?.id) return Promise.resolve();
  loader ||= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SRC;
    script.async = true;
    script.onload = resolve;
    script.onerror = () => { script.remove(); loader = null; reject(new Error("Google failed to load")); };
    document.head.appendChild(script);
  });
  return loader;
};

// Google wants initialize() once per page, so the callback is looked up at click time.
let initialized = false;
let currentHandler = null;

/* Google's own button. It hands over an ID token, which only the server is trusted to verify. */
export default function GoogleButton({ onCredential, text = "continue_with" }) {
  const box = useRef(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => { currentHandler = onCredential; });

  useEffect(() => {
    let cancelled = false;
    loadGsi()
      .then(() => {
        if (cancelled || !box.current) return;
        if (!initialized) {
          window.google.accounts.id.initialize({
            client_id: CLIENT_ID,
            ux_mode: "popup",
            callback: (res) => res?.credential && currentHandler?.(res.credential),
          });
          initialized = true;
        }
        box.current.replaceChildren();
        window.google.accounts.id.renderButton(box.current, {
          type: "standard",
          size: "large",
          shape: "pill",
          theme: "outline",
          text,
          width: Math.max(200, Math.min(400, box.current.offsetWidth)),
        });
      })
      .catch(() => !cancelled && setFailed(true));
    return () => { cancelled = true; };
  }, [text]);

  if (failed) {
    return <p className="text-center text-sm text-muted">Google sign-in couldn't load. Check your connection or ad blocker.</p>;
  }
  return <div ref={box} className="flex min-h-11 w-full justify-center" />;
}
