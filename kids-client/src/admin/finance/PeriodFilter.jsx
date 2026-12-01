import { Select, TextField } from "../components/fields.jsx";
import { PERIODS, periodRange } from "./meta.js";

/* value = { period, from, to }. The date boxes show only for "Chosen dates". */
export default function PeriodFilter({ value, onChange }) {
  const pick = (period) => onChange({ period, ...periodRange(period, value.from, value.to) });
  return (
    <>
      <Select label="Period" hideLabel value={value.period} onChange={pick} options={PERIODS} className="w-full sm:w-52" />
      {value.period === "custom" && (
        <>
          <TextField label="From" type="date" max={value.to || undefined} value={value.from} onChange={(from) => onChange({ ...value, from })} className="w-[calc(50%-0.375rem)] sm:w-40" />
          <TextField label="To" type="date" min={value.from || undefined} value={value.to} onChange={(to) => onChange({ ...value, to })} className="w-[calc(50%-0.375rem)] sm:w-40" />
        </>
      )}
    </>
  );
}
