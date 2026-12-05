import { useRef, useState } from "react";
import { CaretLeft, CaretRight, Play } from "@phosphor-icons/react";

import VideoPlayer from "../../components/media/VideoPlayer.jsx";
import ImageZoom from "../../components/store/ImageZoom.jsx";
import SmartImage from "../../components/store/SmartImage.jsx";

const time = (s) => (s ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}` : "");

/* Pictures and videos in one swipeable strip. The cover comes first, then videos, then the other pictures. */
export default function MediaGallery({ images, videos }) {
  const slides = [
    ...images.slice(0, 1).map((image) => ({ key: image.url, image })),
    ...videos.map((video) => ({ key: video.id, video })),
    ...images.slice(1).map((image) => ({ key: image.url, image })),
  ];
  const strip = useRef(null);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(null);
  const [zoom, setZoom] = useState(null);

  const go = (i) => strip.current.scrollTo({ left: i * strip.current.clientWidth, behavior: "smooth" });

  const onScroll = () => {
    const next = Math.round(strip.current.scrollLeft / strip.current.clientWidth);
    if (next !== index) {
      setIndex(next);
      setPlaying(null); // a video you swiped away from stops
    }
  };

  if (!slides.length) return null;
  // The frame takes the shape of the picture on show (a video is 16:9), so a square or wide picture has no empty band above and below.
  const ratioOf = (slide) => (slide?.image?.width && slide.image.height ? Math.min(1.6, Math.max(0.6, slide.image.width / slide.image.height)) : slide?.video ? 16 / 9 : 1);
  const frame = ratioOf(slides[index]);
  const arrow = "absolute top-1/2 hidden h-11 w-11 -translate-y-1/2 place-items-center rounded-full border border-line bg-surface shadow-soft disabled:opacity-0 sm:grid";

  return (
    <section aria-label="Pictures and videos" aria-roledescription="carousel">
      <div className="relative">
        <div ref={strip} onScroll={onScroll} style={{ aspectRatio: frame }} className="no-scrollbar flex snap-x snap-mandatory overflow-x-auto rounded-[2rem] border border-line bg-surface shadow-card">
          {slides.map((slide, i) => (
            <div key={slide.key} className="grid h-full w-full shrink-0 snap-center place-items-center bg-surface-2" aria-label={`${i + 1} of ${slides.length}`} role="group" inert={i !== index}>
              {slide.image ? (
                <button type="button" onClick={() => setZoom(slide.image)} aria-label={`Open picture ${i + 1} big`} className="h-full w-full cursor-zoom-in">
                  <SmartImage image={slide.image} eager={i === 0} sizes="(max-width: 768px) 100vw, 480px" className="h-full w-full object-contain" />
                </button>
              ) : playing === slide.video.id ? (
                <VideoPlayer autoPlay hlsUrl={slide.video.hlsUrl} poster={slide.video.poster?.url} className="max-h-full w-full" />
              ) : (
                <button type="button" onClick={() => setPlaying(slide.video.id)} aria-label={`Play video: ${slide.video.title}`} className="relative grid h-full w-full place-items-center">
                  {slide.video.poster?.url && <img src={slide.video.poster.url} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-contain" />}
                  <span className="relative grid h-20 w-20 place-items-center rounded-full bg-primary text-on-primary shadow-soft"><Play size={36} weight="fill" aria-hidden="true" /></span>
                  <span className="absolute bottom-3 left-3 rounded-full bg-surface px-3 py-1 text-sm font-extrabold">{slide.video.title} {time(slide.video.duration)}</span>
                </button>
              )}
            </div>
          ))}
        </div>
        {slides.length > 1 && (
          <>
            <button type="button" aria-label="Previous" disabled={index === 0} onClick={() => go(index - 1)} className={`${arrow} left-3`}><CaretLeft size={20} weight="bold" aria-hidden="true" /></button>
            <button type="button" aria-label="Next" disabled={index === slides.length - 1} onClick={() => go(index + 1)} className={`${arrow} right-3`}><CaretRight size={20} weight="bold" aria-hidden="true" /></button>
          </>
        )}
      </div>

      {slides.length > 1 && (
        <ul className="no-scrollbar mt-3 flex gap-3 overflow-x-auto p-1">
          {slides.map((slide, i) => (
            <li key={slide.key} className="shrink-0">
              <button type="button" onClick={() => go(i)} aria-label={slide.video ? `Show video: ${slide.video.title}` : `Show picture: ${slide.image.alt}`} aria-current={i === index} className={`relative block h-20 w-20 overflow-hidden rounded-2xl border-2 bg-surface-2 ${i === index ? "border-primary" : "border-line"}`}>
                {(slide.image?.url || slide.video.poster?.url) && <img src={slide.image ? slide.image.url : slide.video.poster.url} srcSet={slide.image?.srcset || undefined} sizes="56px" alt="" loading="lazy" className="h-full w-full object-cover" />}
                {slide.video && <span className="absolute inset-0 grid place-items-center"><Play size={22} weight="fill" className="rounded-full bg-primary p-1 text-on-primary" aria-hidden="true" /></span>}
              </button>
            </li>
          ))}
        </ul>
      )}
      {zoom && <ImageZoom image={zoom} title={zoom.alt} onClose={() => setZoom(null)} />}
    </section>
  );
}
