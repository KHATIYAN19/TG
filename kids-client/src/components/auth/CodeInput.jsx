import TextField from "../ui/TextField.jsx";

/* One real input (so SMS/email autofill and paste work), styled as a code. */
export default function CodeInput({ value, onChange, error }) {
  return (
    <TextField
      label="6-digit code"
      inputMode="numeric"
      autoComplete="one-time-code"
      placeholder="••••••"
      maxLength={12}
      autoFocus
      value={value}
      onChange={(v) => onChange(v.replace(/\D/g, "").slice(0, 6))}
      error={error}
      style={{ textAlign: "center", fontSize: "1.5rem", fontWeight: 800, letterSpacing: "0.4em" }}
    />
  );
}
