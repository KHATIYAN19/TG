import { useId, useState } from "react";

import { buyerMobileProblem, DIAL_COUNTRIES, dialOfIso } from "../../config/dialCodes.js";
import Dropdown from "../ui/Dropdown.jsx";

const option = (c) => ({ value: c.iso, label: c.name, icon: c.flag, note: c.dial });
// India first: most buyers are there.
const COUNTRY_OPTIONS = [...DIAL_COUNTRIES.filter((c) => c.iso === "IN"), ...DIAL_COUNTRIES.filter((c) => c.iso !== "IN")].map(option);

/* Digits only. A number pasted with its country code ("+91 98…") loses the code. */
const clean = (typed, dial) => {
  const digits = typed.replace(/\D/g, "");
  const code = dial.slice(1);
  return typed.trim().startsWith("+") && digits.startsWith(code) ? digits.slice(code.length) : digits;
};

/* Country code + number, both required. The number is checked as soon as the buyer leaves the box. */
export default function PhoneField({ iso, onIso, value, onChange, error, codeError }) {
  const id = useId();
  const [left, setLeft] = useState(false);
  const chosen = DIAL_COUNTRIES.find((c) => c.iso === iso);
  const dial = dialOfIso(iso);
  const message = error || codeError || (left && value ? buyerMobileProblem(dial, value) : "");

  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-bold">Mobile number</label>
      <div className="flex gap-2">
        <Dropdown
          title="Country code" value={iso} onChange={onIso} options={COUNTRY_OPTIONS} className="!w-[7.25rem] shrink-0"
          display={<span className="whitespace-nowrap">{chosen?.flag} {dial}</span>}
        />
        <input
          id={id} type="tel" inputMode="numeric" autoComplete="tel-national" maxLength={20} placeholder="Mobile number" required
          className="field min-w-0 flex-1" value={value}
          onChange={(e) => { setLeft(false); onChange(clean(e.target.value, dial)); }} onBlur={() => setLeft(true)}
          aria-invalid={message ? "true" : undefined} aria-describedby={message ? `${id}-error` : undefined}
        />
      </div>
      {message && <p id={`${id}-error`} className="mt-1.5 text-sm font-bold text-danger">{message}</p>}
    </div>
  );
}
