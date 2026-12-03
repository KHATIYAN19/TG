import { useEffect, useRef, useState } from "react";
import { shopHttp } from "./api";
import { API_ROOT } from "../arena/api";
import { sized } from "./evidence.jsx";
import "./videoRow.css";

/*
  The row of short videos on /cases. Covers are plain lazy images; nothing video-related is downloaded until a
  card is tapped. The player (hls.js) is its own chunk, fetched when the row scrolls near the screen, so a tap
  starts straight away. The manifest (master.m3u8) lets the player begin on the smallest quality and step up.
*/
const CACHE = "cf-videos";
const readCache = () => {
  try {
    return JSON.parse(sessionStorage.getItem(CACHE) || "null") || [];
  } catch {
    return [];
  }
};

let hlsModule;
const loadHls = () => (hlsModule ||= import("hls.js").then((m) => m.default));

/*
  Puts a video's manifest, its smallest-quality playlist and its first pieces into the browser's cache, so the first
  tap plays at once. The files never change, so the cache keeps them. `pieces` x 4 seconds of video are kept ready.
*/
const warmed = new Set();
const warm = async (video, pieces = 3) => {
  if (warmed.has(video.id)) return;
  warmed.add(video.id);
  try {
    const master = new URL(`${API_ROOT}${video.src}`);
    const lines = (text) => text.split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
    const [variant] = lines(await (await fetch(master)).text());
    if (!variant) return;
    const playlist = new URL(variant, master);
    for (const piece of lines(await (await fetch(playlist)).text()).slice(0, pieces)) await (await fetch(new URL(piece, playlist))).arrayBuffer();
  } catch {
    warmed.delete(video.id);
  }
};

/* Save-Data or a very slow connection: only the first video, one piece. */
const lean = () => {
  const c = navigator.connection;
  return Boolean(c && (c.saveData || /(^|-)2g$/.test(c.effectiveType || "")));
};

const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;

function Player({ video, onEnded }) {
  const ref = useRef(null);
  const [waiting, setWaiting] = useState(true);
  useEffect(() => {
    const el = ref.current;
    const src = `${API_ROOT}${video.src}`;
    let hls;
    let gone = false;
    if (el.canPlayType("application/vnd.apple.mpegurl")) {
      el.src = src; // Safari and iOS play HLS themselves
      el.play().catch(() => {});
    } else {
      loadHls().then((Hls) => {
        if (gone || !Hls.isSupported()) return;
        hls = new Hls({ startLevel: 0, capLevelToPlayerSize: true, maxBufferLength: 12 });
        hls.loadSource(src);
        hls.attachMedia(el);
        hls.on(Hls.Events.MANIFEST_PARSED, () => el.play().catch(() => {}));
      });
    }
    return () => {
      gone = true;
      hls?.destroy();
    };
  }, [video]);
  return (
    <>
      <video ref={ref} className="vr-video" poster={sized(video.coverUrl, 480)} controls playsInline preload="auto" onEnded={onEnded} onPlaying={() => setWaiting(false)} onWaiting={() => setWaiting(true)} />
      {waiting && <span className="vr-spin" role="status" aria-label="Loading video" />}
    </>
  );
}

export default function VideoRow() {
  const [videos, setVideos] = useState(readCache);
  const [playing, setPlaying] = useState("");
  
  useEffect(() => {
    let live = true;
    shopHttp
      .get("/videos")
      .then(({ data }) => {
        if (!live) return;
        setVideos(data.data);
        try {
          sessionStorage.setItem(CACHE, JSON.stringify(data.data));
        } catch {}
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  // once the page has settled: fetch the player code, then keep the start of every video ready, two at a time
  useEffect(() => {
    if (!videos.length) return;
    let stop = false;
    const start = async () => {
      loadHls().catch(() => {});
      const list = lean() ? videos.slice(0, 1) : videos.slice(0, 10);
      const pieces = lean() ? 1 : 3;
      let next = 0;
      const lane = async () => {
        while (!stop && next < list.length) await warm(list[next++], pieces);
      };
      await Promise.all([lane(), lane()]);
    };
    const t = "requestIdleCallback" in window ? requestIdleCallback(start, { timeout: 2500 }) : setTimeout(start, 800);
    return () => {
      stop = true;
      "cancelIdleCallback" in window ? cancelIdleCallback(t) : clearTimeout(t);
    };
  }, [videos]);

  if (!videos.length) return null;
  return (
    <section className="vr" aria-labelledby="vr-h">
      <div className="cf-wrap">
        <h2 id="vr-h" className="vr-h">See it in action</h2>
      </div>
      <ul className="vr-row">
        {videos.map((v) => {
          const ratio = v.width && v.height ? `${v.width} / ${v.height}` : "9 / 16";
          return (
            <li key={v.id} className="vr-card" style={{ aspectRatio: ratio }}>
              {playing === v.id ? (
                <Player video={v} onEnded={() => setPlaying("")} />
              ) : (
                <button type="button" className="vr-poster" onClick={() => setPlaying(v.id)} onPointerEnter={() => warm(v, lean() ? 1 : 3)} onTouchStart={() => warm(v, lean() ? 1 : 3)} aria-label={`Play video: ${v.title}`}>
                  <img src={sized(v.coverUrl, 480)} alt="" width="280" height="498" loading="lazy" decoding="async" />
                  <span className="vr-play" aria-hidden="true">▶</span>
                  {v.durationSec > 0 && <span className="vr-dur">{fmt(v.durationSec)}</span>}
                  <span className="vr-title">{v.title}</span>
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
