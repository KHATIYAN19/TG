/* Choose the time slots: generate many at once, or add them one by one. Each slot is for ONE student. */
import { useState } from "react";
import { CalendarPlus, Lightning, Plus, Trash, X } from "@phosphor-icons/react";

import { FieldError } from "../../components/ui/Field.jsx";
import { Btn } from "../ui/kit.jsx";
import { generateSlots } from "./formModel.js";

const DAYS = [[1, "Mon"], [2, "Tue"], [3, "Wed"], [4, "Thu"], [5, "Fri"], [6, "Sat"], [0, "Sun"]];
const label = new Intl.DateTimeFormat("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

export default function SlotPicker({ slots, onChange, max, errors }) {
  const [bulk, setBulk] = useState({ from: "", to: "", weekdays: [], times: ["18:00"] });
  const [single, setSingle] = useState("");
  const [note, setNote] = useState("");
  const set = (patch) => { setBulk((b) => ({ ...b, ...patch })); setNote(""); };
  const preview = generateSlots(bulk).filter((s) => !slots.includes(s));
  const room = max - slots.length;

  const add = (more) => {
    const next = [...new Set([...slots, ...more])].sort();
    onChange(next.slice(0, max));
    setNote(next.length > max ? `Only ${max} slots can be created at once, so the later ones were left out.` : "");
  };

  return (
    <div className="grid gap-4">
      <div className="grid gap-3 rounded-xl border border-soft-line bg-soft p-3.5">
        <p className="flex items-center gap-2 text-sm font-extrabold text-ink"><Lightning size={17} weight="duotone" aria-hidden="true" />Add many slots at once</p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div><label htmlFor="bulk-from" className="label">From date</label><input id="bulk-from" type="date" className="field" value={bulk.from} onChange={(e) => set({ from: e.target.value, to: bulk.to || e.target.value })} /></div>
          <div><label htmlFor="bulk-to" className="label">To date</label><input id="bulk-to" type="date" className="field" min={bulk.from} value={bulk.to} onChange={(e) => set({ to: e.target.value })} /></div>
        </div>
        <fieldset>
          <legend className="label">On these days</legend>
          <div className="flex flex-wrap gap-1.5">
            {DAYS.map(([value, text]) => {
              const on = bulk.weekdays.includes(value);
              return (
                <button key={value} type="button" aria-pressed={on} onClick={() => set({ weekdays: on ? bulk.weekdays.filter((d) => d !== value) : [...bulk.weekdays, value] })}
                  className={`min-h-10 min-w-[3.1rem] rounded-[10px] border px-2 text-sm font-bold ${on ? "border-primary bg-primary text-on-primary" : "border-field-line bg-surface text-ink"}`}>{text}</button>
              );
            })}
          </div>
        </fieldset>
        <fieldset>
          <legend className="label">At these times</legend>
          <div className="flex flex-wrap items-center gap-2">
            {bulk.times.map((time, i) => (
              <span key={i} className="flex items-center gap-1">
                <input type="time" aria-label={`Time ${i + 1}`} className="field !w-[8.5rem]" value={time} onChange={(e) => set({ times: bulk.times.map((t, n) => (n === i ? e.target.value : t)) })} />
                {bulk.times.length > 1 && <button type="button" aria-label={`Remove time ${i + 1}`} className="grid h-9 w-8 place-items-center rounded-lg text-muted hover:text-danger" onClick={() => set({ times: bulk.times.filter((_, n) => n !== i) })}><X size={14} aria-hidden="true" /></button>}
              </span>
            ))}
            {bulk.times.length < 12 && <Btn size="sm" icon={Plus} onClick={() => set({ times: [...bulk.times, ""] })}>Another time</Btn>}
          </div>
        </fieldset>
        <Btn variant="primary" icon={CalendarPlus} className="justify-self-start" disabled={!preview.length || room <= 0} onClick={() => add(preview)}>
          {preview.length ? `Add ${Math.min(preview.length, Math.max(room, 0))} slot${Math.min(preview.length, room) === 1 ? "" : "s"}` : "Choose dates, days and times"}
        </Btn>
      </div>

      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-0 flex-1 sm:max-w-[260px]">
          <label htmlFor="single-slot" className="label">Or add one slot</label>
          <input id="single-slot" type="datetime-local" className="field" value={single} onChange={(e) => setSingle(e.target.value)} />
        </div>
        <Btn className="!h-[46px]" icon={Plus} disabled={!single || room <= 0} onClick={() => { add([single]); setSingle(""); }}>Add slot</Btn>
      </div>
      {note && <p role="status" className="text-sm text-warn">{note}</p>}

      <div>
        <div className="mb-2 flex items-center justify-between gap-2">
          <p className="text-sm font-extrabold text-ink" role="status">{slots.length} slot{slots.length === 1 ? "" : "s"} chosen <span className="font-medium text-muted">(up to {max})</span></p>
          {slots.length > 1 && <Btn size="sm" variant="ghost" icon={Trash} onClick={() => onChange([])}>Clear all</Btn>}
        </div>
        <FieldError id="slots">{errors.none}</FieldError>
        {slots.length > 0 && (
          <ul className="grid max-h-80 gap-2 overflow-y-auto sm:grid-cols-2 lg:grid-cols-3">
            {slots.map((slot, i) => (
              <li key={slot} aria-invalid={errors[i] ? "true" : undefined} tabIndex={errors[i] ? -1 : undefined} className={`rounded-[10px] border px-3 py-2 ${errors[i] ? "border-danger-line bg-danger-soft" : "border-line"}`}>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm text-ink">{label.format(new Date(slot))}</span>
                  <button type="button" aria-label={`Remove slot ${i + 1}`} className="-mr-1 grid h-8 w-8 shrink-0 place-items-center rounded-lg text-muted hover:text-danger" onClick={() => onChange(slots.filter((_, n) => n !== i))}><X size={14} aria-hidden="true" /></button>
                </div>
                {errors[i] && <p className="text-xs text-danger">{errors[i]}</p>}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
