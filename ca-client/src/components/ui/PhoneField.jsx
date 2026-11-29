import { COUNTRIES, countryOf, flagOf } from "../../config/countries.js";
import Field, { describedBy } from "./Field.jsx";

/* Country code + mobile number. Pass the two register() results and the watched dial code. */
export default function PhoneField({ id = "mobile", label = "Mobile number", error, dial, countryProps, mobileProps }) {
  const country = countryOf(dial);
  return (
    <Field id={id} label={label} error={error}>
      <div className="flex gap-2">
        <select aria-label="Country code" className="field !w-[5.5rem] shrink-0 !px-2 xs:!w-[7.5rem]" {...countryProps}>
          {COUNTRIES.map((c) => (
            <option key={c.iso} value={c.dial}>{flagOf(c.iso)} {c.dial} {c.name}</option>
          ))}
        </select>
        <input
          id={id}
          type="tel"
          inputMode="numeric"
          autoComplete="tel-national"
          maxLength={(country?.max || 15) + 4 /* room for typed spaces; they are removed */}
          placeholder={country && country.min === country.max ? `${country.min}-digit number` : "Mobile number"}
          className="field min-w-0 flex-1 placeholder:text-sm"
          aria-invalid={error ? "true" : undefined}
          aria-describedby={describedBy(id, error)}
          {...mobileProps}
        />
      </div>
    </Field>
  );
}
