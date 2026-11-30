import { useState } from "react";

import { addressDraft, addressProblems } from "../../config/address.js";
import { INDIAN_STATES } from "../../config/states.js";
import { buyerNameError } from "../../config/buyer.js";
import { emailError, onlyErrors } from "../../config/validation.js";
import { useSubmit } from "../../hooks/useSubmit.js";
import { rupees } from "../../lib/money.js";
import { ErrorNote } from "../components/dialogs.jsx";
import { Grid, Select, Switch, TextArea, TextField } from "../components/fields.jsx";
import { adminApi } from "../lib/api.js";
import Alert from "../ui/Alert.jsx";
import Button from "../ui/Button.jsx";
import Modal from "../ui/Modal.jsx";
import { DELIVERY } from "./status.jsx";

const Footer = ({ onClose, busy, label, danger }) => (
  <div className="flex justify-end gap-2 pt-1">
    <Button type="button" variant="outline" onClick={onClose}>Close</Button>
    <Button busy={busy} variant={danger ? "danger" : "primary"}>{label}</Button>
  </div>
);

export function EditBuyer({ order, onSaved, onClose }) {
  const c = order.customer;
  const [form, setForm] = useState({ name: c.name || "", email: c.email || "", countryCode: c.countryCode || "+91", phone: c.phone || "" });
  const { busy, errors, failure, run } = useSubmit();
  const field = (name, clean = (v) => v) => ({ value: form[name], onChange: (v) => setForm((f) => ({ ...f, [name]: clean(v) })), error: errors[name] || errors[`customer.${name}`] });
  const moved = form.email.trim().toLowerCase() !== c.email;

  const submit = (event) => {
    event.preventDefault();
    // Only what changed is sent, so an old record with an unusual value isn't re-checked.
    const changed = Object.fromEntries(Object.entries(form).map(([k, v]) => [k, v.trim()]).filter(([k, v]) => v !== (c[k] || (k === "countryCode" ? "+91" : ""))));
    run(async () => {
      const r = await adminApi.updateOrder(order.orderId, { customer: changed });
      onSaved(r.order);
      onClose();
    }, onlyErrors({ name: "name" in changed ? buyerNameError(form.name) : "", email: "email" in changed ? emailError(form.email) : "" }));
  };

  return (
    <Modal drawer title="Edit buyer details" text={order.orderId} onClose={onClose}>
      <form noValidate onSubmit={submit} className="space-y-3">
        <TextField label="Name" maxLength={60} {...field("name")} />
        <TextField label="Email" type="email" autoCapitalize="none" {...field("email")} />
        <div className="grid grid-cols-[6rem_1fr] gap-3">
          <TextField label="Code" maxLength={5} {...field("countryCode")} />
          <TextField label="Mobile" inputMode="numeric" maxLength={15} {...field("phone", (v) => v.replace(/\D/g, ""))} />
        </div>
        {moved && <Alert tone="warning">The order moves to the new email. It shows in that account only if the account has verified the email. Anyone holding the old private order link can still open this order.</Alert>}
        {failure && <ErrorNote error={failure} />}
        <Footer onClose={onClose} busy={busy} label="Save buyer" />
      </form>
    </Modal>
  );
}

const ADDRESS_KEYS = ["fullName", "phone", "altPhone", "line1", "line2", "landmark", "pincode", "city", "state"];

/* Delivery step, address and tracking, in any order and as often as needed. */
export function EditDelivery({ order, onSaved, onClose }) {
  const d = order.delivery;
  const cancelled = d.status === "cancelled";
  const start = addressDraft({ delivery: d, customer: { name: order.customer.name, countryCode: order.customer.countryCode, phone: order.customer.phone } });
  const [stage, setStage] = useState(d.status);
  const [address, setAddress] = useState(start);
  const [track, setTrack] = useState({ courier: d.courier || "", trackingNumber: d.trackingNumber || "", trackingUrl: d.trackingUrl || "" });
  const [notify, setNotify] = useState(false);
  const { busy, errors, failure, run } = useSubmit();
  const addressChanged = ADDRESS_KEYS.some((k) => address[k].trim() !== start[k]);
  const part = (name, clean = (v) => v) => ({ value: address[name], onChange: (v) => setAddress((a) => ({ ...a, [name]: clean(v) })), error: errors[name] || errors[`address.${name}`] });
  const digits = (n) => (v) => v.replace(/\D/g, "").slice(0, n);
  const tracking = (name) => ({ value: track[name], onChange: (v) => setTrack((t) => ({ ...t, [name]: v })), error: errors[name] });

  const submit = (event) => {
    event.preventDefault();
    const body = {};
    if (stage !== d.status) body.stage = stage;
    if (addressChanged) body.address = Object.fromEntries(ADDRESS_KEYS.map((k) => [k, address[k].trim()]));
    for (const key of Object.keys(track)) if (track[key].trim() !== (d[key] || "")) body[key] = track[key].trim();
    if (notify) body.notifyBuyer = true;
    run(async () => {
      const r = await adminApi.updateOrder(order.orderId, body);
      onSaved(r.order);
      onClose();
    }, addressChanged ? addressProblems(address) : {});
  };

  const stages = [...(cancelled ? [["cancelled", "Cancelled (no change)"]] : []), ...(!cancelled || order.edit.canReopen ? order.edit.stages.map((s) => [s, DELIVERY[s][0]]) : [])];

  return (
    <Modal drawer title="Edit delivery" text={order.orderId} onClose={onClose}>
      <form noValidate onSubmit={submit} className="space-y-4">
        {order.edit.managedByParcels
          ? <Alert tone="info">This order is sent in parcels, so its step and tracking are changed on the parcels. Here you can change the address.</Alert>
          : <Select label="Delivery step" value={stage} onChange={setStage} options={stages}
              hint="Any step can be chosen, forwards or back. To cancel an order, use Cancel order." />}
        {cancelled && !order.edit.canReopen && <Alert tone="warning">A refund has been sent or may be on its way, so this order stays cancelled.</Alert>}
        {cancelled && stage !== "cancelled" && <Alert tone="warning">This undoes the cancellation: the refund due is removed and the copies leave stock again.</Alert>}

        <fieldset className="space-y-3">
          <legend className="mb-2 font-bold">Delivery address</legend>
          <Grid>
            <TextField label="Receiver name" maxLength={60} {...part("fullName")} />
            <TextField label="Mobile" inputMode="numeric" {...part("phone", digits(10))} />
            <TextField label="Other number" optional inputMode="numeric" {...part("altPhone", digits(10))} />
            <TextField label="PIN code" inputMode="numeric" {...part("pincode", digits(6))} />
          </Grid>
          <TextField label="House / flat and building" maxLength={120} {...part("line1")} />
          <TextField label="Street, area or village" maxLength={120} {...part("line2")} />
          <Grid>
            <TextField label="Landmark" optional maxLength={80} {...part("landmark")} />
            <TextField label="City / district" maxLength={60} {...part("city")} />
            <Select label="State" {...part("state")} options={[["", "Choose state"], ...INDIAN_STATES.map((s) => [s, s])]} />
          </Grid>
        </fieldset>

        {!order.edit.managedByParcels && <fieldset className="space-y-3">
          <legend className="mb-2 font-bold">Courier</legend>
          <Grid>
            <TextField label="Courier name" maxLength={60} {...tracking("courier")} />
            <TextField label="Tracking number" maxLength={60} {...tracking("trackingNumber")} />
          </Grid>
          <TextField label="Tracking link" optional type="url" placeholder="https://" maxLength={300} {...tracking("trackingUrl")} />
        </fieldset>}

        <Switch label="Email the buyer the updated order" checked={notify} onChange={setNotify} />
        {errors.address && <Alert>{errors.address}</Alert>}
        {failure && <ErrorNote error={failure} />}
        <Footer onClose={onClose} busy={busy} label="Save delivery" />
      </form>
    </Modal>
  );
}

/* Shipping needs the courier's details; cancelling needs a reason. */
export function StepDialog({ order, step, onSaved, onClose }) {
  const d = order.delivery;
  const cancel = step === "cancelled";
  const [form, setForm] = useState({ courier: d.courier || "", trackingNumber: d.trackingNumber || "", trackingUrl: d.trackingUrl || "", note: "" });
  const [chargeFee, setChargeFee] = useState(false);
  const { busy, errors, failure, run } = useSubmit();
  const set = (field) => (value) => setForm((f) => ({ ...f, [field]: value }));

  const submit = (event) => {
    event.preventDefault();
    const clean = Object.fromEntries(Object.entries(form).map(([k, v]) => [k, v.trim()]));
    const body = cancel ? { status: step, note: clean.note, chargeFee } : { status: step, courier: clean.courier, trackingNumber: clean.trackingNumber, trackingUrl: clean.trackingUrl };
    run(async () => {
      await adminApi.setDelivery(order.orderId, body);
      onSaved((await adminApi.order(order.orderId)).order);
      onClose();
    }, cancel
      ? onlyErrors({ note: clean.note.length >= 3 ? "" : "Say why the order is cancelled" })
      : onlyErrors({ courier: clean.courier.length >= 2 ? "" : "Enter the courier's name", trackingNumber: clean.trackingNumber.length >= 3 ? "" : "Enter the tracking number" }));
  };

  return (
    <Modal title={cancel ? "Cancel this order?" : "Shipping details"} onClose={onClose}>
      <form noValidate onSubmit={submit} className="space-y-3">
        {cancel ? (
          <>
            <p>No money moves yet: after cancelling, press “Initiate refund”.{d.status === "shipped" ? " Stock is not added back for a parcel already sent." : " The copies go back into stock."}</p>
            {order.fulfilment.parcels.some((p) => !p.void && p.status !== "cancelled") && <Alert tone="warning">Shiprocket bookings are cancelled automatically. Supplier orders are not: you'll be asked to cancel each one with the supplier.</Alert>}
            {order.feeIfChargedPaise > 0 && <Switch label={`Keep the ${rupees(order.feeIfChargedPaise)} cancellation fee`} hint="Only if the buyer asked you to cancel." checked={chargeFee} onChange={setChargeFee} />}
            <Alert tone="info">{order.isCart ? "New refund for everything still on the order: " : "Refund to the buyer: "}<strong>{rupees((order.isCart ? order.cart.subtotalPaise - order.cart.discountPaise + (d.status === "shipped" && chargeFee ? 0 : order.cart.shippingPaise) : order.amountPaise) - (chargeFee ? order.feeIfChargedPaise : 0))}</strong></Alert>
            <TextField label="Reason" maxLength={200} value={form.note} onChange={set("note")} error={errors.note} />
          </>
        ) : (
          <>
            <TextField label="Courier" maxLength={60} placeholder="e.g. India Post" value={form.courier} onChange={set("courier")} error={errors.courier} />
            <TextField label="Tracking number" maxLength={60} value={form.trackingNumber} onChange={set("trackingNumber")} error={errors.trackingNumber} />
            <TextField label="Tracking link" optional type="url" placeholder="https://" maxLength={300} value={form.trackingUrl} onChange={set("trackingUrl")} error={errors.trackingUrl} />
          </>
        )}
        {failure && <ErrorNote error={failure} />}
        <Footer onClose={onClose} busy={busy} danger={cancel} label={cancel ? "Cancel order" : "Mark shipped"} />
      </form>
    </Modal>
  );
}

export function RevokeDialog({ order, onSaved, onClose }) {
  const [reason, setReason] = useState("");
  const { busy, errors, failure, run } = useSubmit();
  return (
    <Modal title="Remove download access?" onClose={onClose}>
      <form noValidate className="space-y-3" onSubmit={(e) => {
        e.preventDefault();
        run(async () => {
          await adminApi.setAccess(order.orderId, { action: "revoke", reason });
          onSaved((await adminApi.order(order.orderId)).order);
          onClose();
        }, reason.trim().length >= 3 ? {} : { reason: "Say why access is being removed" });
      }}>
        <p>{order.customer.email} will no longer be able to download “{order.title}”. This does not refund any money.</p>
        <TextArea label="Reason" max={200} value={reason} onChange={setReason} error={errors.reason} />
        {failure && <ErrorNote error={failure} />}
        <Footer onClose={onClose} busy={busy} danger label="Remove access" />
      </form>
    </Modal>
  );
}
