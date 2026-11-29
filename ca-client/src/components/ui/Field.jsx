import { WarningCircle } from "@phosphor-icons/react";

export const errorId = (id) => `${id}-error`;
export const hintId = (id) => `${id}-hint`;
export const describedBy = (id, error, hint) => (error ? errorId(id) : hint ? hintId(id) : undefined);

export function FieldError({ id, children }) {
  if (!children) return null;
  return (
    <p id={errorId(id)} className="mt-1.5 flex items-start gap-1.5 text-[12.5px] leading-snug text-danger">
      <WarningCircle size={15} weight="fill" className="mt-px shrink-0" aria-hidden="true" />
      {children}
    </p>
  );
}

/* Label + control + hint or error. */
export default function Field({ id, label, error, hint, action, children }) {
  return (
    <div className="min-w-0">
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="label">{label}</label>
        {action}
      </div>
      {children}
      {error ? <FieldError id={id}>{error}</FieldError>
        : hint && <p id={hintId(id)} className="mt-1.5 text-xs leading-normal text-muted">{hint}</p>}
    </div>
  );
}
