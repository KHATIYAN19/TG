import { useId } from "react";

import { DIAL_COUNTRIES, dialOfIso } from "../../config/dialCodes.js";

/*
  Country code + number. The visible box shows the flag and code; the phone's own picker, laid over it,
  lists every country by name.
*/
export default function PhoneField({ iso, onIso, value, onChange, error, codeError }) {
  const id = useId();
  const chosen = DIAL_COUNTRIES.find((c) => c.iso === iso);
  const message = error || codeError;

  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-bold">Mobile number</label>
      <div className="flex gap-2">
        <div className="relative shrink-0">
          <div aria-hidden="true" className="field flex w-[6.75rem] items-center justify-between gap-1 px-3">
            <span className="whitespace-nowrap">{chosen?.flag} {dialOfIso(iso)}</span>
            <span className="text-xs text-muted">▼</span>
          </div>
          <select aria-label="Country code" autoComplete="tel-country-code" value={iso} onChange={(e) => onIso(e.target.value)} className="absolute inset-0 h-full w-full cursor-pointer text-base opacity-0">
            {DIAL_COUNTRIES.map((c) => <option key={c.iso} value={c.iso}>{c.flag} {c.name} ({c.dial})</option>)}
          </select>
        </div>
        <input
          id={id} type="tel" inputMode="numeric" autoComplete="tel-national" maxLength={15} placeholder="Mobile number"
          className="field min-w-0 flex-1" value={value} onChange={(e) => onChange(e.target.value.replace(/\D/g, ""))}
          aria-invalid={message ? "true" : undefined} aria-describedby={message ? `${id}-error` : undefined}
        />
      </div>
      {message && <p id={`${id}-error`} className="mt-1.5 text-sm font-bold text-danger">{message}</p>}
    </div>
  );
}
