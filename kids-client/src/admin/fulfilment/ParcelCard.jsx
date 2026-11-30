/* One parcel as staff see it: what to do now, where it came from, and what the buyer is told. */
import { useState } from "react";
import {
  ArrowSquareOut, ArrowsClockwise, ChatCircleText, Copy, Eye, EyeSlash, FileText, Link as LinkIcon, LockKey, PencilSimple, Trash, Truck, XCircle,
} from "@phosphor-icons/react";
import toast from "react-hot-toast";

import { rupees } from "../../lib/money.js";
import { adminApi } from "../lib/api.js";
import Alert from "../ui/Alert.jsx";
import Button from "../ui/Button.jsx";
import { Badge, date, dateTime, Facts, Menu, MenuDivider, MenuItem } from "../ui/index.jsx";
import { addressText, FINISHED, NEXT, SOURCE, sourceName, STATUS, TODO_TITLE } from "./meta.js";

const external = (url, text) => (/^https:\/\//.test(url || "") ? <a className="link" href={url} target="_blank" rel="noopener noreferrer">{text}</a> : null);

export const copy = (text, what) => navigator.clipboard?.writeText(text).then(() => toast.success(`${what} copied.`), () => toast.error("Couldn't copy."));

/* The courier booking, one step after another. The first step not yet done is the one to press. */
function CourierSteps({ order, parcel, busy, run, open }) {
  const sr = parcel.sr || {};
  const closed = parcel.void || FINISHED.includes(parcel.status);
  const call = (action, body) => () => run(action, () => adminApi.parcelAction(order.orderId, parcel.id, action, body));
  const document = (type) => () => run(type, async () => {
    const r = await adminApi.parcelAction(order.orderId, parcel.id, "courier/document", { type });
    if (r.url) window.open(r.url, "_blank", "noopener,noreferrer");
    return r;
  });
  const steps = [
    ["Send to Shiprocket", Boolean(sr.orderId), sr.orderId && `Order ${sr.orderId} · shipment ${sr.shipmentId}`,
      <Button key="b" type="button" size="sm" busy={busy === "courier/book"} disabled={Boolean(busy)} onClick={call("courier/book")}>{parcel.todo?.type === "check_booking" ? "Book again" : "Send to Shiprocket"}</Button>],
    ["Choose courier", Boolean(sr.awb), sr.awb && `${sr.courierName || "Courier"} · ${sr.awb}`,
      <Button key="c" type="button" size="sm" onClick={() => open("courier")}>Choose courier</Button>],
    ["Request pickup", Boolean(sr.pickupRequestedAt), sr.pickupRequestedAt && (sr.pickupScheduledFor ? `Pickup ${sr.pickupScheduledFor}` : `Asked on ${dateTime(sr.pickupRequestedAt)}`),
      <Button key="p" type="button" size="sm" busy={busy === "courier/pickup"} disabled={Boolean(busy)} onClick={call("courier/pickup")}>Request pickup</Button>],
  ];
  const next = steps.findIndex(([, done]) => !done);

  return (
    <div className="space-y-3 rounded-xl border border-line p-4">
      <ol className="space-y-2">
        {steps.map(([title, done, detail, button], i) => (
          <li key={title} className="flex flex-wrap items-center justify-between gap-3">
            <span className="flex min-w-0 items-center gap-3">
              <span aria-hidden="true" data-tone={done ? "green" : i === next ? "accent" : "gray"} className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-xs font-bold">{done ? "✓" : i + 1}</span>
              <span className="min-w-0"><span className="block font-semibold">{title}<span className="sr-only">{done ? " (done)" : ""}</span></span>{detail && <span className="block break-all text-[13px] text-muted">{detail}</span>}</span>
            </span>
            {i === next && !closed && button}
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap gap-2 border-t border-line pt-3">
        {sr.awb && ["label", "manifest"].map((type) => <Button key={type} type="button" size="sm" variant="outline" busy={busy === type} disabled={Boolean(busy)} onClick={document(type)}><FileText size={14} aria-hidden="true" /> {type === "label" ? "Label" : "Manifest"}</Button>)}
        {sr.orderId && <Button type="button" size="sm" variant="outline" busy={busy === "invoice"} disabled={Boolean(busy)} onClick={document("invoice")}><FileText size={14} aria-hidden="true" /> Invoice</Button>}
        {sr.awb && <Button type="button" size="sm" variant="outline" busy={busy === "courier/sync"} disabled={Boolean(busy)} onClick={call("courier/sync")}><ArrowsClockwise size={14} aria-hidden="true" /> Refresh tracking</Button>}
        {!closed && <Button type="button" size="sm" variant="ghost" onClick={() => open("link")}><LinkIcon size={14} aria-hidden="true" /> Link existing booking</Button>}
      </div>
      <p className="text-[13px] text-muted">
        {sr.rawStatus ? `Courier says “${sr.rawStatus}”. ` : ""}{sr.checkedAt ? `Last heard ${dateTime(sr.checkedAt)}.` : "No courier update yet."}
        {!parcel.autoUpdate && " Courier updates are switched off for this parcel."}
      </p>
      {sr.error && <Alert>Last problem: {sr.error}</Alert>}
    </div>
  );
}

export default function ParcelCard({ order, parcel, onSaved, open }) {
  const [busy, setBusy] = useState("");
  const [journey, setJourney] = useState(false);

  /* One-tap actions. Reload even after a failure: the server may have recorded the problem on the parcel. */
  const run = async (key, work) => {
    setBusy(key);
    try { onSaved((await work()).order); }
    catch { await adminApi.order(order.orderId).then((r) => onSaved(r.order), () => {}); }
    finally { setBusy(""); }
  };

  const finished = FINISHED.includes(parcel.status);
  const manual = parcel.source !== "shiprocket" || Boolean(parcel.sr?.awb);
  const next = !parcel.void && manual && parcel.source !== "shiprocket" ? NEXT[parcel.status] : null;
  const todo = parcel.todo;
  const done = () => run("resolve", () => adminApi.parcelAction(order.orderId, parcel.id, "resolve", {}));
  const retryCancel = () => run("retry", () => adminApi.parcelAction(order.orderId, parcel.id, "cancel", { reason: "Items cancelled from the order" }));
  const updates = journey ? parcel.events : parcel.events.slice(0, 2);
  const supplier = parcel.supplier;

  return (
    <li className={`space-y-4 rounded-xl border p-4 ${todo ? "border-[#F79009]" : "border-line"}`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-[15px] font-semibold">Parcel {parcel.id}</h3>
          <Badge plain tone={SOURCE[parcel.source][1]}>{sourceName(parcel)}</Badge>
          <Badge tone={STATUS[parcel.status][1]}>{STATUS[parcel.status][0]}</Badge>
          {parcel.void && parcel.status !== "cancelled" && <Badge tone="red">Items cancelled</Badge>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {next && <Button type="button" size="sm" onClick={() => open("status", next[0])}><Truck size={14} weight="bold" aria-hidden="true" /> {next[1]}</Button>}
          {parcel.status !== "cancelled" && <Button type="button" size="sm" variant="outline" onClick={() => open("status")}>Update status</Button>}
          {!finished && !parcel.void && <Button type="button" size="sm" variant="outline" onClick={() => open("code")}><LockKey size={14} aria-hidden="true" /> {parcel.otp ? "Code" : "Add code"}</Button>}
          <Menu label={`More actions for parcel ${parcel.id}`}>
            <MenuItem Icon={PencilSimple} onClick={() => open("edit")}>Edit parcel</MenuItem>
            {parcel.status !== "cancelled" && <MenuItem Icon={ChatCircleText} onClick={() => open("note")}>Add timeline update</MenuItem>}
            <MenuDivider />
            {!["delivered", "cancelled"].includes(parcel.status) && <MenuItem Icon={XCircle} danger onClick={() => open("cancel")}>Cancel parcel</MenuItem>}
            {(parcel.status === "cancelled" || (parcel.status === "pending" && !parcel.booked)) && <MenuItem Icon={Trash} danger onClick={() => run("remove", () => adminApi.removeParcel(order.orderId, parcel.id))}>Remove parcel</MenuItem>}
          </Menu>
        </div>
      </div>

      {todo && (
        <Alert tone="warning">
          <p className="font-bold">{TODO_TITLE[todo.type] || "Needs your attention"}</p>
          <p>{todo.message}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {todo.type === "cancel_courier" && <Button type="button" size="sm" busy={busy === "retry"} disabled={Boolean(busy)} onClick={retryCancel}>Retry cancelling</Button>}
            {todo.type === "cancel_courier" && <Button type="button" size="sm" variant="outline" onClick={() => open("cancel")}>Cancelled in their dashboard</Button>}
            {todo.type === "check_booking" && <Button type="button" size="sm" variant="outline" onClick={() => open("link")}>Link existing booking</Button>}
            {!["cancel_courier", "check_booking", "courier_cancelled"].includes(todo.type) && <Button type="button" size="sm" variant="outline" busy={busy === "resolve"} disabled={Boolean(busy)} onClick={done}>I've done this</Button>}
            {todo.type === "courier_cancelled" && <Button type="button" size="sm" variant="outline" onClick={() => open("cancel")}>Cancel parcel</Button>}
          </div>
        </Alert>
      )}

      <ul className="text-[13px]">
        {parcel.lines.map((l) => <li key={l.lineId} className="break-words font-medium">{l.title} × {l.quantity}</li>)}
      </ul>

      {parcel.source === "shiprocket" && <CourierSteps order={order} parcel={parcel} busy={busy} run={run} open={open} />}

      <div className="grid gap-4 sm:grid-cols-2">
        {supplier && (
          <div className="rounded-xl border border-line p-4">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h4 className="text-xs font-semibold uppercase tracking-wide text-muted">Supplier (private)</h4>
              <Button type="button" size="sm" variant="ghost" onClick={() => copy(addressText(order.delivery.address), "Address")}><Copy size={14} aria-hidden="true" /> Copy address</Button>
            </div>
            <Facts rows={[
              ["Order number", supplier.orderRef && <button type="button" className="link break-all" onClick={() => copy(supplier.orderRef, "Order number")}>{supplier.orderRef}</button>],
              ["Shop", supplier.name],
              ["Account", supplier.account],
              ["You paid", supplier.costPaise ? rupees(supplier.costPaise) : null],
              ["Ordered", supplier.orderedAt && dateTime(supplier.orderedAt)],
              ["Product", external(supplier.productUrl, <>Open <ArrowSquareOut size={12} className="inline" aria-hidden="true" /></>)],
            ]} />
          </div>
        )}
        <div className="rounded-xl border border-line p-4">
          <h4 className="mb-3 text-xs font-semibold uppercase tracking-wide text-muted">Buyer sees</h4>
          <Facts rows={[
            ["Delivery partner", parcel.partner || "Delivery partner"],
            ["Tracking", parcel.trackingNumber && <span>{external(parcel.trackingUrl, parcel.trackingNumber) || parcel.trackingNumber}<span className="block text-[13px] font-normal text-muted">{parcel.showTracking ? "Shown to buyer" : "Hidden from buyer"}</span></span>],
            ["Expected", parcel.expectedBy && date(parcel.expectedBy)],
            ["Delivery code", parcel.otp && <span><span className="num tracking-widest">{parcel.otp.code}</span><span className="block text-[13px] font-normal text-muted">{parcel.otp.visible ? "Shown to buyer" : "Hidden from buyer"}</span></span>],
            ["Note", parcel.buyerNote],
          ]} />
        </div>
      </div>

      {parcel.adminNote && <p className="whitespace-pre-line break-words rounded-xl bg-surface-2 p-3 text-[13px]"><strong>Private note:</strong> {parcel.adminNote}</p>}
      {parcel.status === "cancelled" && parcel.cancelReason && <p className="text-[13px] text-muted">Cancelled: {parcel.cancelReason}</p>}

      {parcel.events.length > 0 && (
        <div className="border-t border-line pt-3">
          <ol className="space-y-2">
            {updates.map((e) => (
              <li key={e.id} className="flex items-start gap-3 text-[13px]">
                <span className="min-w-0 flex-1">
                  <span className="block break-words font-semibold">{e.text || STATUS[e.status]?.[0]}</span>
                  <span className="text-muted">{dateTime(e.at)}{e.location ? ` · ${e.location}` : ""} · {e.source === "courier" ? "Courier" : e.source === "system" ? "System" : "Admin"}{e.visible ? "" : " · Hidden from buyer"}</span>
                </span>
                <button type="button" aria-label={e.visible ? "Hide from buyer" : "Show to buyer"} title={e.visible ? "Hide from buyer" : "Show to buyer"} className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-muted hover:bg-surface-2"
                  onClick={() => run(e.id, () => adminApi.parcelAction(order.orderId, parcel.id, `updates/${e.id}`, { visible: !e.visible }, "PATCH"))}>
                  {e.visible ? <Eye size={15} aria-hidden="true" /> : <EyeSlash size={15} aria-hidden="true" />}
                </button>
                <button type="button" aria-label="Delete update" title="Delete update" className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-muted hover:bg-danger-soft hover:text-danger"
                  onClick={() => run(e.id, () => adminApi.parcelAction(order.orderId, parcel.id, `updates/${e.id}`, undefined, "DELETE"))}>
                  <Trash size={15} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ol>
          {parcel.events.length > 2 && <button type="button" aria-expanded={journey} className="link mt-2 text-[13px]" onClick={() => setJourney((j) => !j)}>{journey ? "Show less" : `Full journey (${parcel.events.length})`}</button>}
        </div>
      )}
    </li>
  );
}
