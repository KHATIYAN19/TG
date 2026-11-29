import { useEffect, useId, useRef } from "react";
import { X } from "@phosphor-icons/react";

/* The browser's own dialog: focus stays inside, Escape closes. It sits in the middle of the screen. */
export default function Modal({ title, onClose, children, wide }) {
  const ref = useRef(null);
  const id = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog.open) dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    <dialog
      ref={ref} aria-labelledby={id}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onClick={(e) => e.target === ref.current && onClose()}
      className={`!m-auto max-h-[88dvh] w-[calc(100%-2rem)] overflow-y-auto overscroll-contain rounded-3xl border-0 bg-surface p-0 text-ink shadow-soft backdrop:bg-[rgb(40_24_48/0.55)] ${wide ? "max-w-2xl" : "max-w-md"}`}
    >
      <div className="p-5 sm:p-6">
        <div className="mb-4 flex items-start justify-between gap-3">
          <h2 id={id} className="text-xl font-semibold">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="grid h-10 w-10 shrink-0 place-items-center rounded-full hover:bg-surface-2">
            <X size={20} weight="bold" aria-hidden="true" />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
