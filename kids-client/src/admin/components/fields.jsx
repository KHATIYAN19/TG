/*
  Admin form fields. Inside <FieldHighlight> (the product form) every empty field gets a red border that
  clears as you type: solid red with a tint when it is needed to publish, red outline when optional.
*/
import { createContext, useContext, useId, useState } from "react";
import { CheckCircle, X } from "@phosphor-icons/react";

import { humanize } from "../../lib/text.js";
import { IconTile } from "../ui/index.jsx";

export { humanize };

export const FieldHighlight = createContext(false);

/* "required" | "optional" | undefined (filled, or highlighting is off) */
export const useEmpty = (filled, required) => (useContext(FieldHighlight) && !filled ? (required ? "required" : "optional") : undefined);

export function Label({ htmlFor, id, children, empty, done, aside, as: Tag = "label" }) {
  return (
    <div className="mb-1.5 flex items-center justify-between gap-2">
      <Tag htmlFor={htmlFor} id={id} className="text-[13px] font-semibold">{children}</Tag>
      <span className="flex items-center gap-2 text-xs">
        {aside}
        {empty === "required" && <span className="font-semibold text-danger">Required</span>}
        {empty === "optional" && <span className="text-muted">Optional</span>}
        {done && <CheckCircle size={14} weight="fill" className="text-success" aria-label="Filled in" />}
      </span>
    </div>
  );
}

const Message = ({ id, error, hint }) =>
  error ? <p id={id} className="mt-1 text-[13px] font-medium text-danger">{error}</p>
    : hint ? <p id={id} className="mt-1 text-[13px] text-muted">{hint}</p> : null;

/* `met` overrides "is it filled" for rules like a minimum length. */
const useField = (value, required, met) => {
  const highlight = useContext(FieldHighlight);
  const filled = met ?? String(value ?? "").trim() !== "";
  return { id: useId(), empty: useEmpty(filled, required), done: highlight && required && filled };
};

export function TextField({ label, value, onChange, error, hint, optional, required, met, className = "", ...props }) {
  const { id, empty, done } = useField(value, required, met);
  return (
    <div className={className}>
      <Label htmlFor={id} empty={empty} done={done}>{label}{optional && !empty && <span className="font-normal text-muted"> (optional)</span>}</Label>
      <input id={id} className="field" value={value} onChange={(e) => onChange(e.target.value)} data-empty={empty} aria-required={required || undefined}
        aria-invalid={error ? "true" : undefined} aria-describedby={error || hint ? `${id}-m` : undefined} {...props} />
      <Message id={`${id}-m`} error={error} hint={hint} />
    </div>
  );
}

export function TextArea({ label, value, onChange, error, hint, rows = 3, max, required, met }) {
  const { id, empty, done } = useField(value, required, met);
  return (
    <div>
      <Label htmlFor={id} empty={empty} done={done} aside={max && <span className="text-muted" aria-hidden="true">{value.length}/{max}</span>}>{label}</Label>
      <textarea id={id} rows={rows} maxLength={max} value={value} onChange={(e) => onChange(e.target.value)} data-empty={empty} aria-required={required || undefined}
        aria-invalid={error ? "true" : undefined} aria-describedby={error || hint ? `${id}-m` : undefined} className="field" />
      <Message id={`${id}-m`} error={error} hint={hint} />
    </div>
  );
}

export function Select({ label, value, onChange, options, error, hint, className = "", hideLabel, required, met }) {
  const { id, empty, done } = useField(value, required, met);
  return (
    <div className={className}>
      {hideLabel ? <label htmlFor={id} className="sr-only">{label}</label> : <Label htmlFor={id} empty={empty} done={done}>{label}</Label>}
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className="field" data-empty={hideLabel ? undefined : empty} aria-invalid={error ? "true" : undefined}>
        {options.map((o) => {
          const [v, text] = Array.isArray(o) ? o : [o, humanize(String(o))];
          return <option key={v} value={v}>{text}</option>;
        })}
      </select>
      <Message error={error} hint={hint} />
    </div>
  );
}

export const NumberField = (props) => <TextField inputMode="numeric" autoComplete="off" {...props} />;
export const MoneyField = ({ label, ...props }) => <TextField label={`${label} (₹)`} inputMode="decimal" autoComplete="off" placeholder="0" {...props} />;

export function Card({ title, text, children, aside, icon: Icon }) {
  return (
    <section className="card">
      {title && (
        <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-4">
          <div className="flex min-w-0 items-center gap-3">
            {Icon && <IconTile Icon={Icon} />}
            <div className="min-w-0">
              <h2 className="text-[15px] font-semibold">{title}</h2>
              {text && <p className="text-[13px] text-muted">{text}</p>}
            </div>
          </div>
          {aside}
        </div>
      )}
      <div className="space-y-5 p-5">{children}</div>
    </section>
  );
}

export const Grid = ({ children, three }) => <div className={`grid items-start gap-4 sm:grid-cols-2 ${three ? "lg:grid-cols-3" : ""}`}>{children}</div>;

export function Switch({ label, hint, checked, onChange, disabled }) {
  const id = useId();
  return (
    <div className="flex min-h-10 items-center justify-between gap-3">
      <span id={`${id}-l`}>
        <span className="block font-semibold">{label}</span>
        {hint && <span className="block text-[13px] text-muted">{hint}</span>}
      </span>
      <button type="button" role="switch" aria-checked={checked} aria-labelledby={`${id}-l`} disabled={disabled} onClick={() => onChange(!checked)}
        className={`relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-50 ${checked ? "bg-primary" : "bg-field-line"}`}>
        <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-surface shadow transition-all ${checked ? "left-[1.375rem]" : "left-0.5"}`} />
      </button>
    </div>
  );
}

/* A list typed one item at a time: Enter (or comma) adds, Backspace on an empty box removes the last. */
export function TagInput({ label, values, onChange, suggestions = [], hint, error, commas = true, max = 30, placeholder = "Type and press Enter", required }) {
  const [draft, setDraft] = useState("");
  const { id, empty, done } = useField(values.length ? "x" : draft, required, values.length > 0);

  const add = (text) => {
    const items = (commas ? text.split(",") : [text]).map((t) => t.trim()).filter(Boolean);
    if (items.length) onChange((current) => [...new Set([...current, ...items])].slice(0, max));
    setDraft("");
  };

  return (
    <div>
      <Label htmlFor={id} empty={empty} done={done}>{label}</Label>
      {values.length > 0 && (
        <ul className="mb-1.5 flex flex-wrap gap-1.5">
          {values.map((value) => (
            <li key={value} className="flex items-center gap-1 rounded-md border border-line bg-surface-2 py-0.5 pl-2 pr-0.5 text-[13px] font-medium">
              <span className="break-all">{value}</span>
              <button type="button" aria-label={`Remove ${value}`} onClick={() => onChange((c) => c.filter((v) => v !== value))} className="grid h-5 w-5 place-items-center rounded hover:bg-line">
                <X size={12} weight="bold" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <input id={id} className="field" value={draft} placeholder={placeholder} enterKeyHint="enter" data-empty={empty}
        list={suggestions.length ? `${id}-list` : undefined} aria-invalid={error ? "true" : undefined}
        onChange={(e) => (commas && e.target.value.endsWith(",") ? add(e.target.value) : setDraft(e.target.value))}
        onKeyDown={(e) => {
          if (e.key === "Enter") { e.preventDefault(); add(draft); }
          else if (e.key === "Backspace" && !draft && values.length) onChange((c) => c.slice(0, -1));
        }}
        onBlur={() => add(draft)} />
      {suggestions.length > 0 && <datalist id={`${id}-list`}>{suggestions.filter((x) => !values.includes(x)).map((x) => <option key={x} value={x} />)}</datalist>}
      <Message error={error} hint={hint} />
    </div>
  );
}
