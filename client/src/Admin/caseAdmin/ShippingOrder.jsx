import { useCallback, useEffect, useState } from "react";
import toast from "react-hot-toast";
import { Copy, ExternalLink, FileText, MapPin, Package, RefreshCw, Send, Truck } from "lucide-react";

import { caseFilesAdminHttp as api, errMsg } from "../../arena/api";
import { Badge, Button, Card, Field, Modal, Spinner, Toggle, cx, inputClass } from "../../arena/ui";
import { STATES } from "../../caseFiles/delivery.jsx";
import { rupees } from "../../caseFiles/content";
import { MUTED, when, useConfirm } from "./ui.jsx";

export const STAGE_LABEL = {
  awaiting_address: "Waiting for address", confirmed: "Confirmed", processing: "Being prepared", packed: "Packed", shipped: "Shipped", in_transit: "In transit",
  out_for_delivery: "Out for delivery", delivery_failed: "Delivery missed", delivered: "Delivered", returning: "Returning", returned: "Returned", on_hold: "On hold", cancelled: "Cancelled",
};
export const STAGE_TONE = { awaiting_address: "amber", confirmed: "brand", processing: "brand", packed: "brand", shipped: "brand", in_transit: "brand", out_for_delivery: "brand", delivered: "emerald", delivery_failed: "rose", returning: "rose", returned: "rose", on_hold: "amber", cancelled: "slate" };
const SHIP_STATUSES = ["pending", "booked", "packed", "shipped", "in_transit", "out_for_delivery", "delivery_failed", "delivered", "returning", "returned", "lost"];
const MAIL_KINDS = [
  ["payment", "Payment received: add your address"], ["address_reminder", "Reminder: add your address"], ["confirmed", "Order confirmed"], ["shipped", "Shipped (with tracking)"],
  ["out_for_delivery", "Out for delivery"], ["delivered", "Delivered"], ["delivery_failed", "Delivery missed"], ["returning", "Coming back to us"], ["returned", "Came back to us"],
  ["delayed", "Delayed"], ["replacement", "Replacement on the way"], ["update", "My own message"],
];
const EMPTY_ADDR = { name: "", phone: "", line1: "", line2: "", landmark: "", city: "", state: "", pincode: "" };
const sel = (extra) => cx(inputClass(false), "!min-h-[2.4rem] !py-1.5", extra);

function Section({ title, icon: Icon, children, action }) {
  return (
    <section className="space-y-2 border-t border-stone-200 pt-4 first:border-t-0 first:pt-0">
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-stone-900">{Icon && <Icon className="h-4 w-4 text-teal-700" aria-hidden />}{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

/* ------------------------------------------------------------------ one shipment */
function Shipment({ order, s, run, busy, ready, ask }) {
  const [rates, setRates] = useState(null);
  const [status, setStatus] = useState(s.status === "pending" ? "shipped" : s.status);
  const [notify, setNotify] = useState(true);
  const base = `/delivery/orders/${order.orderId}/shipments/${s.id}`;
  const sr = s.sr || {};
  const dead = s.status === "cancelled";

  const loadRates = async () => {
    try { setRates((await api.get(`${base}/rates`)).data.data); } catch (e) { toast.error(errMsg(e)); }
  };
  const doc = async (type) => {
    try { window.open((await api.get(`${base}/document/${type}`)).data.data.url, "_blank", "noopener"); } catch (e) { toast.error(errMsg(e)); }
  };

  return (
    <Card className={cx("space-y-3 p-4", dead && "opacity-60")}>
      <div className="flex flex-wrap items-center gap-2">
        <Package className="h-4 w-4 text-teal-700" aria-hidden />
        <b className="text-sm text-stone-900">{s.id}{s.kind === "replacement" ? " · replacement" : ""}</b>
        <Badge tone={dead ? "slate" : s.status === "delivered" ? "emerald" : "brand"}>{s.status.replace(/_/g, " ")}</Badge>
        <Badge>{s.source === "shiprocket" ? "Shiprocket" : "Own courier"}</Badge>
        {s.reason && <span className={cx("text-xs", MUTED)}>{s.reason}</span>}
      </div>
      <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
        {s.courierName && <div className="flex justify-between gap-3"><dt className={MUTED}>Courier</dt><dd>{s.courierName}</dd></div>}
        {s.awb && <div className="flex justify-between gap-3"><dt className={MUTED}>Tracking no.</dt><dd className="font-mono">{s.awb}</dd></div>}
        {sr.orderId && <div className="flex justify-between gap-3"><dt className={MUTED}>Shiprocket order</dt><dd className="font-mono">{sr.orderId}</dd></div>}
        {sr.pickupAt && <div className="flex justify-between gap-3"><dt className={MUTED}>Pickup</dt><dd>{sr.pickupAt}</dd></div>}
        {s.etd && <div className="flex justify-between gap-3"><dt className={MUTED}>Expected</dt><dd>{new Date(s.etd).toLocaleDateString("en-IN")}</dd></div>}
        {sr.rawStatus && <div className="flex justify-between gap-3"><dt className={MUTED}>Courier says</dt><dd>{sr.rawStatus}</dd></div>}
        {sr.checkedAt && <div className="flex justify-between gap-3"><dt className={MUTED}>Last checked</dt><dd>{when(sr.checkedAt)}</dd></div>}
      </dl>
      {sr.error && <p role="alert" className="rounded-lg bg-rose-50 p-2.5 text-xs text-rose-700">{sr.error}</p>}

      {!dead && (
        <div className="flex flex-wrap gap-2">
          {s.source === "shiprocket" && !sr.orderId && (
            <Button size="sm" loading={busy === `book${s.id}`} disabled={!ready || Boolean(busy)} onClick={() => run(`book${s.id}`, "post", "/shipments/book", { shipmentId: s.id }, "Sent to Shiprocket")}><Truck className="h-4 w-4" aria-hidden /> Book on Shiprocket</Button>
          )}
          {s.source === "shiprocket" && sr.orderId && !s.awb && (
            <>
              <Button size="sm" loading={busy === `auto${s.id}`} disabled={Boolean(busy)} onClick={() => run(`auto${s.id}`, "post", `/shipments/${s.id}/courier`, {}, "Courier chosen")}>Let Shiprocket pick the courier</Button>
              <Button size="sm" variant="outline" disabled={Boolean(busy)} onClick={loadRates}>See courier prices</Button>
            </>
          )}
          {s.source === "shiprocket" && s.awb && s.status === "booked" && (
            <Button size="sm" loading={busy === `pick${s.id}`} disabled={Boolean(busy)} onClick={() => run(`pick${s.id}`, "post", `/shipments/${s.id}/pickup`, {}, "Pickup requested")}>Request pickup</Button>
          )}
          {s.source === "shiprocket" && sr.orderId && (
            <>
              {s.awb && <Button size="sm" variant="outline" onClick={() => doc("label")}><FileText className="h-4 w-4" aria-hidden /> Label</Button>}
              {s.awb && <Button size="sm" variant="outline" onClick={() => doc("manifest")}>Manifest</Button>}
              <Button size="sm" variant="outline" onClick={() => doc("invoice")}>Invoice</Button>
            </>
          )}
          {s.awb && s.source === "shiprocket" && (
            <Button size="sm" variant="outline" loading={busy === `sync${s.id}`} disabled={Boolean(busy)} onClick={() => run(`sync${s.id}`, "post", `/shipments/${s.id}/sync`, {}, "Checked with the courier")}><RefreshCw className="h-4 w-4" aria-hidden /> Sync now</Button>
          )}
          {s.trackingUrl && <a className="inline-flex items-center gap-1 px-2 text-sm font-semibold text-teal-800" href={s.trackingUrl} target="_blank" rel="noopener noreferrer">Tracking page <ExternalLink className="h-4 w-4" aria-hidden /></a>}
          <Button size="sm" variant="ghost" className="!text-rose-700 hover:!bg-rose-50" disabled={Boolean(busy)} onClick={async () => {
            if (await ask({ title: `Cancel shipment ${s.id}?`, danger: true, confirmLabel: "Cancel shipment", body: <p>{s.source === "shiprocket" && sr.orderId ? "It is cancelled on Shiprocket too." : "It is closed here."} The buyer is not emailed.</p> })) run(`cancel${s.id}`, "post", `/shipments/${s.id}/cancel`, {}, "Shipment cancelled");
          }}>Cancel</Button>
        </div>
      )}

      {rates && (
        <div className="rounded-xl border border-stone-200 p-2">
          <p className={cx("px-1 pb-1 text-xs", MUTED)}>Cheapest first. Choosing one gives the tracking number (and may charge your Shiprocket wallet).</p>
          {rates.length === 0 && <p className="p-2 text-sm">No courier serves this pincode.</p>}
          {rates.slice(0, 8).map((r) => (
            <div key={r.courierId} className="flex flex-wrap items-center justify-between gap-2 border-t border-stone-100 px-1 py-1.5 text-sm first:border-t-0">
              <span><b>{r.name}</b> · {rupees(r.ratePaise)}{r.days ? ` · ${r.days} days` : ""}{r.rating ? ` · ★ ${r.rating}` : ""}</span>
              <Button size="sm" variant="outline" disabled={Boolean(busy)} onClick={async () => { setRates(null); await run(`c${r.courierId}`, "post", `/shipments/${s.id}/courier`, { courierId: r.courierId }, `${r.name} chosen`); }}>Choose</Button>
            </div>
          ))}
        </div>
      )}

      {!dead && (
        <div className="flex flex-wrap items-end gap-2 border-t border-stone-100 pt-3">
          <label className="text-xs font-medium text-stone-700">Set status by hand
            <select className={sel("mt-1 block")} value={status} onChange={(e) => setStatus(e.target.value)}>{SHIP_STATUSES.map((x) => <option key={x} value={x}>{x.replace(/_/g, " ")}</option>)}</select>
          </label>
          <label className="flex items-center gap-1.5 pb-2 text-xs text-stone-700"><input type="checkbox" className="accent-teal-700" checked={notify} onChange={(e) => setNotify(e.target.checked)} /> Email the buyer</label>
          <Button size="sm" variant="outline" loading={busy === `st${s.id}`} disabled={Boolean(busy) || status === s.status} onClick={() => run(`st${s.id}`, "post", `/shipments/${s.id}/status`, { status, notify }, "Status changed")}>Set</Button>
        </div>
      )}
    </Card>
  );
}

/* ------------------------------------------------------------------ the whole order */
export default function ShippingOrder({ orderId, onClose, onChanged, ping }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [editAddr, setEditAddr] = useState(null);
  const [own, setOwn] = useState(null);
  const [replace, setReplace] = useState(null);
  const [mail, setMail] = useState({ kind: "update", note: "" });
  const [note, setNote] = useState("");
  const [hold, setHold] = useState("");
  const ask = useConfirm();

  const load = useCallback(() => api.get(`/delivery/orders/${orderId}`).then(({ data: r }) => { setData(r.data); setError(""); }).catch((e) => setError(errMsg(e))), [orderId]);
  useEffect(() => { load(); }, [load, ping]);

  const run = async (id, method, path, body, message) => {
    setBusy(id);
    try {
      const { data: r } = await api[method](`/delivery/orders/${orderId}${path}`, body);
      setData(r.data);
      if (r.data?.warning) toast(r.data.warning, { icon: "⚠️", duration: 8000 }); else if (message) toast.success(message);
      onChanged?.();
      return true;
    } catch (e) {
      toast.error(errMsg(e), { duration: 7000 });
      load(); // a failed step can still have left a note on the shipment
      return false;
    } finally { setBusy(""); }
  };

  const copy = async (text, label) => { try { await navigator.clipboard.writeText(text); toast.success(`${label} copied`); } catch { toast.error("Copy isn't allowed here"); } };

  const d = data?.delivery;
  const a = d?.address;
  return (
    <Modal open onClose={onClose} wide title={data ? `Order ${data.orderId}` : "Order"}>
      {ask.dialog}
      {error && <p role="alert" className="text-rose-700">{error}</p>}
      {!data && !error && <Spinner />}
      {data && (
        <div className="space-y-4 text-stone-700">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={STAGE_TONE[d.stage]}>{STAGE_LABEL[d.stage] || d.stage}</Badge>
            {d.hold && <Badge tone="amber">On hold{d.holdReason ? `: ${d.holdReason}` : ""}</Badge>}
            <span className="text-sm"><b>{data.buyer.name}</b> · {data.buyer.email} · {data.buyer.phone}</span>
          </div>
          <p className="text-sm">{data.items.map((i) => i.title).join(" + ")} · paid {rupees(data.amountPaise)}{d.shippingPaise ? ` (delivery ${rupees(d.shippingPaise)})` : " (free delivery)"} · {when(data.paidAt)}</p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => copy(data.links.order, "Buyer's private link")}><Copy className="h-4 w-4" aria-hidden /> Copy buyer's link</Button>
            {!a && <Button size="sm" variant="outline" onClick={() => copy(data.links.address, "Address link")}><Copy className="h-4 w-4" aria-hidden /> Copy address link</Button>}
            <a className="inline-flex items-center gap-1 px-2 text-sm font-semibold text-teal-800" href={data.links.order} target="_blank" rel="noopener noreferrer">Open as buyer <ExternalLink className="h-4 w-4" aria-hidden /></a>
          </div>

          <Section title="Delivery address" icon={MapPin} action={!editAddr && <Button size="sm" variant="outline" onClick={() => setEditAddr({ ...EMPTY_ADDR, ...(a || {}), name: a?.name || data.buyer.name, phone: a?.phone || data.buyer.phone })}>{a ? "Edit" : "Enter it for the buyer"}</Button>}>
            {editAddr ? (
              <form className="grid gap-2 sm:grid-cols-2" onSubmit={async (e) => { e.preventDefault(); if (await run("addr", "put", "/address", editAddr, "Address saved")) setEditAddr(null); }}>
                {[["name", "Name"], ["phone", "Mobile"], ["pincode", "Pincode"], ["city", "City"]].map(([k, label]) => (
                  <Field key={k} label={label}><input className={sel()} value={editAddr[k]} onChange={(e) => setEditAddr({ ...editAddr, [k]: e.target.value })} /></Field>
                ))}
                <Field label="State"><select className={sel()} value={editAddr.state} onChange={(e) => setEditAddr({ ...editAddr, state: e.target.value })}><option value="">Choose</option>{STATES.map((s) => <option key={s}>{s}</option>)}</select></Field>
                <Field label="House, street, area"><input className={sel()} value={editAddr.line1} onChange={(e) => setEditAddr({ ...editAddr, line1: e.target.value })} /></Field>
                <Field label="More details"><input className={sel()} value={editAddr.line2 || ""} onChange={(e) => setEditAddr({ ...editAddr, line2: e.target.value })} /></Field>
                <Field label="Landmark"><input className={sel()} value={editAddr.landmark || ""} onChange={(e) => setEditAddr({ ...editAddr, landmark: e.target.value })} /></Field>
                <div className="flex gap-2 sm:col-span-2"><Button type="submit" size="sm" loading={busy === "addr"}>Save address</Button><Button type="button" size="sm" variant="outline" onClick={() => setEditAddr(null)}>Cancel</Button></div>
              </form>
            ) : a ? (
              <p className="text-sm leading-6"><b>{a.name}</b>, {a.line1}{a.line2 ? `, ${a.line2}` : ""}{a.landmark ? `, near ${a.landmark}` : ""}, {a.city}, {a.state} {a.pincode} · {a.phone}{d.addressOpen ? "" : " · already with the courier"}</p>
            ) : (
              <p className="rounded-lg bg-amber-50 p-2.5 text-sm text-amber-800">The buyer hasn&apos;t added an address{d.reminders ? ` (reminded ${d.reminders}×)` : ""}. They have the link in their email.</p>
            )}
          </Section>

          <Section title={`Shipments (${d.shipments.filter((s) => s.status !== "cancelled").length})`} icon={Truck}>
            {d.shipments.length === 0 && <p className="text-sm">No parcel yet. Book one with Shiprocket, or add one sent with your own courier.</p>}
            {d.shipments.map((s) => <Shipment key={s.id} order={data} s={s} run={run} busy={busy} ready={data.shiprocketReady} ask={ask} />)}
            {a && (
              <div className="flex flex-wrap gap-2">
                <Button size="sm" loading={busy === "book"} disabled={!data.shiprocketReady || Boolean(busy)} onClick={() => run("book", "post", "/shipments/book", {}, "Sent to Shiprocket")}>Book with Shiprocket</Button>
                <Button size="sm" variant="outline" onClick={() => setOwn({ courierName: "", awb: "", trackingUrl: "", status: "shipped" })}>Own courier / post</Button>
                <Button size="sm" variant="outline" onClick={() => setReplace({ reason: "" })}>Send a replacement</Button>
              </div>
            )}
            {!data.shiprocketReady && <p className={cx("text-xs", MUTED)}>Shiprocket isn&apos;t set up on this server (SHIPROCKET_EMAIL / SHIPROCKET_PASSWORD), so only own-courier shipments can be added.</p>}
            {own && (
              <form className="grid gap-2 rounded-xl border border-stone-200 p-3 sm:grid-cols-2" onSubmit={async (e) => { e.preventDefault(); if (await run("own", "post", "/shipments/manual", own, "Shipment added")) setOwn(null); }}>
                <Field label="Courier / service"><input className={sel()} required value={own.courierName} onChange={(e) => setOwn({ ...own, courierName: e.target.value })} placeholder="Speed Post, DTDC…" /></Field>
                <Field label="Tracking number"><input className={sel()} value={own.awb} onChange={(e) => setOwn({ ...own, awb: e.target.value })} /></Field>
                <Field label="Tracking link (https, optional)"><input className={sel()} value={own.trackingUrl} onChange={(e) => setOwn({ ...own, trackingUrl: e.target.value })} /></Field>
                <Field label="Status now"><select className={sel()} value={own.status} onChange={(e) => setOwn({ ...own, status: e.target.value })}>{["booked", "packed", "shipped", "in_transit"].map((x) => <option key={x} value={x}>{x.replace("_", " ")}</option>)}</select></Field>
                <div className="flex gap-2 sm:col-span-2"><Button type="submit" size="sm" loading={busy === "own"}>Add (emails the buyer if shipped)</Button><Button type="button" size="sm" variant="outline" onClick={() => setOwn(null)}>Cancel</Button></div>
              </form>
            )}
            {replace && (
              <form className="space-y-2 rounded-xl border border-stone-200 p-3" onSubmit={async (e) => { e.preventDefault(); if (await run("rep", "post", "/replacement", replace, "Replacement created")) setReplace(null); }}>
                <p className="text-xs">Only after the buyer has emailed the unboxing video. This makes a new parcel to book and emails the buyer.</p>
                <Field label="Why (shown to the buyer)"><input className={sel()} required minLength={3} value={replace.reason} onChange={(e) => setReplace({ reason: e.target.value })} placeholder="Wrong item received" /></Field>
                <div className="flex gap-2"><Button type="submit" size="sm" loading={busy === "rep"}>Create replacement</Button><Button type="button" size="sm" variant="outline" onClick={() => setReplace(null)}>Cancel</Button></div>
              </form>
            )}
          </Section>

          <Section title="Email the buyer" icon={Send}>
            <div className="flex flex-wrap items-end gap-2">
              <label className="text-xs font-medium text-stone-700">Which email
                <select className={sel("mt-1 block")} value={mail.kind} onChange={(e) => setMail({ ...mail, kind: e.target.value })}>{MAIL_KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
              </label>
              <label className="min-w-[14rem] flex-1 text-xs font-medium text-stone-700">{mail.kind === "update" ? "Message" : "Add a note (optional)"}
                <input className={sel("mt-1 block")} value={mail.note} onChange={(e) => setMail({ ...mail, note: e.target.value })} maxLength={600} />
              </label>
              <Button size="sm" loading={busy === "mail"} disabled={Boolean(busy) || (mail.kind === "update" && !mail.note.trim())} onClick={async () => { if (await run("mail", "post", "/email", mail, "Email sent")) setMail({ ...mail, note: "" }); }}>Send</Button>
            </div>
            <p className={cx("text-xs", MUTED)}>Every email, and why one failed, is in Mail &gt; Log.</p>
          </Section>

          <Section title="Hold and notes">
            <Toggle checked={d.hold} label="Put this order on hold" description="Shows “on hold” to the buyer until you release it (for example while an item is out of stock)." onChange={(v) => v ? setHold(" ") : run("hold", "post", "/hold", { hold: false }, "Hold released")} />
            {hold && (
              <div className="flex gap-2"><input className={sel("flex-1")} placeholder="Reason shown to the buyer" value={hold.trim() ? hold : ""} onChange={(e) => setHold(e.target.value || " ")} /><Button size="sm" onClick={async () => { if (await run("hold", "post", "/hold", { hold: true, reason: hold.trim() }, "On hold")) setHold(""); }}>Hold</Button></div>
            )}
            <div className="flex gap-2"><input className={sel("flex-1")} placeholder="Private note (the buyer never sees it)" value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} /><Button size="sm" variant="outline" disabled={!note.trim()} onClick={async () => { if (await run("note", "post", "/note", { text: note })) setNote(""); }}>Add note</Button></div>
            {d.notes.slice().reverse().map((n, i) => <p key={i} className="rounded-lg bg-stone-50 p-2 text-xs"><b>{n.by}</b> · {when(n.at)}<br />{n.text}</p>)}
          </Section>

          <Section title="History">
            <ul className="max-h-60 space-y-1.5 overflow-y-auto text-xs">
              {d.events.map((e, i) => (
                <li key={i} className="flex gap-2"><time className={cx("w-32 shrink-0", MUTED)}>{when(e.at)}</time><span>{e.text}{e.location ? ` · ${e.location}` : ""}{e.shipmentId ? ` (${e.shipmentId})` : ""}<i className={MUTED}> {e.source}{e.by ? ` · ${e.by}` : ""}</i></span></li>
              ))}
            </ul>
          </Section>
        </div>
      )}
    </Modal>
  );
}
