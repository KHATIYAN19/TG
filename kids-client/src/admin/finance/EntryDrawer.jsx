/* Add or edit one line of the books. */
import { useState } from "react";

import { useSubmit } from "../../hooks/useSubmit.js";
import { toPaise, toRupeeText } from "../../lib/money.js";
import { ErrorNote } from "../components/dialogs.jsx";
import { Grid, MoneyField, Select, Switch, TextArea, TextField } from "../components/fields.jsx";
import { adminApi } from "../lib/api.js";
import Alert from "../ui/Alert.jsx";
import Button from "../ui/Button.jsx";
import Modal from "../ui/Modal.jsx";
import { todayDay } from "./meta.js";

/* Costs that often belong to one order, so they are easy to enter twice. */
const ALSO_ORDER_SPEND = ["printing", "stock_purchase", "packaging", "courier", "payment_charges"];

const HINTS = {
  asset: "Things you keep and use, like a printer. They stay on the balance sheet and don't reduce profit.",
  owner_in: "Your own money going into the business. Use “Opening balance” for what the business had when you started these books.",
  owner_out: "Money you took for yourself. It is not a business cost.",
  loan_in: "Borrowed money is not income. It shows on the balance sheet until you pay it back.",
  loan_repaid: "Only the borrowed amount. Add the interest as a business cost.",
};

const TITLES = { expense: "e.g. December print run", income: "e.g. Book stall at a school fair", asset: "e.g. Label printer" };

/* entry = the one being edited, or { type } for a new one. */
export default function EntryDrawer({ entry, types, methods, onSaved, onClose }) {
  const isNew = !entry.id;
  const first = (type) => types.find((t) => t.id === type).categories[0][0];
  const [form, setForm] = useState(() => ({
    type: entry.type, category: entry.category || first(entry.type), title: entry.title || "",
    amount: toRupeeText(entry.amountPaise), day: entry.day || todayDay(),
    paid: isNew || Boolean(entry.paidOn), paidOn: entry.paidOn || "",
    method: entry.method || "", party: entry.party || "", reference: entry.reference || "", note: entry.note || "",
  }));
  const { busy, errors, failure, run, clearError } = useSubmit();
  const set = (field) => (value) => { setForm((f) => ({ ...f, [field]: value })); clearError(field); };
  const type = types.find((t) => t.id === form.type);
  const setType = (next) => setForm((f) => ({ ...f, type: next, category: first(next) }));

  const submit = (event) => {
    event.preventDefault();
    const amountPaise = toPaise(form.amount);
    const bad = {};
    if (form.title.trim().length < 2) bad.title = "Give it a short name";
    if (!amountPaise) bad.amountPaise = "Enter an amount like 1500 or 1500.50";
    if (!form.day) bad.day = "Choose the date";
    run(async () => {
      const body = {
        type: form.type, category: form.category, title: form.title.trim(), amountPaise, day: form.day,
        // No separate payment date means it was paid on the entry's own day.
        paidOn: type.canBeUnpaid && !form.paid ? null : (type.canBeUnpaid && form.paidOn) || form.day,
        method: form.method, party: form.party.trim(), reference: form.reference.trim(), note: form.note.trim(),
      };
      await (isNew ? adminApi.createEntry(body) : adminApi.updateEntry(entry.id, body));
      onSaved();
      onClose();
    }, bad);
  };

  const income = form.type === "income";
  return (
    <Modal drawer title={isNew ? `New: ${type.label.toLowerCase()}` : "Edit entry"} onClose={onClose}>
      <form onSubmit={submit} noValidate className="space-y-4">
        <Select label="What is it" value={form.type} onChange={setType} options={types.map((t) => [t.id, t.label])} error={errors.type} />
        {HINTS[form.type] && <p className="text-[13px] text-muted">{HINTS[form.type]}</p>}
        <Grid>
          <Select label="Category" value={form.category} onChange={set("category")} options={type.categories} error={errors.category} />
          <MoneyField label="Amount" value={form.amount} onChange={set("amount")} error={errors.amountPaise} />
        </Grid>
        {form.type === "expense" && ALSO_ORDER_SPEND.includes(form.category) && (
          <Alert tone="warning">If this money is already in an order’s spend, don’t add it here. It would be counted twice.</Alert>
        )}
        {income && <p className="text-[13px] text-muted">Store orders are counted by themselves. Add only money that did not come through the website.</p>}
        <TextField label="Name" maxLength={140} placeholder={TITLES[form.type] || ""} value={form.title} onChange={set("title")} error={errors.title} />
        <TextField label="Date" type="date" max={todayDay()} value={form.day} onChange={set("day")} error={errors.day} />
        {type.canBeUnpaid && (
          <>
            <Switch label={income ? "Money received" : "Paid"}
              hint={form.paid ? undefined : income ? "It shows as money to receive." : "It shows as a bill to pay."}
              checked={form.paid} onChange={set("paid")} />
            {form.paid && <TextField label={income ? "Received on" : "Paid on"} optional type="date" max={todayDay()} value={form.paidOn} onChange={set("paidOn")} error={errors.paidOn} hint="Leave empty if it was the same day." />}
          </>
        )}
        <Grid>
          <Select label="How" value={form.method} onChange={set("method")} options={methods} />
          <TextField label={["income", "owner_in", "loan_in"].includes(form.type) ? "Received from" : "Paid to"} optional maxLength={120} value={form.party} onChange={set("party")} error={errors.party} />
        </Grid>
        <TextField label="Bill or reference number" optional maxLength={120} value={form.reference} onChange={set("reference")} error={errors.reference} />
        <TextArea label="Note" max={1000} value={form.note} onChange={set("note")} error={errors.note} />
        {failure && <ErrorNote error={failure} />}
        <Button block busy={busy}>{isNew ? "Add entry" : "Save changes"}</Button>
      </form>
    </Modal>
  );
}
