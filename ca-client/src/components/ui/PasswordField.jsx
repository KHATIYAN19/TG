import { useState } from "react";
import { Eye, EyeSlash } from "@phosphor-icons/react";

import Field, { describedBy } from "./Field.jsx";

export default function PasswordField({ id, label, error, hint, action, children, ...input }) {
  const [shown, setShown] = useState(false);
  const Icon = shown ? EyeSlash : Eye;
  return (
    <Field id={id} label={label} error={error} hint={hint} action={action}>
      <div className="relative">
        <input
          id={id}
          type={shown ? "text" : "password"}
          className="field pr-12"
          autoCapitalize="none"
          spellCheck="false"
          aria-invalid={error ? "true" : undefined}
          aria-describedby={describedBy(id, error, hint)}
          {...input}
        />
        <button
          type="button"
          onClick={() => setShown((v) => !v)}
          aria-label={shown ? "Hide password" : "Show password"}
          aria-pressed={shown}
          className="absolute right-1 top-1/2 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-lg text-muted hover:text-primary"
        >
          <Icon size={20} aria-hidden="true" />
        </button>
      </div>
      {children}
    </Field>
  );
}
