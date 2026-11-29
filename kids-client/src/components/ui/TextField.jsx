import { useId } from "react";

export default function TextField({ label, error, hint, optional, onChange, trailing, className = "", ...props }) {
  const id = useId();
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;

  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1.5 block text-sm font-bold">
        {label} {optional && <span className="font-semibold text-muted">(optional)</span>}
      </label>
      <div className="relative">
        <input
          id={id}
          className={`field ${trailing ? "pr-14" : ""}`}
          aria-invalid={error ? "true" : undefined}
          aria-describedby={describedBy}
          onChange={(e) => onChange(e.target.value)}
          {...props}
        />
        {trailing}
      </div>
      {error ? (
        <p id={`${id}-error`} className="mt-1.5 text-sm font-bold text-danger">{error}</p>
      ) : (
        hint && <p id={`${id}-hint`} className="mt-1.5 text-sm text-muted">{hint}</p>
      )}
    </div>
  );
}
