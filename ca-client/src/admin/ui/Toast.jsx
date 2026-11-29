/* Short "it worked" messages, announced to screen readers. */
import { createContext, useCallback, useContext, useRef, useState } from "react";
import { CheckCircle, WarningCircle, X } from "@phosphor-icons/react";

const ToastContext = createContext(() => {});

export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);
  const nextId = useRef(0);
  const dismiss = useCallback((id) => setItems((list) => list.filter((t) => t.id !== id)), []);
  const show = useCallback((message, tone = "success") => {
    const id = ++nextId.current;
    setItems((list) => [...list.slice(-2), { id, message, tone }]);
    setTimeout(() => dismiss(id), tone === "success" ? 4500 : 9000);
  }, [dismiss]);

  return (
    <ToastContext.Provider value={show}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-3 bottom-3 z-50 flex flex-col items-end gap-2">
        {items.map((t) => {
          const Icon = t.tone === "success" ? CheckCircle : WarningCircle;
          const tone = t.tone === "success" ? "border-soft-line text-success" : t.tone === "warn" ? "border-warn-line text-warn" : "border-danger-line text-danger";
          return (
            <div key={t.id} className={`pointer-events-auto flex w-full max-w-sm items-start gap-2.5 rounded-xl border bg-surface px-4 py-3 text-sm font-semibold shadow-card ${tone}`}>
              <Icon size={18} weight="fill" className="mt-px shrink-0" aria-hidden="true" />
              <span className="min-w-0 flex-1 break-words">{t.message}</span>
              <button type="button" onClick={() => dismiss(t.id)} aria-label="Dismiss" className="-m-1 p-1 text-muted hover:text-ink"><X size={14} aria-hidden="true" /></button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export const useToast = () => useContext(ToastContext);
