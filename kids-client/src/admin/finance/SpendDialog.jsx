/* What one order cost the business. Used on the order page and on the order profit list. */
import { useState } from "react";

import { useSubmit } from "../../hooks/useSubmit.js";
import { rupees, toPaise, toRupeeText } from "../../lib/money.js";
import { ErrorNote } from "../components/dialogs.jsx";
import { Grid, MoneyField, TextArea } from "../components/fields.jsx";
import { adminApi } from "../lib/api.js";
import Button from "../ui/Button.jsx";
import Modal from "../ui/Modal.jsx";
import { money, profitTone, SPEND_PARTS } from "./meta.js";

/* order: { orderId, spend, salesPaise, supplierCostPaise } */
export default function SpendDialog({ order, onSaved, onClose }) {
  const [form, setForm] = useState(() => ({
    ...Object.fromEntries(SPEND_PARTS.map(([key]) => [key, toRupeeText(order.spend?.[key])])),
    note: order.spend?.note || "",
  }));
  const { busy, errors, failure, run, clearError } = useSubmit();
  const set = (key) => (value) => { setForm((f) => ({ ...f, [key]: value })); clearError(key); };

  const amounts = SPEND_PARTS.map(([key]) => [key, toPaise(form[key])]);
  const total = amounts.reduce((t, [, paise]) => t + (paise || 0), 0);
  const profit = order.salesPaise - total;

  const submit = (event) => {
    event.preventDefault();
    const bad = Object.fromEntries(amounts.filter(([, paise]) => paise === null).map(([key]) => [key, "Enter an amount like 120 or 120.50"]));
    run(async () => {
      const result = await adminApi.setSpend(order.orderId, { ...Object.fromEntries(amounts), note: form.note.trim() });
      onSaved(result.order);
      onClose();
    }, bad);
  };
  const remove = () => run(async () => {
    const result = await adminApi.clearSpend(order.orderId);
    onSaved(result.order);
    onClose();
  });

  return (
    <Modal drawer title="Order spend" text={order.orderId} onClose={onClose}>
      <form onSubmit={submit} noValidate className="space-y-4">
        <p className="text-muted">Enter what you paid for this order. Fill only the boxes you need; an empty box counts as zero. If you only know the total, put it in “Anything else”.</p>
        {order.supplierCostPaise > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface-2 p-3">
            <span>Supplier orders on its parcels: <strong className="num">{rupees(order.supplierCostPaise)}</strong></span>
            <Button type="button" size="sm" variant="outline" onClick={() => set("goodsPaise")(toRupeeText(order.supplierCostPaise))}>Use as product cost</Button>
          </div>
        )}
        <Grid>
          {SPEND_PARTS.map(([key, label]) => <MoneyField key={key} label={label} value={form[key]} onChange={set(key)} error={errors[key]} />)}
        </Grid>
        <TextArea label="Note" max={500} value={form.note} onChange={set("note")} />
        <dl className="num space-y-1.5 rounded-xl border border-line p-4">
          <div className="flex justify-between gap-4"><dt className="text-muted">Sale kept from this order</dt><dd className="font-medium">{money(order.salesPaise)}</dd></div>
          <div className="flex justify-between gap-4"><dt className="text-muted">Total spend</dt><dd className="font-medium">{money(total)}</dd></div>
          <div className="flex justify-between gap-4 border-t border-line pt-2 text-[15px]"><dt className="font-semibold">{profit < 0 ? "Loss" : "Profit"}</dt><dd className={`font-bold ${profitTone(profit)}`}>{money(profit)}</dd></div>
        </dl>
        {failure && <ErrorNote error={failure} />}
        <Button block busy={busy}>Save spend</Button>
        {order.spend && <Button type="button" variant="dangerOutline" block disabled={busy} onClick={remove}>Remove spend from this order</Button>}
      </form>
    </Modal>
  );
}
