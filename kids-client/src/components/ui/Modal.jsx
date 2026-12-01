import { useEffect, useId, useRef } from "react";
import { X } from "@phosphor-icons/react";

/*
  The browser's own dialog: focus stays inside, Escape closes. It sits in the middle of the screen.
  `sheet` = on a phone it slides up from the bottom instead. `footer` stays in view while the rest scrolls.
*/
export default function Modal({ title, onClose, children, wide, sheet, footer }) {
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
      className={`!m-auto max-h-[88dvh] w-[calc(100%-2rem)] flex-col overflow-hidden border-0 bg-surface p-0 text-ink shadow-soft backdrop:bg-[rgb(40_24_48/0.55)] open:flex ${wide ? "max-w-2xl" : "max-w-md"} ${
        sheet ? "sheet rounded-3xl max-sm:!mb-0 max-sm:w-full max-sm:!max-w-full max-sm:rounded-b-none" : "rounded-3xl"
      }`}
    >
      <div className={`min-h-0 overflow-y-auto overscroll-contain p-5 sm:p-6 ${footer ? "!pb-4" : sheet ? "max-sm:[padding-bottom:max(1.25rem,env(safe-area-inset-bottom))]" : ""}`}>
        {/* The little handle says "this came from below". */}
        {sheet && <span aria-hidden="true" className="mx-auto -mt-2 mb-3 block h-1.5 w-12 rounded-full bg-line sm:hidden" />}
        <div className="mb-4 flex items-start justify-between gap-3">
          <h2 id={id} className="text-xl font-semibold">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="grid h-10 w-10 shrink-0 place-items-center rounded-full hover:bg-surface-2">
            <X size={20} weight="bold" aria-hidden="true" />
          </button>
        </div>
        {children}
      </div>
      {footer && <div className="shrink-0 border-t border-line px-5 pt-3 [padding-bottom:max(1rem,env(safe-area-inset-bottom))] sm:px-6">{footer}</div>}
    </dialog>
  );
}
