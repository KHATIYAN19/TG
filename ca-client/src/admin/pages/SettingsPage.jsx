/* Platform rules for guidance sessions: what hosts are allowed to do. */
import { useState } from "react";

import { adminGet, adminSend } from "../../api/client.js";
import { useFetch } from "../../hooks/useFetch.js";
import Button from "../../components/ui/Button.jsx";
import { FailureAlert } from "../../components/ui/Alert.jsx";
import Field, { FieldError } from "../../components/ui/Field.jsx";
import { Loaded, PageHeader, Section } from "../ui/kit.jsx";
import { useToast } from "../ui/Toast.jsx";

const TOGGLES = [
  ["creationEnabled", "Hosts can create sessions", "Turn off to pause creating and submitting for every host."],
  ["requireReview", "Review before publishing", "A host's session goes public only after an admin approves it."],
  ["allowPaid", "Allow paid sessions", "Hosts may set a price above zero. Students pay when they book."],
];
const NUMBERS = [
  ["maxPriceInr", "Highest price (₹)", 0, 100000],
  ["maxOpenSessions", "Open sessions per host", 0, 500],
  ["minLeadMinutes", "Minimum notice (minutes)", 0, 10080],
  ["maxAdvanceDays", "How far ahead (days)", 1, 730],
];

export default function SettingsPage() {
  const query = useFetch(() => adminGet("/guidance-settings"), "settings");
  return (
    <div className="mx-auto grid w-full max-w-3xl gap-5">
      <PageHeader title="Session rules" subtitle="These apply to every host. You can override some per user, from the user's page." />
      <Loaded query={query}>{(data) => <SettingsForm initial={data.settings} providers={data.providers} />}</Loaded>
    </div>
  );
}

const toForm = (s) => ({ ...s, ...Object.fromEntries(NUMBERS.map(([k]) => [k, String(s[k])])), extraMeetingDomains: s.extraMeetingDomains.join("\n") });
const toValues = (f) => ({
  ...f,
  ...Object.fromEntries(NUMBERS.map(([k]) => [k, f[k].trim() === "" ? null : Number(f[k])])),
  extraMeetingDomains: f.extraMeetingDomains.split(/[\s,]+/).map((v) => v.trim().toLowerCase()).filter(Boolean),
});

function SettingsForm({ initial, providers }) {
  const toast = useToast();
  const [saved, setSaved] = useState(initial);
  const [form, setForm] = useState(() => toForm(initial));
  const [errors, setErrors] = useState({});
  const [failure, setFailure] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }));

  const values = toValues(form);
  const changes = Object.fromEntries(Object.entries(values).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(saved[k])));
  const dirty = Object.keys(changes).length > 0;

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setFailure(null);
    setErrors({});
    try {
      const data = await adminSend("PUT", "/guidance-settings", changes);
      setSaved(data.settings);
      setForm(toForm(data.settings));
      toast("Rules saved.");
    } catch (error) {
      const found = {};
      for (const issue of error.issues || []) found[String(issue.path).split(".")[0]] ||= issue.message;
      setErrors(found);
      setFailure(error);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate className="grid gap-5">
      <FailureAlert failure={failure} />
      <Section title="Permissions">
        <div className="grid gap-3.5">
          {TOGGLES.map(([key, label, hint]) => (
            <label key={key} className="flex cursor-pointer items-start gap-3">
              <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-primary" checked={form[key]} onChange={(e) => set(key, e.target.checked)} />
              <span><b className="text-sm text-ink">{label}</b><span className="block text-xs text-muted">{hint}</span></span>
            </label>
          ))}
        </div>
      </Section>
      <Section title="Limits">
        <div className="grid gap-4 sm:grid-cols-2">
          {NUMBERS.map(([key, label, min, max]) => (
            <Field key={key} id={key} label={label} error={errors[key]}>
              <input id={key} type="number" inputMode="numeric" min={min} max={max} className="field" aria-invalid={errors[key] ? "true" : undefined} value={form[key]} onChange={(e) => set(key, e.target.value)} />
            </Field>
          ))}
        </div>
      </Section>
      <Section title="Allowed meeting links">
        <div className="grid gap-4">
          <fieldset className="grid gap-2 sm:grid-cols-2">
            <legend className="label">Services</legend>
            {providers.map((p) => (
              <label key={p.key} className="flex cursor-pointer items-start gap-2.5 text-sm">
                <input type="checkbox" className="mt-0.5 h-[18px] w-[18px] shrink-0 accent-primary" checked={form.allowedProviders.includes(p.key)}
                  onChange={() => set("allowedProviders", form.allowedProviders.includes(p.key) ? form.allowedProviders.filter((x) => x !== p.key) : [...form.allowedProviders, p.key])} />
                <span className="min-w-0"><b className="text-ink">{p.label}</b><span className="block break-all text-xs text-muted">{p.example}</span></span>
              </label>
            ))}
          </fieldset>
          <FieldError id="allowedProviders">{errors.allowedProviders}</FieldError>
          <Field id="domains" label="Extra domains" error={errors.extraMeetingDomains} hint="One exact host name per line, like meet.mycompany.com">
            <textarea id="domains" className="field !h-auto py-2.5" rows={3} autoCapitalize="none" spellCheck="false" aria-invalid={errors.extraMeetingDomains ? "true" : undefined} value={form.extraMeetingDomains} onChange={(e) => set("extraMeetingDomains", e.target.value)} />
          </Field>
        </div>
      </Section>
      <div className="grid grid-cols-2 gap-3 sm:flex sm:justify-end">
        <Button variant="outline" className="sm:!w-40" disabled={!dirty || busy} onClick={() => { setForm(toForm(saved)); setErrors({}); setFailure(null); }}>Undo</Button>
        <Button type="submit" className="sm:!w-40" busy={busy} disabled={!dirty}>Save rules</Button>
      </div>
    </form>
  );
}
