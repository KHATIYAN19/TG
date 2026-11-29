/* Dates are shown in the viewer's own time zone, with its short name. */
const make = (options) => new Intl.DateTimeFormat("en-IN", options);
const dateTime = make({ day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
const dateOnly = make({ day: "numeric", month: "short", year: "numeric" });

export const formatDateTime = (value) => (value ? dateTime.format(new Date(value)) : "—");
export const formatDate = (value) => (value ? dateOnly.format(new Date(value)) : "—");
export const myTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata";

export const formatMoney = (paise) =>
  `₹${((paise || 0) / 100).toLocaleString("en-IN", { minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;

export const formatPrice = (rupees) => (rupees ? `₹${rupees.toLocaleString("en-IN")}` : "Free");

export const formatDuration = (minutes) => {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return [h && `${h} h`, m && `${m} min`].filter(Boolean).join(" ") || "—";
};

/* "pending_review" -> "Pending review" */
export const humanize = (value) => {
  const text = String(value ?? "").replace(/[_.-]+/g, " ").trim();
  return text ? text[0].toUpperCase() + text.slice(1) : "—";
};

/* For <input type="datetime-local">, which works in local time without a zone. */
export const toLocalInput = (value) => {
  if (!value) return "";
  const d = new Date(value);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};
export const fromLocalInput = (value) => {
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? "" : d.toISOString();
};
