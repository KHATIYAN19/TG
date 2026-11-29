import { useEffect, useRef, useState } from "react";
import { CheckCircle, WarningCircle } from "@phosphor-icons/react";

import { adminGet, api } from "../../api/client.js";
import { useFetch } from "../../hooks/useFetch.js";
import Button from "../../components/ui/Button.jsx";
import Alert, { FailureAlert } from "../../components/ui/Alert.jsx";
import Field, { FieldError, describedBy } from "../../components/ui/Field.jsx";
import { pairs } from "../useOptions.js";
import { Btn, Section } from "../ui/kit.jsx";
import { errorsFrom } from "./formModel.js";
import SlotPicker from "./SlotPicker.jsx";

function Text({ name, label, hint, error, area, value, onChange, ...props }) {
  const id = `s-${name}`;
  const common = { id, value, "aria-invalid": error ? "true" : undefined, "aria-describedby": describedBy(id, error, hint), onChange: (e) => onChange(e.target.value), ...props };
  return (
    <Field id={id} label={label} error={error} hint={hint}>
      {area ? <textarea {...common} className="field !h-auto py-2.5" rows={area} /> : <input {...common} className="field" />}
    </Field>
  );
}

function Choice({ name, label, error, value, onChange, options, placeholder }) {
  const id = `s-${name}`;
  return (
    <Field id={id} label={label} error={error}>
      <select id={id} className="field !px-2.5" aria-invalid={error ? "true" : undefined} value={value} onChange={(e) => onChange(e.target.value)}>
        {placeholder && <option value="">{placeholder}</option>}
        {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
      </select>
    </Field>
  );
}

function Checks({ label, error, options, value, onChange }) {
  return (
    <fieldset aria-invalid={error ? "true" : undefined}>
      <legend className="label">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map(([v, text]) => {
          const on = value.includes(v);
          return (
            <label key={v} className={`flex min-h-10 cursor-pointer items-center gap-2 rounded-[10px] border px-3 text-sm ${on ? "border-primary bg-soft font-bold text-ink" : "border-field-line"}`}>
              <input type="checkbox" className="h-4 w-4 accent-primary" checked={on} onChange={() => onChange(on ? value.filter((x) => x !== v) : [...value, v])} />
              {text}
            </label>
          );
        })}
      </div>
      <FieldError id={`s-${label}`}>{error}</FieldError>
    </fieldset>
  );
}

/* Pick which account hosts the session. */
function HostPicker({ value, onChange, me, error }) {
  const [search, setSearch] = useState("");
  const [term, setTerm] = useState("");
  useEffect(() => { const t = setTimeout(() => setTerm(search), 400); return () => clearTimeout(t); }, [search]);
  const hosts = useFetch(() => adminGet("/hosts", { search: term, limit: 100 }), `hosts-${term}`);
  const chosen = useFetch(() => adminGet(`/hosts/${value}`), `chosen-${value}`, { skip: !value });
  const options = (hosts.data?.hosts || []).filter((h) => h.id !== me.id).map((h) => [h.id, `${h.name} (${h.email})${h.guideComplete ? "" : " · no CA record yet"}`]);
  const chosenUser = chosen.data?.user;
  if (chosenUser && value !== me.id && !options.some(([id]) => id === value)) options.unshift([value, `${chosenUser.name} (${chosenUser.email})`]);

  return (
    <div className="grid gap-2 sm:grid-cols-2">
      <Text name="hostSearch" label="Find a host" placeholder="Name or email" value={search} onChange={setSearch} maxLength={120} type="search" />
      <Choice name="hostId" label="Host" error={error} value={value} onChange={onChange} placeholder={`Me (${me.name})`} options={options} />
    </div>
  );
}

/*
  mode "create": many slots allowed. mode "edit": one slot.
  `submit(form)` calls the API and throws on failure.
  asAdmin: choose the host and publish directly. Otherwise a host creating their own.
*/
export default function SessionForm({ mode, initial, options, me, asAdmin = false, publishLabel, publishHint, submitLabel, submit, onCancel }) {
  const [form, setForm] = useState(initial);
  const [errors, setErrors] = useState({ fields: {}, dates: {} });
  const [failure, setFailure] = useState(null);
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState(null);
  const formRef = useRef(null);
  const max = options.limits.maxBatchSize;
  // Editing a field clears its old error, so a stale message never sits under a corrected value.
  const set = (name) => (value) => {
    setForm((f) => ({ ...f, [name]: value }));
    setErrors((x) => (x.fields[name] ? { ...x, fields: { ...x.fields, [name]: undefined } } : x));
  };
  const e = errors.fields;

  const checkLink = async () => {
    const url = form.url.trim();
    if (!url) return setLink(null);
    try {
      setLink(await api("/host/meeting-url/check", { body: { url }, auth: true }));
    } catch {
      setLink(null); // the server checks again on save
    }
  };

  const changeDates = (dates) => { setForm((f) => ({ ...f, dates })); setErrors((x) => ({ ...x, dates: {} })); };

  const onSubmit = async (event) => {
    event.preventDefault();
    if (busy) return;
    setFailure(null);
    const missing = !form.dates.length ? { none: "Add at least one time slot" }
      : Object.fromEntries(form.dates.map((d, i) => [i, d ? "" : "Choose a date and time"]).filter(([, m]) => m));
    setErrors({ fields: {}, dates: missing });
    if (Object.keys(missing).length) return;

    setBusy(true);
    try {
      await submit(form);
    } catch (error) {
      setErrors(errorsFrom(error.issues));
      setFailure(error);
      setBusy(false);
      requestAnimationFrame(() => {
        const bad = formRef.current?.querySelector('[aria-invalid="true"]');
        (bad || formRef.current)?.scrollIntoView({ block: "center" });
        bad?.focus?.();
      });
    }
  };

  const problems = failure?.code === "BATCH_INVALID"
    ? failure.issues.map((i) => `Slot ${i.index + 1}: ${i.message}`).filter((m, i, all) => all.indexOf(m) === i)
    : [];

  return (
    <form ref={formRef} onSubmit={onSubmit} noValidate className="grid gap-5">
      <FailureAlert failure={failure} />
      {problems.length > 0 && <Alert tone="warn"><ul className="grid gap-1">{problems.slice(0, 12).map((p) => <li key={p}>{p}</li>)}</ul></Alert>}

      {mode === "create" && asAdmin && (
        <Section title="Host (the guide)"><HostPicker value={form.hostId} onChange={set("hostId")} me={me} error={e.hostId} /></Section>
      )}

      <Section title="What is this slot for?">
        <div className="grid gap-4">
          <p className="rounded-xl border border-soft-line bg-soft px-3.5 py-2.5 text-sm">One slot is for <b>one student</b>, who brings their own questions. Your CA record is shown with it, so don't write your name here.</p>
          <Text name="title" label="Title" value={form.title} onChange={set("title")} error={e.title} maxLength={120} hint="For example: Ask me about planning your Intermediate groups" />
          <Text name="description" label="What can the student get help with?" value={form.description} onChange={set("description")} error={e.description} maxLength={3000} hint={`At least 30 characters (${form.description.trim().length})`} area={4} />
          <Choice name="category" label="Topic" value={form.category} onChange={set("category")} error={e.category} placeholder="Choose a topic" options={pairs(options.categories)} />
          <Checks label="CA levels you can help with" options={pairs(options.caLevels)} value={form.caLevels} onChange={set("caLevels")} error={e.caLevels} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Text name="durationMinutes" label="Length (minutes)" type="number" inputMode="numeric" min="15" max="480" value={form.durationMinutes} onChange={set("durationMinutes")} error={e.durationMinutes} />
            <Text name="priceInr" label="Price (₹)" type="number" inputMode="numeric" min="0" value={form.priceInr} onChange={set("priceInr")} error={e.priceInr} hint="0 = free" />
          </div>
        </div>
      </Section>

      <Section title={mode === "create" ? "Time slots" : "Date and time"}>
        <p className="mb-3 text-sm text-muted">Times are in your local time ({Intl.DateTimeFormat().resolvedOptions().timeZone}).</p>
        {mode === "create"
          ? <SlotPicker slots={form.dates} onChange={changeDates} max={options.limits.maxBatchSize} errors={errors.dates} />
          : <div className="sm:max-w-[280px]"><Text name="date-0" label="Starts" type="datetime-local" value={form.dates[0]} error={errors.dates[0]} onChange={(v) => changeDates([v])} /></div>}
      </Section>

      <Section title="Meeting (private: sent only to the student who books)">
        <div className="grid gap-4">
          <div>
            <Text name="url" label="Meeting link" type="url" placeholder="https://meet.google.com/abc-defg-hij" value={form.url} error={e.url}
              onChange={(v) => { set("url")(v); setLink(null); }} onBlur={checkLink} autoCapitalize="none" spellCheck="false" />
            {link && !e.url && (
              <p role="status" className={`mt-1.5 flex items-start gap-1.5 text-[13px] ${link.valid ? "text-success" : "text-danger"}`}>
                {link.valid ? <CheckCircle size={16} weight="fill" aria-hidden="true" /> : <WarningCircle size={16} weight="fill" aria-hidden="true" />}
                {link.valid ? `Looks like a ${link.providerLabel} link. Open it once to be sure it works.` : link.message}
              </p>
            )}
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <Text name="passcode" label="Passcode" value={form.passcode} onChange={set("passcode")} error={e.passcode} maxLength={60} autoComplete="off" />
            <Text name="instructions" label="Joining instructions" value={form.instructions} onChange={set("instructions")} error={e.instructions} maxLength={1000} area={2} />
          </div>
        </div>
      </Section>

      {mode === "create" && (
        <label className="flex cursor-pointer items-start gap-2.5 rounded-2xl border border-line bg-surface p-4 text-sm">
          <input type="checkbox" className="mt-0.5 h-5 w-5 accent-primary" checked={form.publish} onChange={(ev) => set("publish")(ev.target.checked)} />
          <span><b className="text-ink">{publishLabel}</b><span className="block text-muted">{publishHint}</span></span>
        </label>
      )}

      <div className="grid grid-cols-2 gap-3 sm:flex sm:justify-end">
        <Button variant="outline" className="sm:!w-40" onClick={onCancel} disabled={busy}>Cancel</Button>
        <Button type="submit" className="sm:!w-56" busy={busy}>{submitLabel(form)}</Button>
      </div>
    </form>
  );
}
