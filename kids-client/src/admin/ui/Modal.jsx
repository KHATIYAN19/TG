import { useEffect, useId, useRef } from "react";
import { X } from "@phosphor-icons/react";

/*
  The browser's own dialog: focus stays inside, Escape closes.
  drawer = slides in from the right, for editing. Otherwise a centred box, for confirmations.
*/
export default function Modal({ title, text, onClose, children, wide, drawer }) {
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
      className={`overflow-y-auto overscroll-contain border-0 bg-surface p-0 text-ink shadow-[var(--shadow-float)] backdrop:bg-[rgb(15_22_41/0.5)] ${
        drawer ? "drawer" : `!m-auto max-h-[90dvh] w-[calc(100%-1.5rem)] rounded-2xl ${wide ? "max-w-2xl" : "max-w-md"}`
      }`}
    >
      <div className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-line bg-surface px-6 py-4">
        <div className="min-w-0">
          <h2 id={id} className="text-base font-semibold">{title}</h2>
          {text && <p className="text-[13px] text-muted">{text}</p>}
        </div>
        <button type="button" onClick={onClose} aria-label="Close" className="-mr-2 grid h-8 w-8 shrink-0 place-items-center rounded-lg text-muted hover:bg-surface-2 hover:text-ink">
          <X size={18} weight="bold" aria-hidden="true" />
        </button>
      </div>
      <div className="px-6 py-5">{children}</div>
    </dialog>
  );
}
