import Field, { describedBy } from "./Field.jsx";

/* Spread react-hook-form's register() onto it (React 19 passes `ref` as a normal prop). */
export default function TextField({ id, label, error, hint, action, ...input }) {
  return (
    <Field id={id} label={label} error={error} hint={hint} action={action}>
      <input id={id} className="field" aria-invalid={error ? "true" : undefined} aria-describedby={describedBy(id, error, hint)} {...input} />
    </Field>
  );
}
