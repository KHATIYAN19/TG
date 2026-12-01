import { useId, useState } from "react";
import { MapPin } from "@phosphor-icons/react";

import { addressDraft, addressProblems } from "../../config/address.js";
import { INDIAN_STATES } from "../../config/states.js";
import { useSubmit } from "../../hooks/useSubmit.js";
import Alert from "../ui/Alert.jsx";
import Button from "../ui/Button.jsx";
import Dropdown from "../ui/Dropdown.jsx";
import TextField from "../ui/TextField.jsx";

const digits = (max) => (value) => value.replace(/\D/g, "").slice(0, max);

/* Where the printed book goes. onSave(address) must reject with the server's error. */
export default function AddressForm({ order, onSave, onCancel }) {
  const [form, setForm] = useState(() => addressDraft(order));
  const { busy, errors, failure, run, clearError } = useSubmit();
  const stateId = useId();

  const field = (name, clean = (v) => v) => ({
    name,
    value: form[name],
    error: errors[name],
    onChange: (value) => { setForm((f) => ({ ...f, [name]: clean(value) })); clearError(name); },
  });
  const state = field("state");

  const submit = (event) => {
    event.preventDefault();
    run(() => onSave(Object.fromEntries(Object.entries(form).map(([k, v]) => [k, v.trim()]))), addressProblems(form));
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-5" aria-label="Delivery address">
      <fieldset className="space-y-4">
        <legend className="mb-3 text-base font-extrabold">Who receives it</legend>
        <TextField label="Full name" autoComplete="shipping name" maxLength={60} {...field("fullName")} />
        <div className="grid items-start gap-4 sm:grid-cols-2">
          <TextField label="Mobile number" type="tel" inputMode="numeric" autoComplete="shipping tel-national" placeholder="10-digit number" hint="The delivery person calls this number." {...field("phone", digits(10))} />
          <TextField label="Other number" optional type="tel" inputMode="numeric" autoComplete="off" {...field("altPhone", digits(10))} />
        </div>
      </fieldset>

      <fieldset className="space-y-4">
        <legend className="mb-3 text-base font-extrabold">Delivery address</legend>
        <TextField label="House / flat number and building" autoComplete="shipping address-line1" maxLength={120} {...field("line1")} />
        <TextField label="Street, area or village" autoComplete="shipping address-line2" maxLength={120} {...field("line2")} />
        <TextField label="Landmark" optional autoComplete="off" maxLength={80} placeholder="e.g. Near City Park" {...field("landmark")} />
        <div className="grid items-start gap-4 sm:grid-cols-2">
          <TextField label="PIN code" inputMode="numeric" autoComplete="shipping postal-code" {...field("pincode", digits(6))} />
          <TextField label="City / district" autoComplete="shipping address-level2" maxLength={60} {...field("city")} />
        </div>
        <div>
          <label htmlFor={stateId} className="mb-1.5 block text-sm font-bold">State</label>
          <Dropdown
            id={stateId} title="State" placeholder="Choose your state" value={state.value} onChange={state.onChange}
            options={INDIAN_STATES.map((s) => ({ value: s, label: s }))} invalid={Boolean(errors.state)}
          />
          {errors.state && <p className="mt-1.5 text-sm font-bold text-danger">{errors.state}</p>}
        </div>
        <p className="text-sm text-muted">Country: <strong className="text-ink">India</strong>. We deliver within India only.</p>
      </fieldset>

      <p className="rounded-2xl bg-sun-soft p-3 text-sm font-bold">Please check your address carefully. You can't change it after placing your order.</p>

      {failure && <Alert retryAfter={failure.retryAfter}>{failure.message}</Alert>}
      <div className="space-y-2">
        <Button variant="buy" size="lg" block busy={busy}>
          <MapPin size={22} weight="fill" aria-hidden="true" /> Place my order
        </Button>
        {onCancel && <Button type="button" variant="ghost" block disabled={busy} onClick={onCancel}>Cancel</Button>}
      </div>
    </form>
  );
}
