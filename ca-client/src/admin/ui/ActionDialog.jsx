/*
  One dialog for every admin action. An action is plain data:
    { title, description, confirmLabel, danger, fields: [...], submit(values), done(result) -> message }
  field: { name, label, type: text|email|textarea|number|checkbox|select|datetime|checks,
           required, minLength, min, max, options: [[value, label]], initial, hint, showIf(values) }
  Uses the native <dialog>, which traps focus and closes with Escape.
*/
import { useEffect, useId, useRef, useState } from "react";
import { X } from "@phosphor-icons/react";

import Button from "../../components/ui/Button.jsx";
import { FailureAlert } from "../../components/ui/Alert.jsx";
import { FieldError } from "../../components/ui/Field.jsx";

export function Modal({ title, onClose, busy = false, children }) {
  const ref = useRef(null);
  const titleId = useId();

  useEffect(() => {
    const node = ref.current;
    if (node && !node.open) node.showModal();
    return () => node?.close();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => { e.preventDefault(); if (!busy) onClose(); }}
      className="m-auto max-h-[92dvh] w-[calc(100%-1.5rem)] max-w-lg overflow-y-auto rounded-2xl border border-line bg-surface p-0 text-body shadow-card dark-backdrop"
    >
      <div className="grid gap-4 p-4 sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <h2 id={titleId} className="text-lg font-extrabold">{title}</h2>
          <button type="button" onClick={onClose} disabled={busy} aria-label="Close" className="-m-1.5 grid h-9 w-9 shrink-0 place-items-center rounded-lg text-muted hover:bg-surface-2 hover:text-ink">
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

const startValue = (f) => f.initial ?? (f.type === "checkbox" ? false : f.type === "checks" ? [] : f.type === "select" && f.options?.length ? f.options[0][0] : "");

const check = (f, value) => {
  const empty = value === "" || value === null || (Array.isArray(value) && !value.length);
  if (f.required && empty) return `${f.label} is required`;
  if (!empty && f.minLength && String(value).trim().length < f.minLength) return `Write at least ${f.minLength} characters`;
  if (!empty && f.type === "number") {
    const n = Number(value);
    if (!Number.isInteger(n)) return "Enter a whole number";
    if (f.min !== undefined && n < f.min) return `At least ${f.min}`;
    if (f.max !== undefined && n > f.max) return `At most ${f.max}`;
  }
  return "";
};

function Control({ field: f, value, error, onChange }) {
  const id = `f-${f.name}`;
  const common = { id, name: f.name, "aria-invalid": error ? "true" : undefined, "aria-describedby": error ? `${id}-error` : undefined };

  if (f.type === "checkbox") {
    return (
      <label className="flex cursor-pointer items-start gap-2.5 text-sm">
        <input {...common} type="checkbox" className="mt-0.5 h-[18px] w-[18px] shrink-0 accent-primary" checked={value} onChange={(e) => onChange(e.target.checked)} />
        <span><span className="font-bold text-ink">{f.label}</span>{f.hint && <span className="block text-xs text-muted">{f.hint}</span>}</span>
      </label>
    );
  }
  if (f.type === "checks") {
    return (
      <fieldset>
        <legend className="label">{f.label}</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-2">
          {f.options.map(([v, text]) => (
            <label key={v} className="flex cursor-pointer items-center gap-2 text-sm">
              <input type="checkbox" className="h-[18px] w-[18px] accent-primary" checked={value.includes(v)} onChange={() => onChange(value.includes(v) ? value.filter((x) => x !== v) : [...value, v])} />
              {text}
            </label>
          ))}
        </div>
        <FieldError id={id}>{error}</FieldError>
      </fieldset>
    );
  }

  return (
    <div>
      <label htmlFor={id} className="label">{f.label}{f.required ? "" : " (optional)"}</label>
      {f.type === "textarea" ? (
        <textarea {...common} className="field !h-auto min-h-[88px] py-2.5" maxLength={f.maxLength || 1000} value={value} onChange={(e) => onChange(e.target.value)} />
      ) : f.type === "select" ? (
        <select {...common} className="field !px-2.5" value={value} onChange={(e) => onChange(e.target.value)}>
          {f.options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
        </select>
      ) : (
        <input
          {...common} className="field" value={value} onChange={(e) => onChange(e.target.value)}
          type={f.type === "datetime" ? "datetime-local" : f.type || "text"}
          min={f.min} max={f.max} maxLength={f.maxLength} placeholder={f.placeholder} autoComplete="off"
        />
      )}
      {error ? <FieldError id={id}>{error}</FieldError> : f.hint && <p className="mt-1.5 text-xs text-muted">{f.hint}</p>}
    </div>
  );
}

export default function ActionDialog({ action, onClose, onDone }) {
  const fields = action.fields || [];
  const [values, setValues] = useState(() => Object.fromEntries(fields.map((f) => [f.name, startValue(f)])));
  const [errors, setErrors] = useState({});
  const [failure, setFailure] = useState(null);
  const [busy, setBusy] = useState(false);
  const visible = fields.filter((f) => !f.showIf || f.showIf(values));

  const submit = async (event) => {
    event.preventDefault();
    if (busy) return;
    const found = Object.fromEntries(visible.map((f) => [f.name, check(f, values[f.name])]).filter(([, m]) => m));
    setErrors(found);
    setFailure(null);
    if (Object.keys(found).length) return;

    setBusy(true);
    try {
      const result = await action.submit(Object.fromEntries(visible.map((f) => [f.name, values[f.name]])));
      onDone(action.done?.(result) ?? "Done.", result);
    } catch (error) {
      const byField = {};
      for (const issue of error.issues || []) {
        const name = String(issue.path).split(".")[0];
        if (visible.some((f) => f.name === name)) byField[name] ||= issue.message;
      }
      setErrors(byField);
      setFailure(error);
      setBusy(false);
    }
  };

  return (
    <Modal title={action.title} onClose={() => onClose(Boolean(failure))} busy={busy}>
      <form onSubmit={submit} noValidate className="grid gap-4">
        {action.description && <div className="text-sm leading-relaxed text-muted [&_b]:break-all [&_b]:text-ink">{action.description}</div>}
        <FailureAlert failure={failure} />
        {visible.map((f) => (
          <Control key={f.name} field={f} value={values[f.name]} error={errors[f.name]} onChange={(v) => setValues((s) => ({ ...s, [f.name]: v }))} />
        ))}
        <div className="grid grid-cols-2 gap-2.5">
          <Button variant="outline" onClick={() => onClose(Boolean(failure))} disabled={busy}>Cancel</Button>
          <Button type="submit" busy={busy} className={action.danger ? "!bg-danger !text-surface hover:!brightness-90" : ""}>
            {action.confirmLabel || "Confirm"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
