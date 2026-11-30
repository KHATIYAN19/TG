import { useCallback, useEffect, useState } from "react";

import Button from "../ui/Button.jsx";
import Modal from "../ui/Modal.jsx";
import { Badge, Empty, IconTile, PageHeader, TableSkeleton } from "../ui/index.jsx";
import { PencilSimple, Plus, Tag, Trash } from "@phosphor-icons/react";
import { PRODUCT } from "../../config/product.js";
import { useSubmit } from "../../hooks/useSubmit.js";
import { rupees, toPaise, toRupeeText } from "../../lib/money.js";
import { ConfirmDialog, ErrorNote } from "../components/dialogs.jsx";
import { Grid, MoneyField, NumberField, Select, Switch, TextField } from "../components/fields.jsx";
import { adminApi } from "../lib/api.js";

const EMPTY = { code: "", type: "percent", value: "", minOrder: "", maxDiscount: "", usageLimit: "", perBuyerLimit: "1", endsAt: "", description: "", showInCart: false, onPartialCancel: "store" };

/* The saved last day as the date box shows it (India time). */
const dayOf = (date) => (date ? new Date(date).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }) : "");
const formFromCoupon = (c) => ({
  code: c.code, type: c.type, value: c.type === "percent" ? String(c.value) : toRupeeText(c.value),
  minOrder: toRupeeText(c.minOrderPaise), maxDiscount: toRupeeText(c.maxDiscountPaise),
  usageLimit: c.usageLimit ? String(c.usageLimit) : "", perBuyerLimit: String(c.perBuyerLimit),
  endsAt: dayOf(c.endsAt), description: c.description || "", showInCart: c.showInCart, onPartialCancel: c.onPartialCancel,
});

export default function CouponsPage() {
  const [coupons, setCoupons] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [editing, setEditing] = useState(null); // null = closed, "new", or the coupon being edited
  const [removing, setRemoving] = useState(null);
  const { busy, errors, failure, run, reset } = useSubmit();
  const open = (target) => { reset(); setForm(target === "new" ? EMPTY : formFromCoupon(target)); setEditing(target); };
  const isNew = editing === "new";
  const set = (field) => (value) => setForm((f) => ({ ...f, [field]: value }));

  const load = useCallback(() => { adminApi.coupons().then((r) => setCoupons(r.coupons), setLoadError); }, []);
  useEffect(() => { document.title = `Coupons | ${PRODUCT.name} admin`; load(); }, [load]);

  const submit = (event) => {
    event.preventDefault();
    const value = form.type === "percent" ? Number(form.value) : toPaise(form.value);
    // A mistyped limit must not silently become "no limit".
    const bad = {};
    if (form.code.trim().length < 3) bad.code = "At least 3 letters or numbers";
    if (!Number.isInteger(value) || value <= 0) bad.value = "Enter the discount";
    else if (form.type === "percent" && value > 100) bad.value = "A percentage can't be more than 100";
    for (const field of ["minOrder", "maxDiscount"]) if (toPaise(form[field]) === null) bad[field] = "Enter an amount like 299 or 299.50";
    for (const field of ["usageLimit", "perBuyerLimit"]) if (!/^\d*$/.test(form[field].trim())) bad[field] = "Enter a whole number";
    run(async () => {
      const body = {
        type: form.type, value, description: form.description.trim(), showInCart: form.showInCart, onPartialCancel: form.onPartialCancel,
        minOrderPaise: toPaise(form.minOrder) || 0, maxDiscountPaise: form.type === "percent" ? toPaise(form.maxDiscount) || 0 : 0,
        usageLimit: Number(form.usageLimit) || 0, perBuyerLimit: Number(form.perBuyerLimit) || 0,
      };
      // The chosen day is included: it ends at midnight India time. An untouched date keeps its exact saved time.
      if (isNew || form.endsAt !== dayOf(editing.endsAt)) body.endsAt = form.endsAt ? `${form.endsAt}T23:59:59+05:30` : null;
      if (isNew) await adminApi.createCoupon({ ...body, code: form.code.trim() });
      else await adminApi.updateCoupon(editing.id, body);
      setEditing(null);
      load();
    }, bad);
  };

  const change = async (c, changes) => {
    try { await adminApi.updateCoupon(c.id, changes); load(); } catch (error) { setLoadError(error); }
  };
  const toggle = (c) => change(c, { active: !c.active });

  return (
    <div className="space-y-5">
      <PageHeader title="Coupons" text="Discount codes for the store. A coupon never reduces the delivery charge."
        actions={<Button type="button" onClick={() => open("new")}><Plus size={16} weight="bold" aria-hidden="true" /> New coupon</Button>} />
      {loadError && <ErrorNote error={loadError} />}
      <section className="card overflow-hidden">
        {!coupons && !loadError && <TableSkeleton rows={4} />}
        {coupons?.length === 0 && <Empty icon={Tag} title="No coupons yet" text="Create a code to give buyers a discount." />}
        {coupons?.length > 0 && (
          <div className="overflow-x-auto">
            <table className="table">
              <thead><tr><th>Code</th><th>Discount</th><th>Used</th><th>Partial cancel</th><th>In the cart</th><th>Status</th><th className="!text-right">Action</th></tr></thead>
              <tbody>
                {coupons.map((c) => (
                  <tr key={c.id}>
                    <td data-label="Code"><span className="flex items-center gap-3"><IconTile Icon={Tag} tone={c.active ? "accent" : "gray"} /><strong className="break-all rounded-md border border-dashed border-field-line bg-surface-2 px-2.5 py-1 font-mono text-[13px] tracking-wide">{c.code}</strong></span></td>
                    <td data-label="Discount"><span>
                      <strong className="text-[15px]">{c.type === "percent" ? `${c.value}% off` : `${rupees(c.value)} off`}</strong>
                      <span className="block text-xs text-muted">{[c.maxDiscountPaise && `up to ${rupees(c.maxDiscountPaise)}`, c.minOrderPaise && `orders from ${rupees(c.minOrderPaise)}`, c.endsAt && `ends ${new Date(c.endsAt).toLocaleDateString("en-IN", { dateStyle: "medium" })}`].filter(Boolean).join(" · ")}</span>
                    </span></td>
                    <td data-label="Used"><span className="block w-36 text-left">
                      <span className="num">{c.usedCount}{c.usageLimit ? ` of ${c.usageLimit}` : " · no limit"}</span>
                      {c.usageLimit > 0 && <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-surface-2"><span className="block h-full rounded-full bg-primary" style={{ width: `${Math.min(100, (c.usedCount / c.usageLimit) * 100)}%` }} /></span>}
                    </span></td>
                    <td data-label="Partial cancel"><select className="field !w-auto" aria-label={`Partial cancel rule for ${c.code}`} value={c.onPartialCancel} onChange={(e) => change(c, { onPartialCancel: e.target.value })}><option value="store">Store rule</option><option value="recheck">Take back</option><option value="keep">Keep discount</option></select></td>
                    <td data-label="In the cart"><Button type="button" size="sm" variant="outline" aria-pressed={Boolean(c.showInCart)} onClick={() => change(c, { showInCart: !c.showInCart })}>{c.showInCart ? "Shown · hide" : "Hidden · show"}</Button></td>
                    <td data-label="Status"><Badge tone={c.active ? "green" : "gray"}>{c.active ? "On" : "Off"}</Badge></td>
                    <td data-label="Action">
                      <span className="flex flex-wrap items-center justify-end gap-2">
                        <Button type="button" size="sm" variant="outline" aria-label={`Edit ${c.code}`} onClick={() => open(c)}><PencilSimple size={14} aria-hidden="true" /> Edit</Button>
                        <Button type="button" size="sm" variant="outline" onClick={() => toggle(c)}>{c.active ? "Switch off" : "Switch on"}</Button>
                        <Button type="button" size="sm" variant="dangerOutline" aria-label={`Delete ${c.code}`} onClick={() => setRemoving(c)}><Trash size={14} aria-hidden="true" /> Delete</Button>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {removing && (
        <ConfirmDialog
          title={`Delete ${removing.code} permanently?`} confirmLabel="Delete permanently"
          text={`Buyers can no longer use this code. ${removing.usedCount ? `It has been used ${removing.usedCount} time${removing.usedCount === 1 ? "" : "s"}; those orders keep their discount. ` : ""}This cannot be undone. To pause it instead, use “Switch off”.`}
          onConfirm={async () => { await adminApi.deleteCoupon(removing.id); load(); }} onClose={() => setRemoving(null)}
        />
      )}

      {editing && (
        <Modal drawer title={isNew ? "New coupon" : `Edit ${editing.code}`} onClose={() => setEditing(null)}>
          <form onSubmit={submit} noValidate>
            <div className="space-y-4">
              <Grid>
                <TextField label="Code" autoCapitalize="characters" maxLength={30} disabled={!isNew} hint={isNew ? undefined : "A code can't be renamed: orders refer to it."} value={form.code} onChange={(v) => set("code")(v.toUpperCase().replace(/\s/g, ""))} error={errors.code} />
                <Select label="Kind" value={form.type} onChange={set("type")} options={[["percent", "Percent off"], ["fixed", "Amount off"]]} />
                {form.type === "percent"
                  ? <NumberField label="Percent off (1-100)" value={form.value} onChange={set("value")} error={errors.value} />
                  : <MoneyField label="Amount off" value={form.value} onChange={set("value")} error={errors.value} />}
                {form.type === "percent" && <MoneyField label="Largest discount (empty = no cap)" value={form.maxDiscount} onChange={set("maxDiscount")} error={errors.maxDiscount || errors.maxDiscountPaise} />}
                <MoneyField label="Smallest order (empty = any)" value={form.minOrder} onChange={set("minOrder")} error={errors.minOrder || errors.minOrderPaise} />
                <NumberField label="Total uses (empty = unlimited)" value={form.usageLimit} onChange={set("usageLimit")} error={errors.usageLimit} />
                <NumberField label="Uses per email (0 = unlimited)" value={form.perBuyerLimit} onChange={set("perBuyerLimit")} error={errors.perBuyerLimit} />
                <TextField label="Last day" optional type="date" value={form.endsAt} onChange={set("endsAt")} error={errors.endsAt} />
              </Grid>
              <Select label="If part of an order is cancelled or returned and what's left is under the smallest order" value={form.onPartialCancel} onChange={set("onPartialCancel")}
                options={[["store", "Follow the store settings"], ["recheck", "Take the discount back from the refund"], ["keep", "Let the buyer keep the discount"]]} />
              <Switch label="Show in the cart" hint="Advertised to every buyer, with how much more they need to add." checked={form.showInCart} onChange={set("showInCart")} />
              <TextField label="What buyers read" optional maxLength={200} placeholder="e.g. ₹200 off on orders above ₹2,000" value={form.description} onChange={set("description")} error={errors.description} />
              {failure && <ErrorNote error={failure} />}
              {!isNew && <p className="text-[13px] text-muted">Changes apply to new orders. Earlier orders keep what the buyer got.</p>}
              <Button block busy={busy}>{isNew ? "Create coupon" : "Save changes"}</Button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
