/* Add a parcel, or change one. Only what changed is sent. */
import { useEffect, useId, useState } from "react";
import { Minus, Package, Plus, RocketLaunch, Truck } from "@phosphor-icons/react";

import { useSubmit } from "../../hooks/useSubmit.js";
import { toPaise, toRupeeText } from "../../lib/money.js";
import { ErrorNote } from "../components/dialogs.jsx";
import { Grid, MoneyField, Select, Switch, TextArea, TextField } from "../components/fields.jsx";
import { adminApi } from "../lib/api.js";
import Alert from "../ui/Alert.jsx";
import Button from "../ui/Button.jsx";
import Modal from "../ui/Modal.jsx";
import { FINISHED, STATUS } from "./meta.js";

const SOURCES = [
  ["supplier", "Supplier order", "You order it from Meesho or another seller and type the updates.", Package],
  ["shiprocket", "Shiprocket", "You send it yourself. Courier updates arrive on their own.", RocketLaunch],
  ["own", "Own courier", "India Post or any other courier. You type the updates.", Truck],
];

const day = (value) => (value ? new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(value)) : "");

const toForm = (parcel, options) => ({
  source: parcel?.source || "supplier",
  quantities: Object.fromEntries((parcel?.lines || []).map((l) => [l.lineId, l.quantity])),
  status: "pending",
  supplier: {
    platform: parcel?.supplier?.platform || "meesho", name: parcel?.supplier?.name || "", account: parcel?.supplier?.account || "",
    orderRef: parcel?.supplier?.orderRef || "", productUrl: parcel?.supplier?.productUrl || "", cost: parcel?.supplier?.costPaise ? toRupeeText(parcel.supplier.costPaise) : "",
  },
  partner: parcel?.partner || "",
  trackingNumber: parcel?.trackingNumber || "",
  trackingUrl: parcel?.trackingUrl || "",
  showTracking: parcel?.showTracking ?? false,
  autoUpdate: parcel?.autoUpdate ?? true,
  expectedBy: day(parcel?.expectedBy),
  buyerNote: parcel?.buyerNote || "",
  adminNote: parcel?.adminNote || "",
  pickupLocation: parcel?.sr?.pickupLocation || options.defaults.pickupLocation,
  box: Object.fromEntries(Object.entries({ ...options.defaults.package, ...(parcel?.sr?.package || {}) }).map(([k, v]) => [k, String(v)])),
});

const TEXTS = ["partner", "trackingNumber", "trackingUrl", "expectedBy", "buyerNote", "adminNote"];

const payload = (form, parcel, lines) => {
  const before = parcel ? toForm(parcel, { defaults: { pickupLocation: "", package: parcel.sr?.package || {} } }) : null;
  const body = {};
  const changed = (value, old) => !parcel || value !== old;
  for (const key of TEXTS) if (changed(form[key].trim(), before?.[key]) && (parcel || form[key].trim())) body[key] = form[key].trim();
  if (changed(JSON.stringify(lines), JSON.stringify(parcel?.lines.map(({ lineId, quantity }) => ({ lineId, quantity }))))) body.lines = lines;
  if (parcel && form.showTracking !== before.showTracking) body.showTracking = form.showTracking;
  if (parcel && form.autoUpdate !== before.autoUpdate) body.autoUpdate = form.autoUpdate;
  if (form.source === "supplier") {
    const { cost, ...rest } = form.supplier;
    if (changed(JSON.stringify(form.supplier), JSON.stringify(before?.supplier))) {
      body.supplier = { ...Object.fromEntries(Object.entries(rest).map(([k, v]) => [k, v.trim()])), costPaise: toPaise(cost || "0") || 0 };
    }
  }
  if (form.source === "shiprocket" && !parcel?.sr?.orderId) {
    body.package = Object.fromEntries(Object.entries(form.box).map(([k, v]) => [k, Number(v)]));
    body.pickupLocation = form.pickupLocation.trim();
  }
  if (!parcel) {
    body.source = form.source;
    if (form.source !== "shiprocket") { body.showTracking = form.showTracking; body.status = form.status; }
  }
  return body;
};

export default function ParcelForm({ order, parcel, onSaved, onClose }) {
  const [options, setOptions] = useState(null);
  const [loadError, setLoadError] = useState(null);
  useEffect(() => { adminApi.fulfilmentOptions(true).then((r) => setOptions(r.options), setLoadError); }, []);
  const title = parcel ? `Edit parcel ${parcel.id}` : "Add a parcel";
  if (!options) return <Modal drawer title={title} text={order.orderId} onClose={onClose}>{loadError ? <ErrorNote error={loadError} /> : <p role="status">Loading…</p>}</Modal>;
  return <Fields order={order} parcel={parcel} options={options} title={title} onSaved={onSaved} onClose={onClose} />;
}

function Fields({ order, parcel, options, title, onSaved, onClose }) {
  const lineChoices = order.fulfilment.lines
    .map((l) => ({ ...l, most: l.free + (parcel && !parcel.void ? parcel.lines.find((x) => x.lineId === l.lineId)?.quantity || 0 : 0) }))
    .filter((l) => l.most > 0);
  const [form, setForm] = useState(() => {
    const start = toForm(parcel, options);
    // A new parcel starts with everything still to send: usually that is what is wanted.
    if (!parcel) start.quantities = Object.fromEntries(lineChoices.map((l) => [l.lineId, l.most]));
    return start;
  });
  const { busy, errors, failure, run } = useSubmit();
  const listId = useId();
  const supplierParcel = form.source === "supplier";
  const courierApi = form.source === "shiprocket";
  const lines = lineChoices.map((l) => ({ lineId: l.lineId, quantity: form.quantities[l.lineId] || 0 })).filter((l) => l.quantity > 0);
  const linesLocked = Boolean(parcel && (parcel.sr?.orderId || FINISHED.includes(parcel.status)));

  const set = (field) => (value) => setForm((f) => ({ ...f, [field]: value }));
  const field = (name) => ({ value: form[name], onChange: set(name), error: errors[name] });
  const sup = (name) => ({ value: form.supplier[name], onChange: (v) => setForm((f) => ({ ...f, supplier: { ...f.supplier, [name]: v } })), error: errors[`supplier.${name}`] });
  const box = (name) => ({ value: form.box[name], inputMode: "decimal", onChange: (v) => setForm((f) => ({ ...f, box: { ...f.box, [name]: v.replace(/[^\d.]/g, "") } })), error: errors[`package.${name}`] });
  const choose = (source) => setForm((f) => ({ ...f, source, showTracking: source !== "supplier" }));

  const submit = (event) => {
    event.preventDefault();
    const problems = {};
    if (!linesLocked && !lines.length) problems.lines = "Choose at least one item";
    if (supplierParcel && toPaise(form.supplier.cost || "0") === null) problems["supplier.costPaise"] = "Enter an amount like 149 or 149.50";
    if (courierApi && !parcel?.sr?.orderId) for (const [k, v] of Object.entries(form.box)) if (!(Number(v) > 0)) problems[`package.${k}`] = "Enter a number";
    run(async () => {
      const body = payload(form, parcel, lines);
      if (linesLocked) delete body.lines;
      const r = parcel ? await adminApi.editParcel(order.orderId, parcel.id, body) : await adminApi.addParcel(order.orderId, body);
      onSaved(r.order, r.warning);
      onClose();
    }, problems);
  };

  return (
    <Modal drawer title={title} text={order.orderId} onClose={onClose}>
      <form noValidate onSubmit={submit} className="space-y-5">
        {!parcel && (
          <fieldset>
            <legend className="mb-2 font-bold">How will this parcel be sent?</legend>
            <div className="space-y-2">
              {SOURCES.map(([id, label, hint, Icon]) => (
                <label key={id} className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 ${form.source === id ? "border-primary bg-sky-soft" : "border-line"}`}>
                  <input type="radio" name="source" className="mt-1" checked={form.source === id} onChange={() => choose(id)} />
                  <Icon size={22} weight="duotone" className="shrink-0 text-primary" aria-hidden="true" />
                  <span><span className="block font-semibold">{label}</span><span className="block text-[13px] text-muted">{hint}</span></span>
                </label>
              ))}
            </div>
          </fieldset>
        )}
        {courierApi && !options.shiprocket.configured && <Alert tone="warning">Shiprocket isn't set up on the server yet. You can save this parcel, but booking it will fail until the keys are added.</Alert>}

        <fieldset className="space-y-2">
          <legend className="mb-2 font-bold">What is in it</legend>
          {linesLocked && <p className="text-[13px] text-muted">{parcel.sr?.orderId ? "It is booked, so the items can't change. To change them, cancel this parcel and make a new one." : "This parcel is finished, so the items can't change."}</p>}
          {!linesLocked && lineChoices.map((l) => {
            const n = form.quantities[l.lineId] || 0;
            const put = (q) => setForm((f) => ({ ...f, quantities: { ...f.quantities, [l.lineId]: q } }));
            return (
              <div key={l.lineId} className="flex items-center gap-3 rounded-xl border border-line p-3">
                <span className="min-w-0 flex-1 break-words font-semibold">{l.title}<span className="block text-[13px] font-normal text-muted">{l.most} not in another parcel</span></span>
                <Button type="button" size="sm" variant="outline" aria-label={`One less ${l.title}`} disabled={n <= 0} onClick={() => put(n - 1)}><Minus size={14} aria-hidden="true" /></Button>
                <output className="num w-6 text-center font-bold">{n}</output>
                <Button type="button" size="sm" variant="outline" aria-label={`One more ${l.title}`} disabled={n >= l.most} onClick={() => put(n + 1)}><Plus size={14} aria-hidden="true" /></Button>
              </div>
            );
          })}
          {errors.lines && <Alert>{errors.lines}</Alert>}
        </fieldset>

        {supplierParcel && (
          <fieldset className="space-y-3 rounded-xl border border-line p-4">
            <legend className="px-1 font-bold">Supplier order <span className="font-normal text-muted">(only admins see this)</span></legend>
            <Grid>
              <Select label="Platform" {...sup("platform")} options={[["meesho", "Meesho"], ["other", "Other"]]} />
              <TextField label="Supplier order number" optional maxLength={80} {...sup("orderRef")} />
              <TextField label="Supplier / shop name" optional maxLength={80} {...sup("name")} />
              <TextField label="Account used" optional maxLength={80} placeholder="e.g. mobile ending 4321" {...sup("account")} />
              <MoneyField label="What you paid" {...sup("cost")} error={errors["supplier.costPaise"]} />
            </Grid>
            <TextField label="Product link" optional type="url" placeholder="https://" maxLength={500} {...sup("productUrl")} />
          </fieldset>
        )}

        {courierApi && !parcel?.sr?.orderId && (
          <fieldset className="space-y-3 rounded-xl border border-line p-4">
            <legend className="px-1 font-bold">Box and pickup</legend>
            <Grid>
              <TextField label="Weight (kg)" {...box("weightKg")} />
              <TextField label="Length (cm)" {...box("lengthCm")} />
              <TextField label="Breadth (cm)" {...box("breadthCm")} />
              <TextField label="Height (cm)" {...box("heightCm")} />
            </Grid>
            {options.shiprocket.pickups.length > 0 ? (
              <Select label="Pickup place" {...field("pickupLocation")} options={[["", "Choose a pickup place"], ...options.shiprocket.pickups.map((p) => [p.name, `${p.name} (${p.city} ${p.pincode})`])]} />
            ) : (
              <TextField label="Pickup place name" maxLength={80} hint={options.shiprocket.pickupError || "Exactly as named in Shiprocket"} {...field("pickupLocation")} />
            )}
          </fieldset>
        )}

        <fieldset className="space-y-3 rounded-xl border border-line p-4">
          <legend className="px-1 font-bold">What the buyer sees</legend>
          <TextField label="Delivery partner" maxLength={60} list={listId} hint={courierApi ? "Leave empty to use the courier you choose later." : "Any name, e.g. Delhivery. Don't name the supplier."} {...field("partner")} />
          <datalist id={listId}>{options.partners.map((p) => <option key={p} value={p} />)}</datalist>
          {!(courierApi && !parcel) && (
            <>
              <Grid>
                <TextField label="Tracking number" optional maxLength={60} {...field("trackingNumber")} />
                <TextField label="Tracking link" optional type="url" placeholder="https://" maxLength={500} {...field("trackingUrl")} />
              </Grid>
              <Switch label="Show tracking number and link to the buyer" hint={supplierParcel ? "A supplier's tracking page can show where the parcel is from. A link that names it stays hidden even when this is on." : undefined} checked={form.showTracking} onChange={set("showTracking")} />
            </>
          )}
          <TextField label="Expected delivery date" optional type="date" {...field("expectedBy")} />
          <TextField label="Note to the buyer" optional maxLength={300} {...field("buyerNote")} />
        </fieldset>

        {!parcel && !courierApi && (
          <Select label="Where it is now" value={form.status} onChange={set("status")} options={["pending", "ordered", "packed"].map((s) => [s, STATUS[s][0]])} />
        )}
        {parcel?.source === "shiprocket" && <Switch label="Let courier updates change this parcel" hint="Switch off to control it yourself. New courier scans are then saved but hidden from the buyer." checked={form.autoUpdate} onChange={set("autoUpdate")} />}
        <TextArea label="Private note" max={1000} value={form.adminNote} onChange={set("adminNote")} />

        {failure && <ErrorNote error={failure} />}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>Close</Button>
          <Button busy={busy}>{parcel ? "Save parcel" : "Add parcel"}</Button>
        </div>
      </form>
    </Modal>
  );
}
