/* Settings for parcels, and whether Shiprocket is connected. */
import { useEffect, useState } from "react";
import { Package } from "@phosphor-icons/react";

import { Grid, Switch, TagInput, TextField } from "../components/fields.jsx";
import { adminApi } from "../lib/api.js";
import { Badge } from "../ui/index.jsx";
import { Group, Row } from "./layout.jsx";

const BOX = [["weightKg", "Weight (kg)"], ["lengthCm", "Length (cm)"], ["breadthCm", "Breadth (cm)"], ["heightCm", "Height (cm)"]];

export const parcelForm = (s) => ({ fulfilment: { ...s.fulfilment, package: Object.fromEntries(BOX.map(([k]) => [k, String(s.fulfilment.package[k])])) } });

export const parcelPayload = (f) => ({
  fulfilment: {
    ...f.fulfilment, defaultPartner: f.fulfilment.defaultPartner.trim(), pickupLocation: f.fulfilment.pickupLocation.trim(),
    package: Object.fromEntries(BOX.map(([k]) => [k, Number(f.fulfilment.package[k])])),
  },
});

export const parcelProblems = (f) => {
  const out = {};
  if (f.fulfilment.defaultPartner.trim().length < 2) out["fulfilment.defaultPartner"] = "Enter a name";
  for (const [k] of BOX) if (!(Number(f.fulfilment.package[k]) > 0)) out[`fulfilment.package.${k}`] = "Enter a number";
  return out;
};

export default function ParcelSettings({ form, set, errors }) {
  const f = form.fulfilment;
  const change = (changes) => set({ fulfilment: { ...f, ...changes } });
  const [options, setOptions] = useState(null);
  useEffect(() => { adminApi.fulfilmentOptions(false).then((r) => setOptions(r.options), () => {}); }, []);
  const api = options?.shiprocket;

  return (
    <Group icon={Package} id="parcels" title="Parcels" text="Sending orders through suppliers, Shiprocket or your own courier.">
      <Row title="Emails" text="Updates you type have their own “Email the buyer” switch.">
        <Switch label="Email the buyer when a courier update moves a parcel" hint="Shipped, out for delivery and delivered." checked={f.emailBuyer} onChange={(v) => change({ emailBuyer: v })} />
      </Row>
      <Row title="What buyers see" text="Names like Meesho, Valmo and Shiprocket are always hidden.">
        <TextField label="Delivery partner name when you don't set one" maxLength={60} value={f.defaultPartner} onChange={(v) => change({ defaultPartner: v })} error={errors["fulfilment.defaultPartner"]} />
        <TagInput label="Other words buyers must never see" values={f.hiddenWords} max={40} hint="At least 3 letters. Add supplier or shop names here."
          onChange={(next) => change({ hiddenWords: (typeof next === "function" ? next(f.hiddenWords) : next).filter((w) => w.length >= 3) })} error={errors["fulfilment.hiddenWords"]} />
      </Row>
      <Row title="Usual box" text="Filled in on each new Shiprocket parcel.">
        <Grid>
          {BOX.map(([k, label]) => <TextField key={k} label={label} inputMode="decimal" value={f.package[k]} onChange={(v) => change({ package: { ...f.package, [k]: v.replace(/[^\d.]/g, "") } })} error={errors[`fulfilment.package.${k}`]} />)}
        </Grid>
        <TextField label="Usual pickup place name" optional maxLength={80} hint="Exactly as named in Shiprocket." value={f.pickupLocation} onChange={(v) => change({ pickupLocation: v })} />
      </Row>
      <Row title="Shiprocket connection" text="Keys are set in the server's environment and never shown here.">
        {api ? (
          <>
            <p className="flex flex-wrap gap-2">
              <Badge tone={api.configured ? "green" : "amber"}>{api.configured ? "Login set up" : "No login: booking is off"}</Badge>
              <Badge tone={api.webhook ? "green" : "amber"}>{api.webhook ? "Webhook token set" : "No webhook token: no live updates"}</Badge>
            </p>
            <p className="text-[13px] text-muted">In Shiprocket → Settings → API → Webhooks, use your server address followed by <code className="break-all font-semibold">{api.webhookPath}</code>, and put the same token in the security token box.</p>
          </>
        ) : <p className="text-muted">Checking…</p>}
      </Row>
    </Group>
  );
}
