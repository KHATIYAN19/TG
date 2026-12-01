/* Shared by the finance screens: money text, periods and the spreadsheet download. */
import { rupees } from "../../lib/money.js";

/* A real minus sign in front, so a loss can't be mistaken for a profit. */
export const money = (paise) => (paise < 0 ? `−${rupees(-paise)}` : rupees(paise));
export const profitTone = (paise) => (paise < 0 ? "text-danger" : paise > 0 ? "text-success" : "");

/* The same parts the server adds up (backend/config/kidsFinance.js). */
export const SPEND_PARTS = [
  ["goodsPaise", "Printing or product cost"],
  ["packagingPaise", "Packaging"],
  ["courierPaise", "Courier"],
  ["gatewayFeePaise", "Payment gateway fee"],
  ["otherPaise", "Anything else"],
];

/* "2026-12-01" in India, whatever the computer's time zone is. */
export const todayDay = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
export const dayText = (day) => (day ? new Date(`${day}T00:00:00Z`).toLocaleDateString("en-IN", { dateStyle: "medium", timeZone: "UTC" }) : "—");
export const monthText = (month) => new Date(`${month}-01T00:00:00Z`).toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });

const pad = (n) => String(n).padStart(2, "0");
/* month is 1-12 and may run over either end; day 0 = the last day of the month before. */
const dayOf = (year, month, day) => {
  const d = new Date(Date.UTC(year, month - 1, day));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
};

export const PERIODS = [["month", "This month"], ["last-month", "Last month"], ["year", "This financial year"], ["last-year", "Last financial year"], ["all", "All time"], ["custom", "Chosen dates"]];

/* The Indian financial year runs from 1 April to 31 March. */
export const periodRange = (period, from = "", to = "") => {
  const [y, m] = todayDay().split("-").map(Number);
  const fy = m >= 4 ? y : y - 1;
  if (period === "month") return { from: dayOf(y, m, 1), to: dayOf(y, m + 1, 0) };
  if (period === "last-month") return { from: dayOf(y, m - 1, 1), to: dayOf(y, m, 0) };
  if (period === "year") return { from: dayOf(fy, 4, 1), to: dayOf(fy + 1, 3, 31) };
  if (period === "last-year") return { from: dayOf(fy - 1, 4, 1), to: dayOf(fy, 3, 31) };
  if (period === "custom") return { from, to };
  return { from: "", to: "" };
};

export const periodText = ({ from, to }) =>
  from && to ? `${dayText(from)} to ${dayText(to)}` : from ? `From ${dayText(from)}` : to ? `Up to ${dayText(to)}` : "All time";

/* Rows of cells to a .csv file. Text that a spreadsheet would run as a formula is made plain. */
const cell = (value) => {
  let text = String(value ?? "");
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};
export const downloadCsv = (name, rows) => {
  const url = URL.createObjectURL(new Blob(["﻿" + rows.map((r) => r.map(cell).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" }));
  const link = Object.assign(document.createElement("a"), { href: url, download: name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
