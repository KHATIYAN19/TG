import { COUNTRIES } from "../../config/countries.js";
import Dropdown from "../ui/Dropdown.jsx";
import TextField from "../ui/TextField.jsx";

export default function MobileField({ countryCode, onCountryCode, value, onChange, error }) {
  return (
    <div className="flex items-start gap-2">
      <div>
        <span className="mb-1.5 block text-sm font-bold">Code</span>
        <Dropdown
          title="Country code" value={countryCode} onChange={onCountryCode} className="!w-[7.25rem]" display={countryCode}
          options={COUNTRIES.map((c) => ({ value: c.dial, label: c.label }))}
        />
      </div>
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
