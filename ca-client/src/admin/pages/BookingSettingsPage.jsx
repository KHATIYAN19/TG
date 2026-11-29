/* Booking, cancellation, fee and automatic-refund rules. */
import { useState } from "react";

import { adminGet, adminSend } from "../../api/client.js";
import { useFetch } from "../../hooks/useFetch.js";
import { formatMoney, humanize } from "../../lib/format.js";
import { usePermissions } from "../usePermissions.js";
import Button from "../../components/ui/Button.jsx";
import Alert, { FailureAlert } from "../../components/ui/Alert.jsx";
import Field from "../../components/ui/Field.jsx";
import { Loaded, PageHeader, Section } from "../ui/kit.jsx";
import { useToast } from "../ui/Toast.jsx";

const NUMBERS = ["holdMinutes", "closeMinutesBefore", "cancelCutoffHours", "cancelFeeValue"];

export default function BookingSettingsPage() {
  const query = useFetch(() => adminGet("/booking-settings"), "booking-settings");
  return (
    <div className="mx-auto grid w-full max-w-3xl gap-5">
      <PageHeader title="Booking and refund rules" back={{ to: "/admin/bookings", label: "Bookings" }} />
      <Loaded query={query}>{(data) => <Form initial={data.settings} payments={data.payments} />}</Loaded>
    </div>
  );
}

const toForm = (s) => ({ ...s, ...Object.fromEntries(NUMBERS.map((k) => [k, String(s[k])])) });
const toValues = (f) => ({ ...f, ...Object.fromEntries(NUMBERS.map((k) => [k, String(f[k]).trim() === "" ? null : Number(f[k])])) });

function Toggle({ label, hint, checked, onChange, disabled }) {
  return (
    <label className="flex cursor-pointer items-start gap-3">
      <input type="checkbox" role="switch" className="mt-0.5 h-5 w-5 shrink-0 accent-primary" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span><b className="text-sm text-ink">{label}</b><span className="block text-xs leading-relaxed text-muted">{hint}</span></span>
    </label>
  );
}

function Form({ initial, payments }) {
  const can = usePermissions();
  const toast = useToast();
  const [saved, setSaved] = useState(initial);
  const [form, setForm] = useState(() => toForm(initial));
  const [errors, setErrors] = useState({});
  const [failure, setFailure] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v }));
  const changes = Object.fromEntries(Object.entries(toValues(form)).filter(([k, v]) => v !== saved[k]));
  const dirty = Object.keys(changes).length > 0;
  const readOnly = !can.refund;

  const number = (key, label, hint, min, max) => (
    <Field id={key} label={label} hint={hint} error={errors[key]}>
      <input id={key} type="number" inputMode="numeric" min={min} max={max} disabled={readOnly} className="field" aria-invalid={errors[key] ? "true" : undefined} value={form[key]} onChange={(e) => set(key)(e.target.value)} />
    </Field>
  );

  const example = 50000;
  const value = Number(form.cancelFeeValue) || 0;
  const fee = Math.max(0, Math.min(example, form.cancelFeeType === "flat" ? Math.round(value * 100) : Math.round((example * value) / 100)));

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true); setFailure(null); setErrors({});
    try {
      const data = await adminSend("PUT", "/booking-settings", changes);
      setSaved(data.settings); setForm(toForm(data.settings)); toast("Rules saved.");
    } catch (error) {
      const found = {};
      for (const i of error.issues || []) found[String(i.path).split(".")[0]] ||= i.message;
      setErrors(found); setFailure(error);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate className="grid gap-5">
      <Alert tone={payments.ready ? "success" : "error"}>
        {payments.ready
          ? <>Payments go through <b>{humanize(payments.current)}</b> in <b>{payments.mode}</b> mode. The gateway is set on the server (CA_PAYMENT_GATEWAY or PAYMENT_GATEWAY).</>
          : <><b>{humanize(payments.current)}</b> has no keys on the server, so paid sessions cannot be booked.</>}
      </Alert>
      {readOnly && <Alert tone="warn">You can view these rules. Changing them needs the refund permission.</Alert>}
      <FailureAlert failure={failure} />

      <Section title="Booking">
        <div className="grid gap-4">
          <Toggle label="Students can book" hint="Turn off to pause all new bookings." checked={form.bookingEnabled} onChange={set("bookingEnabled")} disabled={readOnly} />
          <div className="grid gap-4 sm:grid-cols-2">
            {number("holdMinutes", "Hold a seat while paying (minutes)", "5 to 120", 5, 120)}
            {number("closeMinutesBefore", "Close booking before start (minutes)", undefined, 0, 10080)}
          </div>
        </div>
      </Section>

      <Section title="Cancellation by students">
        <div className="grid gap-4">
          <Toggle label="Allow students to cancel" checked={form.cancellationEnabled} onChange={set("cancellationEnabled")} disabled={readOnly}
            hint="They sign in, open My bookings, see the refund, then confirm. Bookings keep the terms shown when they were made: later changes never make them worse." />
          <div className="grid gap-4 sm:grid-cols-3">
            {number("cancelCutoffHours", "Latest cancel (hours before)", undefined, 0, 720)}
            <Field id="cancelFeeType" label="Cancellation fee type">
              <select id="cancelFeeType" className="field !px-2.5" disabled={readOnly} value={form.cancelFeeType} onChange={(e) => set("cancelFeeType")(e.target.value)}>
                <option value="percent">Percent of amount paid</option>
                <option value="flat">Fixed amount (₹)</option>
              </select>
            </Field>
            {number("cancelFeeValue", form.cancelFeeType === "flat" ? "Fee (₹)" : "Fee (%)", "0 = no fee", 0)}
          </div>
          <p className="rounded-xl border border-soft-line bg-soft px-3.5 py-2.5 text-sm">
            {form.cancellationEnabled
              ? <>Example on a ₹500 booking: fee <b>{formatMoney(fee)}</b>, refund <b>{formatMoney(example - fee)}</b>.</>
              : "New bookings cannot be cancelled by students."}
            {" "}If you or the guide cancel a session, students always get a full refund.
          </p>
        </div>
      </Section>

      <Section title="Refunds">
        <Toggle label="Refund automatically" checked={form.autoRefund} onChange={set("autoRefund")} disabled={readOnly}
          hint="ON: the refund is sent to the gateway as soon as a booking is cancelled (by a student, by you, or because the session was cancelled). OFF: it waits in “Refund due” until an admin starts it." />
      </Section>

      <div className="grid grid-cols-2 gap-3 sm:flex sm:justify-end">
        <Button variant="outline" className="sm:!w-40" disabled={!dirty || busy} onClick={() => { setForm(toForm(saved)); setErrors({}); setFailure(null); }}>Undo</Button>
        <Button type="submit" className="sm:!w-40" busy={busy} disabled={!dirty || readOnly}>Save rules</Button>
      </div>
    </form>
  );
}
