/* Small actions on one parcel: move it, add an update, set the delivery code, cancel, pick a courier, preview. */
import { useEffect, useState } from "react";

import Parcels from "../../components/delivery/Parcels.jsx";
import { useSubmit } from "../../hooks/useSubmit.js";
import { rupees } from "../../lib/money.js";
import { ErrorNote } from "../components/dialogs.jsx";
import { Grid, Select, Switch, TextField } from "../components/fields.jsx";
import { adminApi } from "../lib/api.js";
import Alert from "../ui/Alert.jsx";
import Button from "../ui/Button.jsx";
import Modal from "../ui/Modal.jsx";
import { STATUS } from "./meta.js";

const NOTIFY_BY_DEFAULT = ["shipped", "out_for_delivery", "delivered"];

const Footer = ({ onClose, busy, label, danger, disabled }) => (
  <div className="flex justify-end gap-2 pt-1">
    <Button type="button" variant="outline" onClick={onClose}>Close</Button>
    <Button busy={busy} disabled={disabled} variant={danger ? "danger" : "primary"}>{label}</Button>
  </div>
);

/* One form that calls the server, then hands back the order. */
function ActionDialog({ title, text, onClose, onSaved, send, check, label, danger, disabled, children }) {
  const { busy, errors, failure, run } = useSubmit();
  return (
    <Modal title={title} text={text} onClose={onClose}>
      <form noValidate className="space-y-3" onSubmit={(e) => {
        e.preventDefault();
        run(async () => { const r = await send(); onSaved(r.order); onClose(); }, check?.() || {});
      }}>
        {children(errors)}
        {failure && <ErrorNote error={failure} />}
        <Footer onClose={onClose} busy={busy} label={label} danger={danger} disabled={disabled} />
      </form>
    </Modal>
  );
}

export function StatusDialog({ order, parcel, status, onSaved, onClose }) {
  const [form, setForm] = useState({ status: status || parcel.status, text: "", location: "", visible: true, notifyBuyer: NOTIFY_BY_DEFAULT.includes(status) });
  const set = (field) => (value) => setForm((f) => ({ ...f, [field]: value }));
  return (
    <ActionDialog title={`Update parcel ${parcel.id}`} text={order.orderId} label="Save update" onClose={onClose} onSaved={onSaved}
      send={() => adminApi.parcelAction(order.orderId, parcel.id, "status", { ...form, text: form.text.trim(), location: form.location.trim() })}>
      {(errors) => (
        <>
          <Select label="Where it is now" value={form.status} onChange={(v) => setForm((f) => ({ ...f, status: v, notifyBuyer: NOTIFY_BY_DEFAULT.includes(v) }))}
            options={Object.entries(STATUS).filter(([s]) => s !== "cancelled").map(([s, [name]]) => [s, name])} hint="Any step, forwards or back." />
          <TextField label="Message for the buyer" optional maxLength={200} value={form.text} onChange={set("text")} error={errors.text} />
          <TextField label="Place" optional maxLength={120} value={form.location} onChange={set("location")} error={errors.location} />
          <Switch label="Show this on the buyer's timeline" checked={form.visible} onChange={set("visible")} />
          <Switch label="Email the buyer" checked={form.notifyBuyer} onChange={set("notifyBuyer")} />
          {parcel.source === "shiprocket" && parcel.autoUpdate && <Alert tone="info">A newer courier update can change this again. To stop that, edit the parcel and switch courier updates off.</Alert>}
        </>
      )}
    </ActionDialog>
  );
}

export function NoteDialog({ order, parcel, onSaved, onClose }) {
  const [form, setForm] = useState({ text: "", location: "", visible: true });
  const set = (field) => (value) => setForm((f) => ({ ...f, [field]: value }));
  return (
    <ActionDialog title="Add a timeline update" text={`Parcel ${parcel.id}`} label="Add update" onClose={onClose} onSaved={onSaved}
      check={() => (form.text.trim().length >= 2 ? {} : { text: "Write the update" })}
      send={() => adminApi.parcelAction(order.orderId, parcel.id, "updates", { ...form, text: form.text.trim(), location: form.location.trim() })}>
      {(errors) => (
        <>
          <TextField label="Update" maxLength={200} placeholder="e.g. Reached the Pune hub" value={form.text} onChange={set("text")} error={errors.text} />
          <TextField label="Place" optional maxLength={120} value={form.location} onChange={set("location")} error={errors.location} />
          <Switch label="Show to the buyer" checked={form.visible} onChange={set("visible")} />
        </>
      )}
    </ActionDialog>
  );
}

export function CodeDialog({ order, parcel, onSaved, onClose }) {
  const [code, setCode] = useState(parcel.otp?.code || "");
  const [visible, setVisible] = useState(parcel.otp?.visible ?? true);
  const [notifyBuyer, setNotify] = useState(false);
  return (
    <ActionDialog title="Delivery code (OTP)" text={`Parcel ${parcel.id}`} label={code.trim() ? "Save code" : "Remove code"} onClose={onClose} onSaved={onSaved}
      disabled={!code.trim() && !parcel.otp}
      send={() => adminApi.parcelAction(order.orderId, parcel.id, "code", { code: code.trim(), visible, notifyBuyer: notifyBuyer && visible }, "PUT")}>
      {(errors) => (
        <>
          <TextField label="Code from the courier or supplier" autoComplete="off" maxLength={10} value={code} onChange={(v) => setCode(v.replace(/[^A-Za-z0-9]/g, ""))} error={errors.code}
            hint="Leave empty to remove it. It is removed by itself once delivered." />
          <Switch label="Show the code on the buyer's order page" checked={visible} onChange={setVisible} />
          <Switch label="Email the buyer that the code is ready" hint="The email doesn't contain the code." checked={notifyBuyer && visible} disabled={!visible} onChange={setNotify} />
        </>
      )}
    </ActionDialog>
  );
}

export function CancelParcelDialog({ order, parcel, onSaved, onClose }) {
  const [reason, setReason] = useState("");
  const [localOnly, setLocalOnly] = useState(false);
  const atCourier = parcel.source === "shiprocket" && parcel.sr?.orderId;
  return (
    <ActionDialog title={`Cancel parcel ${parcel.id}?`} text={order.orderId} label="Cancel parcel" danger onClose={onClose} onSaved={onSaved}
      check={() => (reason.trim().length >= 3 ? {} : { reason: "Say why this parcel is cancelled" })}
      send={() => adminApi.parcelAction(order.orderId, parcel.id, "cancel", { reason: reason.trim(), localOnly })}>
      {(errors) => (
        <>
          <p>This cancels <strong>only this parcel</strong>. The order stays open, no money is refunded, and these items can go in a new parcel. To refund the buyer, cancel the order or its items instead.</p>
          {atCourier && !localOnly && <Alert tone="info">The booking will be cancelled at Shiprocket first. If they refuse, nothing changes here.</Alert>}
          {atCourier && <Switch label="I already cancelled it in the Shiprocket dashboard" checked={localOnly} onChange={setLocalOnly} />}
          {parcel.source === "supplier" && parcel.booked && <Alert tone="warning">This website can't cancel a supplier order. Cancel it with the supplier yourself.</Alert>}
          <TextField label="Reason" maxLength={200} value={reason} onChange={setReason} error={errors.reason} />
        </>
      )}
    </ActionDialog>
  );
}

export function LinkDialog({ order, parcel, onSaved, onClose }) {
  const [form, setForm] = useState({ shiprocketOrderId: parcel.sr?.orderId || "", shipmentId: parcel.sr?.shipmentId || "", awb: parcel.sr?.awb || "", courierName: parcel.sr?.courierName || "" });
  const set = (field) => (value) => setForm((f) => ({ ...f, [field]: value.trim() }));
  return (
    <ActionDialog title="Link an existing booking" text={parcel.sr?.ref ? `Reference ${parcel.sr.ref}` : `Parcel ${parcel.id}`} label="Link booking" onClose={onClose} onSaved={onSaved}
      send={() => adminApi.parcelAction(order.orderId, parcel.id, "courier/link", form)}>
      {(errors) => (
        <>
          <p className="text-muted">Copy these from the Shiprocket dashboard.</p>
          <Grid>
            <TextField label="Shiprocket order ID" inputMode="numeric" value={form.shiprocketOrderId} onChange={set("shiprocketOrderId")} error={errors.shiprocketOrderId} />
            <TextField label="Shipment ID" inputMode="numeric" value={form.shipmentId} onChange={set("shipmentId")} error={errors.shipmentId} />
            <TextField label="Tracking number (AWB)" optional value={form.awb} onChange={set("awb")} error={errors.awb} />
            <TextField label="Courier" optional value={form.courierName} onChange={(v) => setForm((f) => ({ ...f, courierName: v }))} error={errors.courierName} />
          </Grid>
        </>
      )}
    </ActionDialog>
  );
}

export function CourierDialog({ order, parcel, onSaved, onClose }) {
  const [couriers, setCouriers] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [chosen, setChosen] = useState("");
  useEffect(() => { adminApi.courierRates(order.orderId, parcel.id).then((r) => setCouriers(r.couriers), setLoadError); }, [order.orderId, parcel.id]);
  return (
    <ActionDialog title="Choose a courier" text={`Parcel ${parcel.id} · cheapest first`} label="Get tracking number" disabled={!chosen} onClose={onClose} onSaved={onSaved}
      send={() => adminApi.parcelAction(order.orderId, parcel.id, "courier/assign", { courierId: chosen })}>
      {() => (
        <>
          {loadError && <ErrorNote error={loadError} />}
          {!couriers && !loadError && <p role="status">Asking Shiprocket…</p>}
          {couriers?.length === 0 && <Alert tone="warning">No courier can take this parcel. Check the PIN code and box weight.</Alert>}
          <ul className="max-h-80 space-y-2 overflow-y-auto">
            {couriers?.map((c) => (
              <li key={c.courierId}>
                <label className={`flex cursor-pointer items-center gap-3 rounded-xl border p-3 ${chosen === c.courierId ? "border-primary bg-sky-soft" : "border-line"}`}>
                  <input type="radio" name="courier" checked={chosen === c.courierId} onChange={() => setChosen(c.courierId)} />
                  <span className="min-w-0 flex-1"><span className="block font-semibold">{c.name}</span><span className="block text-[13px] text-muted">{[c.etd && `Expected ${c.etd}`, c.days && `${c.days} days`, c.rating && `Rating ${c.rating}`].filter(Boolean).join(" · ")}</span></span>
                  <strong className="num">{rupees(c.ratePaise)}</strong>
                </label>
              </li>
            ))}
          </ul>
          <p className="text-[13px] text-muted">Choosing a courier books it for real and may use your Shiprocket wallet.</p>
        </>
      )}
    </ActionDialog>
  );
}

export function PreviewDialog({ order, onClose }) {
  const [parcels, setParcels] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => { adminApi.parcelPreview(order.orderId).then((r) => setParcels(r.parcels), setError); }, [order.orderId]);
  return (
    <Modal wide title="What the buyer sees" text="Exactly the parcel details sent to the buyer" onClose={onClose}>
      {error && <ErrorNote error={error} />}
      {!parcels && !error && <p role="status">Loading…</p>}
      {parcels?.length === 0 && <p className="text-muted">The buyer sees no parcels yet.</p>}
      {parcels?.length > 0 && <Parcels delivery={{ parcels, moreToCome: order.fulfilment.canAdd }} />}
    </Modal>
  );
}
