import { useCallback, useEffect, useRef, useState } from "react";
import { useSelector } from "react-redux";
import toast from "react-hot-toast";
import { Copy, Search } from "lucide-react";

import { caseFilesAdminHttp as api, errMsg } from "../arena/api";
import { Badge, Button, Card, EmptyState, Field, Spinner, cx, inputClass } from "../arena/ui";
import { CASE_WS_URL } from "../caseFiles/delivery.jsx";
import { rupees } from "../caseFiles/content";
import ShippingOrder, { STAGE_LABEL, STAGE_TONE } from "./caseAdmin/ShippingOrder.jsx";
import { LoadError, MUTED, Check, plural, when } from "./caseAdmin/ui.jsx";

const toPaise = (v) => Math.round((Number(v) || 0) * 100);
const STAGES = ["awaiting_address", "confirmed", "processing", "packed", "shipped", "in_transit", "out_for_delivery", "delivery_failed", "delivered", "returning", "returned", "on_hold"];

/* ------------------------------------------------------------------ settings */
function Settings() {
  const [data, setData] = useState(null);
  const [form, setForm] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [probe, setProbe] = useState(null);
  const [testing, setTesting] = useState(false);

  const fill = (r) => {
    const s = r.settings;
    setData(r);
    setForm({ mode: s.mode, shipping: String(s.shippingPaise / 100), freeAbove: String(s.freeAbovePaise / 100), includePdf: s.includePdf, autoBook: s.autoBook, pickupLocation: s.pickupLocation, pickupPincode: s.pickupPincode || "", weightKg: String(s.package.weightKg), lengthCm: String(s.package.lengthCm), breadthCm: String(s.package.breadthCm), heightCm: String(s.package.heightCm), emailBuyer: s.emailBuyer, remindAfterHours: String(s.remindAfterHours) });
  };
  const load = useCallback(() => api.get("/delivery/settings").then(({ data: r }) => fill(r.data)).catch((e) => setError(errMsg(e))), []);
  useEffect(() => { load(); }, [load]);
  if (error) return <LoadError message={error} retry={load} />;
  if (!form) return <Spinner />;

  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v }));
  const save = async () => {
    setBusy(true);
    try {
      const { data: r } = await api.put("/delivery/settings", {
        mode: form.mode, shippingPaise: toPaise(form.shipping), freeAbovePaise: toPaise(form.freeAbove), includePdf: form.includePdf, autoBook: form.autoBook, pickupLocation: form.pickupLocation.trim(), pickupPincode: form.pickupPincode.trim(),
        package: { weightKg: Number(form.weightKg), lengthCm: Number(form.lengthCm), breadthCm: Number(form.breadthCm), heightCm: Number(form.heightCm) },
        emailBuyer: form.emailBuyer, remindAfterHours: Math.round(Number(form.remindAfterHours) || 0),
      });
      fill({ ...data, ...r.data, shiprocket: { ...data.shiprocket, ...r.data.shiprocket, pickups: data.shiprocket.pickups, pickupError: data.shiprocket.pickupError } });
      toast.success(form.mode === "physical" ? "Home delivery is on for new orders" : "New orders are PDF download only");
    } catch (e) { toast.error(errMsg(e)); }
    setBusy(false);
  };

  const test = async () => {
    setTesting(true);
    try { setProbe((await api.post("/delivery/settings/test")).data.data); } catch (e) { setProbe({ ok: false, message: errMsg(e) }); }
    setTesting(false);
  };

  const sr = data.shiprocket;
  const physical = form.mode === "physical";
  const num = (k, label, props = {}) => (
    <Field label={label} htmlFor={`dl-${k}`}><input id={`dl-${k}`} className={inputClass(false)} type="number" inputMode="decimal" min="0" step="any" value={form[k]} onChange={(e) => set(k)(e.target.value)} {...props} /></Field>
  );
  return (
    <Card className="space-y-4 p-5">
      <div>
        <h2 className="text-base font-semibold text-stone-900">How cases reach buyers</h2>
        <p className={cx("mt-0.5 text-sm", MUTED)}>Applies to <b>new</b> orders. Orders already paid keep the way they were bought (you can change one order from its page).</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Delivery mode">
        {[["digital", "PDF download only", "Nothing is shipped. The buyer downloads the files right after paying."], ["physical", "Home delivery", "A printed kit is shipped. After paying, the buyer adds an address and the order is confirmed."]].map(([id, title, hint]) => (
          <button key={id} type="button" role="radio" aria-checked={form.mode === id} onClick={() => set("mode")(id)} className={cx("rounded-2xl border p-4 text-left", form.mode === id ? "border-teal-700 bg-teal-50/60 ring-2 ring-teal-700" : "border-stone-200 bg-white hover:border-stone-300")}>
            <b className="block text-sm text-stone-900">{title}</b><span className={cx("text-xs", MUTED)}>{hint}</span>
          </button>
        ))}
      </div>

      {physical && (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            {num("shipping", "Delivery charge (₹)", { min: "0", max: "100000" })}
            {num("freeAbove", "Free delivery above (₹)", { min: "0" })}
            {num("remindAfterHours", "Remind about the address after (hours, 0 = never)", { step: "1", max: "720" })}
          </div>
          <p className={cx("-mt-2 text-xs", MUTED)}>0 for the delivery charge means free delivery. The charge is added to the total at checkout, and the buyer sees it before paying.</p>
          <div className="grid gap-2 sm:grid-cols-2">
            <Check checked={form.includePdf} onChange={set("includePdf")} hint="The buyer can also download the PDFs from their order page.">Also include the PDF download</Check>
            <Check checked={form.emailBuyer} onChange={set("emailBuyer")} hint="Shipped, out for delivery, delivered and so on. Off: only the emails you send by hand.">Email the buyer about each step</Check>
            <Check checked={form.autoBook} onChange={set("autoBook")} disabled={!sr.configured} hint="When the address is confirmed: book the courier, let Shiprocket choose, ask for the pickup. It can use your Shiprocket wallet.">Book with Shiprocket automatically</Check>
          </div>
          <div className="grid gap-3 sm:grid-cols-4">
            {num("weightKg", "Parcel weight (kg)")}{num("lengthCm", "Length (cm)")}{num("breadthCm", "Breadth (cm)")}{num("heightCm", "Height (cm)")}
          </div>
          <Field label="Shiprocket pickup place" hint={sr.pickups.length ? "From your Shiprocket account." : sr.pickupError || (sr.envPickup ? `Empty: uses SHIPROCKET_PICKUP_LOCATION (${sr.envPickup}).` : "The exact name from Shiprocket > Settings > Pickup addresses.")} htmlFor="dl-pickup">
            {sr.pickups.length ? (
              <select id="dl-pickup" className={inputClass(false)} value={form.pickupLocation} onChange={(e) => set("pickupLocation")(e.target.value)}>
                <option value="">{sr.envPickup ? `Server default (${sr.envPickup})` : "Choose a pickup place"}</option>
                {sr.pickups.map((p) => <option key={p.name} value={p.name}>{p.name} · {p.city} {p.pincode}</option>)}
              </select>
            ) : (
              <input id="dl-pickup" className={inputClass(false)} value={form.pickupLocation} maxLength={80} onChange={(e) => set("pickupLocation")(e.target.value)} />
            )}
          </Field>

          <Field label="Pickup pincode (for the buyer's delivery-time check)" hint="Where parcels leave from. Empty: taken from the pickup place above, as Shiprocket has it." htmlFor="dl-pickuppin">
            <input id="dl-pickuppin" className={inputClass(false)} inputMode="numeric" maxLength={6} value={form.pickupPincode} onChange={(e) => set("pickupPincode")(e.target.value.replace(/\D/g, ""))} placeholder="e.g. 110030" />
          </Field>

          <div className="rounded-xl bg-stone-50 p-3 text-sm">
            <p><b>Shiprocket:</b> {sr.configured ? <Badge tone="emerald">connected</Badge> : <Badge tone="rose">not set up</Badge>} {sr.webhook ? <Badge tone="emerald">webhook token set</Badge> : <Badge tone="amber">webhook token missing</Badge>}</p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Button size="sm" variant="outline" loading={testing} onClick={test}>Test Shiprocket connection</Button>
              {probe && <span role="status" className={cx("text-xs", probe.ok ? "text-emerald-700" : "text-rose-700")}>{probe.message}{probe.base ? ` (${probe.base})` : ""}</span>}
            </div>
            {!sr.configured && <p className={cx("mt-1 text-xs", MUTED)}>Add SHIPROCKET_EMAIL and SHIPROCKET_PASSWORD (an API user) to the server. Until then you can still ship with your own courier and type the tracking by hand.</p>}
            <p className={cx("mt-2 text-xs", MUTED)}>Live tracking: in Shiprocket &gt; Settings &gt; API &gt; Webhooks, set the token (SHIPROCKET_WEBHOOK_TOKEN, 16+ characters) and one of these addresses. A Shiprocket account has one webhook, and either address updates both the kids store and the cases.</p>
            {sr.webhookPaths.map((u) => (
              <div key={u} className="mt-1 flex items-center gap-2"><code className="min-w-0 flex-1 break-all rounded-lg bg-white p-1.5 text-xs">{u}</code><Button size="sm" variant="ghost" aria-label="Copy" onClick={() => navigator.clipboard.writeText(u).then(() => toast.success("Copied"))}><Copy className="h-4 w-4" aria-hidden /></Button></div>
            ))}
          </div>
        </>
      )}
      <Button loading={busy} onClick={save}>Save</Button>
    </Card>
  );
}

/* ------------------------------------------------------------------ the list */
function Orders({ onOpen, refreshKey }) {
  const [stage, setStage] = useState("");
  const [attention, setAttention] = useState(false);
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const timer = useRef(0);

  const load = useCallback(() => {
    const params = { page, ...(stage ? { stage } : {}), ...(attention ? { attention: 1 } : {}), ...(q.trim() ? { q: q.trim() } : {}) };
    return api.get("/delivery/orders", { params }).then(({ data: r }) => { setData(r.data); setError(""); }).catch((e) => setError(errMsg(e)));
  }, [page, stage, attention, q]);
  useEffect(() => { clearTimeout(timer.current); timer.current = setTimeout(load, q ? 300 : 0); return () => clearTimeout(timer.current); }, [load, refreshKey]); // eslint-disable-line react-hooks/exhaustive-deps

  if (error) return <LoadError message={error} retry={load} />;
  if (!data) return <Spinner />;
  const counts = data.counts;
  const total = Object.values(counts).reduce((n, c) => n + c, 0);
  const need = (counts.awaiting_address || 0) + (counts.delivery_failed || 0) + (counts.returning || 0) + (counts.returned || 0);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => { setStage(""); setAttention(false); setPage(1); }} className={cx("rounded-full px-3 py-1 text-xs font-semibold ring-1 ring-inset", !stage && !attention ? "bg-teal-700 text-white ring-teal-700" : "bg-white text-stone-700 ring-stone-300")}>All {total}</button>
        <button type="button" onClick={() => { setAttention(!attention); setStage(""); setPage(1); }} className={cx("rounded-full px-3 py-1 text-xs font-semibold ring-1 ring-inset", attention ? "bg-rose-600 text-white ring-rose-600" : "bg-rose-50 text-rose-700 ring-rose-200")}>Needs attention {need}</button>
        {STAGES.filter((s) => counts[s]).map((s) => (
          <button key={s} type="button" onClick={() => { setStage(stage === s ? "" : s); setAttention(false); setPage(1); }} className={cx("rounded-full px-3 py-1 text-xs font-semibold ring-1 ring-inset", stage === s ? "bg-teal-700 text-white ring-teal-700" : "bg-white text-stone-700 ring-stone-300")}>{STAGE_LABEL[s]} {counts[s]}</button>
        ))}
      </div>
      <div className="relative max-w-md">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" aria-hidden />
        <input className={cx(inputClass(false), "pl-9")} placeholder="Search order ID, name, email, mobile, city, pincode, tracking no." value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} aria-label="Search shipping orders" />
      </div>

      {data.orders.length === 0 ? (
        <EmptyState title="No orders here">Paid home-delivery orders appear here. Turn home delivery on under Settings.</EmptyState>
      ) : data.orders.map((o) => (
        <Card key={o.orderId} className="flex flex-wrap items-center gap-3 p-4">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <b className="text-sm text-stone-900">{o.buyer?.name}</b>
              <Badge tone={STAGE_TONE[o.stage]}>{STAGE_LABEL[o.stage] || o.stage}</Badge>
              {o.attention && <Badge tone="rose">{o.attention}</Badge>}
            </div>
            <p className={cx("text-xs", MUTED)}>{o.orderId} · {o.titles.join(" + ")} · {rupees(o.amountPaise)} · {when(o.paidAt)}</p>
            <p className={cx("text-xs", MUTED)}>{o.city ? `${o.city} ${o.pincode}` : "No address yet"}{o.shipments.filter((s) => s.status !== "cancelled").map((s) => ` · ${s.courierName || "parcel"}${s.awb ? ` ${s.awb}` : ""} (${s.status.replace(/_/g, " ")})`).join("")}</p>
          </div>
          <Button size="sm" onClick={() => onOpen(o.orderId)}>Manage</Button>
        </Card>
      ))}
      {data.pages > 1 && (
        <div className="flex items-center justify-between text-sm"><Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button><span className={MUTED}>Page {page} of {data.pages} · {plural(data.total, "order")}</span><Button size="sm" variant="outline" disabled={page >= data.pages} onClick={() => setPage(page + 1)}>Next</Button></div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ page: settings + orders, kept live by the admin socket */
export default function AdminCaseShipping({ initialOrder = "" }) {
  const token = useSelector((s) => s.auth?.token);
  const [view, setView] = useState("orders");
  const [open, setOpen] = useState(initialOrder);
  const [tick, setTick] = useState(0);
  const [ping, setPing] = useState({ orderId: "", n: 0 });
  const [live, setLive] = useState("connecting");

  /* Every change to any order (a courier update, the buyer's address, another admin) arrives here at once. */
  useEffect(() => {
    if (!token || typeof WebSocket === "undefined") return undefined;
    let closedByUs = false, retry = 0, retryTimer, socket, debounce;
    const connect = () => {
      socket = new WebSocket(CASE_WS_URL);
      socket.onopen = () => socket.send(JSON.stringify({ type: "admin", token }));
      socket.onmessage = (event) => {
        let f; try { f = JSON.parse(event.data); } catch { return; }
        if (f.type === "ready") { retry = 0; setLive("live"); }
        if (f.type === "order_updated") {
          clearTimeout(debounce);
          debounce = setTimeout(() => { setTick((n) => n + 1); setPing((p) => ({ orderId: f.orderId, n: p.n + 1 })); }, 300);
        }
      };
      socket.onclose = () => { setLive("offline"); if (!closedByUs) retryTimer = setTimeout(connect, Math.min(30000, 1500 * 2 ** retry++)); };
      socket.onerror = () => socket.close();
    };
    connect();
    return () => { closedByUs = true; clearTimeout(retryTimer); clearTimeout(debounce); socket?.close(); };
  }, [token]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-1 rounded-xl bg-stone-100 p-1" role="tablist" aria-label="Shipping">
          {[["orders", "Orders to ship"], ["settings", "Settings"]].map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={view === id} onClick={() => setView(id)} className={cx("rounded-lg px-3 py-1.5 text-sm font-semibold", view === id ? "bg-white text-teal-800 shadow-sm" : "text-stone-600")}>{label}</button>
          ))}
        </div>
        <Badge tone={live === "live" ? "emerald" : "amber"}>{live === "live" ? "Live: updates appear by themselves" : "Not live: refresh to see changes"}</Badge>
      </div>
      {view === "settings" ? <Settings /> : <Orders onOpen={setOpen} refreshKey={tick} />}
      {open && <ShippingOrder orderId={open} ping={ping.orderId === open ? ping.n : 0} onClose={() => setOpen("")} onChanged={() => setTick((n) => n + 1)} />}
    </div>
  );
}
