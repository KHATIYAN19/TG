/* Converts between a session and the form's text values, and maps server errors back to fields. */
import { fromLocalInput, toLocalInput } from "../../lib/format.js";

export const emptyForm = () => ({
  hostId: "", title: "", description: "", category: "", caLevels: [], priceInr: "0", dates: [],
  durationMinutes: "30", url: "", passcode: "", instructions: "", publish: false,
});

export const formFrom = (s) => ({
  ...emptyForm(),
  hostId: s.host?.id || "", title: s.title, description: s.description, category: s.category, caLevels: s.caLevels,
  priceInr: String(s.priceInr), dates: [toLocalInput(s.startsAt)], durationMinutes: String(s.durationMinutes),
  url: s.meeting.url, passcode: s.meeting.passcode, instructions: s.meeting.instructions,
});

const number = (v) => (String(v).trim() === "" ? undefined : Number(v));

/* The fields the API expects, without the date(s). */
export const fieldsOf = (f) => ({
  title: f.title, description: f.description, category: f.category, caLevels: f.caLevels,
  priceInr: number(f.priceInr), durationMinutes: number(f.durationMinutes),
});

const meetingOf = (f) => ({ url: f.url.trim(), passcode: f.passcode, instructions: f.instructions });

/* One date -> a single create. Several -> the batch API (all or nothing). */
export const slotsRequest = (f) => {
  const fields = fieldsOf(f);
  const meeting = meetingOf(f);
  if (meeting.url || meeting.passcode || meeting.instructions) fields.meeting = meeting;
  return f.dates.length === 1
    ? { batch: false, body: { ...fields, startsAt: fromLocalInput(f.dates[0]) } }
    : { batch: true, body: { common: fields, sessions: f.dates.map((d) => ({ startsAt: fromLocalInput(d) })) } };
};

/* Only what really changed, so an untouched field is never sent. */
export const changesBetween = (before, after) => {
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const was = fieldsOf(before);
  const now = fieldsOf(after);
  const changes = Object.fromEntries(Object.entries(now).filter(([k, v]) => !same(v, was[k])));
  if (before.dates[0] !== after.dates[0]) changes.startsAt = fromLocalInput(after.dates[0]);
  if (!same(meetingOf(before), meetingOf(after))) changes.meeting = meetingOf(after);
  return changes;
};

/*
  Server problems -> { fieldName: message }. Batch paths look like "sessions.2.startsAt":
  a date problem goes under that slot; anything else under the shared field.
*/
export const errorsFrom = (issues = []) => {
  const fields = {};
  const dates = {};
  for (const issue of issues) {
    let path = String(issue.path || "");
    let index = null;
    const batch = /^sessions\.(\d+)(?:\.(.*))?$/.exec(path);
    if (batch) {
      index = Number(batch[1]);
      path = batch[2] || "startsAt";
    }
    if (path === "startsAt") dates[index ?? 0] ||= issue.message;
    else {
      const name = path.startsWith("meeting") ? path.split(".")[1] || "url" : path.split(".")[0];
      fields[name] ||= issue.message;
    }
  }
  return { fields, dates };
};

const pad = (n) => String(n).padStart(2, "0");

/* Every chosen weekday between two dates, at every chosen time. Only future slots. Local time. */
export const generateSlots = ({ from, to, weekdays, times }) => {
  if (!from || !to || !weekdays.length) return [];
  const [y, m, d] = from.split("-").map(Number);
  const end = new Date(`${to}T23:59`);
  const day = new Date(y, m - 1, d);
  const clean = [...new Set(times.filter(Boolean))].sort();
  const slots = [];
  for (let i = 0; i < 400 && day <= end; i += 1, day.setDate(day.getDate() + 1)) {
    if (!weekdays.includes(day.getDay())) continue;
    for (const time of clean) {
      const value = `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}T${time}`;
      if (new Date(value) > new Date()) slots.push(value);
    }
  }
  return slots;
};
