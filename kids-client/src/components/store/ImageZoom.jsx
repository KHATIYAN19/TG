/* A picture full screen for reading. The browser's own dialog: Esc and the close button both close it, focus stays inside. */
import { useEffect, useRef } from "react";
import { X } from "@phosphor-icons/react";

import SmartImage from "./SmartImage.jsx";

export default function ImageZoom({ image, title, onClose }) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog.open) dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog ref={ref} aria-label={title} onCancel={(e) => { e.preventDefault(); onClose(); }} onClick={(e) => e.target === ref.current && onClose()}
      className="!m-0 h-dvh max-h-none w-screen max-w-none border-0 bg-transparent p-0 backdrop:bg-[rgb(20_12_26/0.88)] open:flex open:items-center open:justify-center">
      <button type="button" onClick={onClose} aria-label="Close big picture" className="absolute right-3 top-3 z-10 grid h-12 w-12 place-items-center rounded-full bg-surface text-ink shadow-soft">
        <X size={24} weight="bold" aria-hidden="true" />
      </button>
      <SmartImage image={image} eager sizes="100vw" className="max-h-dvh max-w-full object-contain p-3 sm:p-6" />
    </dialog>
  );
}
