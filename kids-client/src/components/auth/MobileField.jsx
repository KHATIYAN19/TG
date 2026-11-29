import { COUNTRIES } from "../../config/countries.js";
import TextField from "../ui/TextField.jsx";

export default function MobileField({ countryCode, onCountryCode, value, onChange, error }) {
  return (
    <div className="flex items-start gap-2">
      <label className="block">
        <span className="mb-1.5 block text-sm font-bold">Code</span>
        <select className="field w-[7.25rem] px-2" value={countryCode} onChange={(e) => onCountryCode(e.target.value)}>
          {COUNTRIES.map((c) => <option key={c.dial} value={c.dial}>{c.label}</option>)}
        </select>
      </label>
      <TextField
        className="min-w-0 flex-1"
        label="Mobile"
        optional
        type="tel"
        inputMode="numeric"
        autoComplete="tel-national"
        maxLength={15}
        value={value}
        onChange={(v) => onChange(v.replace(/\D/g, ""))}
        error={error}
      />
    </div>
  );
}
