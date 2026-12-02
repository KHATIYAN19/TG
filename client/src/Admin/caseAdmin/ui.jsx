import { useCallback, useRef, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { Button, Card, Modal, cx, inputClass } from "../../arena/ui";

/* Pieces shared by the Target Trek Cases admin pages. Light theme only. */
export const MUTED = "text-stone-500";
export const STATUS_TONE = { published: "emerald", draft: "amber", archived: "slate", PAID: "emerald", PENDING: "amber", FAILED: "rose" };
export const when = (d) => (d ? new Date(d).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "—");
export const day = (d) => (d ? new Date(d).toLocaleDateString("en-IN", { dateStyle: "medium" }) : "—");
export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function LoadError({ message, retry }) {
  return (
    <Card className="p-6 text-center">
      <p className="mb-3 text-sm text-rose-700">{message}</p>
      <Button variant="outline" onClick={retry}>Try again</Button>
    </Card>
  );
}

export function Stat({ label, value, hint, tone = "stone", icon: Icon }) {
  const tones = { stone: "text-stone-900", emerald: "text-emerald-700", rose: "text-rose-700", amber: "text-amber-700", teal: "text-teal-800" };
  return (
    <Card className="p-4">
      <div className="flex items-center justify-between gap-2">
        <p className={cx("text-xs font-semibold uppercase tracking-wide", MUTED)}>{label}</p>
        {Icon && <Icon className="h-4 w-4 text-stone-400" aria-hidden />}
      </div>
      <p className={cx("mt-1 text-2xl font-bold tabular-nums", tones[tone])}>{value}</p>
      {hint && <p className={cx("mt-0.5 text-xs", MUTED)}>{hint}</p>}
    </Card>
  );
}

export function Check({ checked, onChange, children, disabled, hint }) {
  return (
    <label className={cx("flex cursor-pointer items-start gap-2.5 rounded-xl border border-stone-200 bg-white p-3 text-sm", disabled && "cursor-not-allowed opacity-60", checked && "border-teal-600 bg-teal-50/50")}>
      <input type="checkbox" className="mt-0.5 h-4 w-4 accent-teal-700" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className="min-w-0">
        <span className="block font-medium text-stone-900">{children}</span>
        {hint && <span className={cx("block text-xs", MUTED)}>{hint}</span>}
      </span>
    </label>
  );
}

/* ------------------------------------------------------------------ confirmation pop-ups
   const ask = useConfirm();
   if (!(await ask({ title, body, confirmLabel, danger, typeToConfirm }))) return;
   ...and render {ask.dialog} once in the component.
   Nothing destructive runs from a single click: the pop-up must be accepted, and the worst actions need the admin to type a word. */
export function useConfirm() {
  const [state, setState] = useState(null);
  const [typed, setTyped] = useState("");
  const resolver = useRef(null);

  const ask = useCallback((options) => new Promise((resolve) => {
    resolver.current = resolve;
    setTyped("");
    setState(options);
  }), []);

  const finish = (answer) => {
    resolver.current?.(answer);
    resolver.current = null;
    setState(null);
  };

  const needed = state?.typeToConfirm || "";
  const dialog = (
    <Modal
      open={Boolean(state)}
      onClose={() => finish(false)}
      title={state?.title || "Are you sure?"}
      footer={
        <>
          <Button variant="outline" onClick={() => finish(false)}>{state?.cancelLabel || "Cancel"}</Button>
          <Button variant={state?.danger ? "danger" : "primary"} disabled={Boolean(needed) && typed.trim() !== needed} onClick={() => finish(true)}>
            {state?.confirmLabel || "Yes, continue"}
          </Button>
        </>
      }
    >
      {state?.danger && (
        <p className="mb-3 flex items-center gap-2 rounded-xl bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700">
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden /> This can&apos;t be undone.
        </p>
      )}
      <div className="space-y-2 text-sm text-stone-700">{state?.body}</div>
      {needed && (
        <label className="mt-4 block text-sm font-medium text-stone-800">
          Type <code className="rounded bg-stone-100 px-1.5 py-0.5 text-xs text-rose-700">{needed}</code> to confirm
          <input autoFocus className={cx(inputClass(false), "mt-1.5")} value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" spellCheck={false} />
        </label>
      )}
    </Modal>
  );
  const confirm = (options) => ask(options);
  confirm.dialog = dialog;
  return confirm;
}
