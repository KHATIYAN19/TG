import { useEffect, useRef, useState } from "react";

const API_ORIGIN = (import.meta.env.VITE_API_URL || "").replace(/\/+$/, "");

/* Adaptive HLS: hls.js where supported, the browser's own player otherwise (iPhone). */
export default function VideoPlayer({ hlsUrl, poster, autoPlay = false, className = "aspect-video w-full rounded-xl" }) {
  const ref = useRef(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const video = ref.current;
    const source = API_ORIGIN + hlsUrl;
    let hls = null;
    let gone = false;
    setFailed(false);

    // Loaded only when a video is actually played.
    import("hls.js/light").then(({ default: Hls }) => {
      if (gone) return;
      if (Hls.isSupported()) {
        hls = new Hls({ capLevelToPlayerSize: true });
        // hls.js retries a failing piece for most of a minute. Say something after the second miss,
        // keep trying, and take the message away if it recovers.
        let misses = 0;
        hls.on(Hls.Events.ERROR, (_e, data) => {
          if (String(data.details).startsWith("frag")) misses += 1;
          if (data.fatal || (misses >= 2 && video.readyState < 3)) setFailed(true);
        });
        hls.on(Hls.Events.FRAG_BUFFERED, () => { misses = 0; setFailed(false); });
        hls.loadSource(source);
        hls.attachMedia(video);
      } else {
        video.src = source;
      }
    }, () => setFailed(true));

    return () => { gone = true; hls?.destroy(); };
  }, [hlsUrl]);

  return (
    <div>
      <video ref={ref} controls playsInline autoPlay={autoPlay} preload="metadata" poster={poster || undefined} className={`bg-[#000] ${className}`} />
      {failed && <p role="alert" className="mt-1 text-sm font-bold text-danger">This video can't be played right now. Please reload the page and try again.</p>}
    </div>
  );
}
