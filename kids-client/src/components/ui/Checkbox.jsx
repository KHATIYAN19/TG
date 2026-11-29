import { useId } from "react";

export default function Checkbox({ checked, onChange, error, children }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="flex min-h-11 cursor-pointer items-start gap-3 py-1 text-sm leading-6">
        <input
          id={id}
          type="checkbox"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
          aria-invalid={error ? "true" : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          className="mt-0.5 h-5 w-5 shrink-0 accent-[rgb(var(--primary))]"
        />
        <span>{children}</span>
      </label>
      {error && <p id={`${id}-error`} className="mt-1 text-sm font-bold text-danger">{error}</p>}
    </div>
  );
}
