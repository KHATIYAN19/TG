/* What happens after delivery, for a product or a printed book. 0 days = not offered. */
import { Grid, MoneyField, NumberField, Select } from "./fields.jsx";

const MODES = [["none", "No refund and no replacement"], ["refund", "Refund only"], ["replacement", "Replacement only"], ["both", "Refund and replacement"]];

/* value = { returnDays, replacementDays, returnFeeType, returnFee, replacementFee } as typed. set(field)(value). */
export default function ReturnFields({ value, set, err }) {
  const refund = Number(value.returnDays) > 0;
  const swap = Number(value.replacementDays) > 0;
  const mode = refund && swap ? "both" : refund ? "refund" : swap ? "replacement" : "none";
  const choose = (next) => {
    set("returnDays")(["refund", "both"].includes(next) ? (refund ? value.returnDays : "7") : "0");
    set("replacementDays")(["replacement", "both"].includes(next) ? (swap ? value.replacementDays : "7") : "0");
  };
  return (
    <div className="space-y-4">
      <Select label="After delivery, a buyer can ask for" value={mode} onChange={choose} options={MODES} />
      {refund && (
        <Grid three>
          <NumberField label="Refund: days after delivery" value={value.returnDays} onChange={set("returnDays")} error={err("returnDays")} />
          <Select label="Return fee" value={value.returnFeeType} onChange={(v) => { set("returnFeeType")(v); set("returnFee")(""); }} options={[["none", "No fee"], ["flat", "Fixed amount per item"], ["percent", "Percent of the item's price"]]} />
          {value.returnFeeType === "flat" && <MoneyField label="Return fee per item" value={value.returnFee} onChange={set("returnFee")} error={err("returnFeeValue")} />}
          {value.returnFeeType === "percent" && <NumberField label="Return fee (%)" value={value.returnFee} onChange={set("returnFee")} error={err("returnFeeValue")} />}
        </Grid>
      )}
      {swap && (
        <Grid>
          <NumberField label="Replacement: days after delivery" value={value.replacementDays} onChange={set("replacementDays")} error={err("replacementDays")} />
          <MoneyField label="Replacement fee per item (empty = free)" value={value.replacementFee} onChange={set("replacementFee")} error={err("replacementFeePaise")} hint="The buyer pays it online after you approve." />
        </Grid>
      )}
      <p className="text-[13px] text-muted">You approve or reject every request. Changes apply to new orders. Fees can be waived when you approve.</p>
    </div>
  );
}
