/* The form for a guide's CA record, with a preview of what students see. Used by guides and by admins. */
import { useState } from "react";

import { useFetch } from "../../hooks/useFetch.js";
import Button from "../ui/Button.jsx";
import Alert, { FailureAlert } from "../ui/Alert.jsx";
import Field, { FieldError } from "../ui/Field.jsx";
import { Loaded, Section } from "../../admin/ui/kit.jsx";
import { useToast } from "../../admin/ui/Toast.jsx";
import GuideRecord from "./GuideRecord.jsx";

const emptyGroup = () => ({ cleared: false, attempts: "", month: "", year: "" });
const blank = () => ({
  headline: "", about: "", currentStatus: "",
  foundation: { result: "", attempts: "", month: "", year: "" },
  intermediate: { group1: emptyGroup(), group2: emptyGroup() },
  final: { group1: emptyGroup(), group2: emptyGroup() },
  articleship: { status: "", firmType: "" },
  achievements: "", languages: ["english"],
});

const text = (v) => (v === undefined || v === null ? "" : String(v));
const passText = (b = {}) => ({ attempts: text(b.attempts), month: text(b.month), year: text(b.year) });
const toForm = (p) => (!p ? blank() : {
  headline: p.headline, about: p.about, currentStatus: p.currentStatus,
  foundation: { result: p.foundation.result, ...passText(p.foundation) },
  ...Object.fromEntries(["intermediate", "final"].map((l) => [l, Object.fromEntries(["group1", "group2"].map((g) => [g, { cleared: p[l][g].cleared, ...passText(p[l][g]) }]))])),
  articleship: { status: p.articleship.status, firmType: text(p.articleship.firmType) },
  achievements: (p.achievements || []).join("\n"), languages: p.languages,
});

const passValues = (b) => ({
  ...(b.attempts !== "" ? { attempts: Number(b.attempts) } : {}),
  ...(b.month ? { month: b.month } : {}),
  ...(b.year !== "" ? { year: Number(b.year) } : {}),
});
const toPayload = (f) => ({
  headline: f.headline, about: f.about, currentStatus: f.currentStatus,
  foundation: { result: f.foundation.result, ...passValues(f.foundation) },
  ...Object.fromEntries(["intermediate", "final"].map((l) => [l, Object.fromEntries(["group1", "group2"].map((g) => [g, { cleared: f[l][g].cleared, ...(f[l][g].cleared ? passValues(f[l][g]) : {}) }]))])),
  articleship: { status: f.articleship.status, ...(f.articleship.firmType ? { firmType: f.articleship.firmType } : {}) },
  achievements: f.achievements.split("\n").map((v) => v.trim()).filter(Boolean),
  languages: f.languages,
});

function Choice({ id, label, value, onChange, options, error, empty = "Choose one" }) {
  return (
    <Field id={id} label={label} error={error}>
      <select id={id} className="field !px-2.5" aria-invalid={error ? "true" : undefined} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{empty}</option>
        {options.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
      </select>
    </Field>
  );
}

/* Attempts, exam month and year of something that was cleared. */
function PassFields({ path, value, onChange, options, errors }) {
  const num = (key, label, props) => (
    <Field id={`g-${path}.${key}`} label={label} error={errors[`${path}.${key}`]}>
      <input id={`g-${path}.${key}`} type="number" inputMode="numeric" className="field" aria-invalid={errors[`${path}.${key}`] ? "true" : undefined} value={value[key]} onChange={(e) => onChange({ ...value, [key]: e.target.value })} {...props} />
    </Field>
  );
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
      {num("attempts", "Attempts taken", { min: 1, max: options.limits.maxAttempts, placeholder: "e.g. 1" })}
      <Choice id={`g-${path}.month`} label="Exam month (optional)" empty="—" value={value.month} onChange={(month) => onChange({ ...value, month })} options={options.examMonths} />
      {num("year", "Year (optional)", { min: options.limits.firstExamYear, max: new Date().getFullYear(), placeholder: "e.g. 2023" })}
    </div>
  );
}

function Editor({ data, save, onSaved }) {
  const toast = useToast();
  const [state, setState] = useState(data);
  const [form, setForm] = useState(() => toForm(data.profile));
  const [errors, setErrors] = useState({});
  const [failure, setFailure] = useState(null);
  const [busy, setBusy] = useState(false);
  const { options } = state;
  const set = (key) => (value) => { setForm((f) => ({ ...f, [key]: value })); setErrors({}); };

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true); setFailure(null); setErrors({});
    try {
      const next = await save(toPayload(form));
      setState(next); setForm(toForm(next.profile)); toast("CA record saved."); onSaved?.(next);
    } catch (error) {
      const found = {};
      for (const i of error.issues || []) {
        // "achievements.0" belongs to the achievements box.
        const path = String(i.path).replace(/^(achievements|languages)\.\d+$/, "$1");
        found[path] ||= i.message;
      }
      setErrors(found); setFailure(error);
      requestAnimationFrame(() => document.querySelector('[aria-invalid="true"]')?.focus());
    } finally {
      setBusy(false);
    }
  };

  const textBox = (key, label, rows, hint, max) => (
    <Field id={`g-${key}`} label={label} error={errors[key]} hint={hint}>
      {rows
        ? <textarea id={`g-${key}`} rows={rows} maxLength={max} className="field !h-auto py-2.5" aria-invalid={errors[key] ? "true" : undefined} value={form[key]} onChange={(e) => set(key)(e.target.value)} />
        : <input id={`g-${key}`} maxLength={max} className="field" aria-invalid={errors[key] ? "true" : undefined} value={form[key]} onChange={(e) => set(key)(e.target.value)} />}
    </Field>
  );

  return (
    <div className="grid items-start gap-5 xl:grid-cols-3">
      <form onSubmit={submit} noValidate className="grid min-w-0 gap-5 xl:col-span-2">
        <Alert tone="warn">Students see this record <b>instead of a name</b>. Don't write a name, phone number, email, link or social media handle.</Alert>

        <Section title="Introduction">
          <div className="grid gap-4">
            {textBox("headline", "Headline", 0, "For example: Cleared CA Final in the first attempt", options.limits.headline[1])}
            {textBox("about", "About your preparation and how you can help", 4, `${options.limits.about[0]} to ${options.limits.about[1]} characters (${form.about.trim().length})`, options.limits.about[1])}
            <Choice id="g-currentStatus" label="Where you are today" value={form.currentStatus} onChange={set("currentStatus")} options={options.currentStatus} error={errors.currentStatus} />
          </div>
        </Section>

        <Section title="CA Foundation">
          <div className="grid gap-3">
            <Choice id="g-foundation.result" label="Result" value={form.foundation.result} onChange={(result) => set("foundation")({ ...form.foundation, result })} options={options.foundationResults} error={errors["foundation.result"]} />
            {form.foundation.result === "cleared" && <PassFields path="foundation" value={form.foundation} onChange={set("foundation")} options={options} errors={errors} />}
          </div>
        </Section>

        {[["intermediate", "CA Intermediate"], ["final", "CA Final"]].map(([level, title]) => (
          <Section key={level} title={title}>
            <div className="grid gap-3">
              {[["group1", "Group 1"], ["group2", "Group 2"]].map(([group, label]) => (
                <div key={group} className="grid gap-3 rounded-xl border border-line p-3">
                  <label className="flex cursor-pointer items-center gap-2.5 text-sm font-bold text-ink">
                    <input type="checkbox" className="h-5 w-5 accent-primary" checked={form[level][group].cleared} onChange={(e) => set(level)({ ...form[level], [group]: { ...form[level][group], cleared: e.target.checked } })} />
                    I have cleared {label}
                  </label>
                  {form[level][group].cleared && <PassFields path={`${level}.${group}`} value={form[level][group]} onChange={(v) => set(level)({ ...form[level], [group]: v })} options={options} errors={errors} />}
                </div>
              ))}
            </div>
          </Section>
        ))}

        <Section title="Articleship and more">
          <div className="grid gap-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <Choice id="g-articleship.status" label="Articleship" value={form.articleship.status} onChange={(status) => set("articleship")({ ...form.articleship, status })} options={options.articleshipStatus} error={errors["articleship.status"]} />
              {["completed", "ongoing"].includes(form.articleship.status) && (
                <Choice id="g-articleship.firmType" label="Type of firm (optional)" empty="—" value={form.articleship.firmType} onChange={(firmType) => set("articleship")({ ...form.articleship, firmType })} options={options.firmTypes} />
              )}
            </div>
            {textBox("achievements", "Achievements (optional)", 3, "One per line, up to 5. For example: All India Rank 42, Exemption in Audit")}
            <fieldset>
              <legend className="label">Languages you can talk in</legend>
              <div className="flex flex-wrap gap-x-4 gap-y-2">
                {options.languages.map((l) => (
                  <label key={l.key} className="flex min-h-9 cursor-pointer items-center gap-2 text-sm">
                    <input type="checkbox" className="h-[18px] w-[18px] accent-primary" checked={form.languages.includes(l.key)}
                      onChange={() => set("languages")(form.languages.includes(l.key) ? form.languages.filter((x) => x !== l.key) : [...form.languages, l.key])} />
                    {l.label}
                  </label>
                ))}
              </div>
              <FieldError id="g-languages">{errors.languages}</FieldError>
            </fieldset>
          </div>
        </Section>

        <FailureAlert failure={failure} />
        <Button type="submit" busy={busy} className="sm:!w-56 sm:justify-self-end">Save CA record</Button>
      </form>

      <aside className="min-w-0 xl:sticky xl:top-6">
        <Section title="What students see">
          {state.preview ? <GuideRecord guide={state.preview} /> : <p className="text-sm text-muted">Save your record to see the preview.</p>}
          {state.complete && !state.verified && <p className="mt-3 text-xs text-muted">Our team can check your record and mark it. Any change removes that mark.</p>}
        </Section>
      </aside>
    </div>
  );
}

/* load() and save(values) both answer with the record. */
export default function GuideProfileEditor({ load, save, cacheKey, onSaved, children }) {
  const query = useFetch(load, cacheKey);
  return <Loaded query={query}>{(data) => <>{children?.(data, query)}<Editor key={`${data.verified}`} data={data} save={save} onSaved={onSaved} /></>}</Loaded>;
}
