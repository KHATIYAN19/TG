import { useCallback, useEffect, useMemo, useState } from "react";
import toast from "react-hot-toast";
import { Copy, Download, Eye, FolderSearch, Gift, Mail, MailCheck, MailWarning, Paperclip, RefreshCw, Search, Send, ShieldOff, ShieldCheck, Trash2, X } from "lucide-react";

import { caseFilesAdminHttp as api, errMsg } from "../arena/api";
import { Badge, Button, Card, EmptyState, Field, Modal, Spinner, cx, inputClass } from "../arena/ui";
import { rupees } from "../caseFiles/content";
import { Check, LoadError, MUTED, STATUS_TONE, plural, useConfirm, when } from "./caseAdmin/ui.jsx";

/* ------------------------------------------------------------------ what happened to the mail */
const mailState = (o) => {
  if (o.status !== "PAID") return null;
  if (o.blocked) return { tone: "slate", label: "Downloads off", Icon: ShieldOff };
  if (o.emailSentAt) return { tone: "emerald", label: `Mail sent${o.emailProvider ? ` · ${o.emailProvider}` : ""}`, Icon: MailCheck };
  if (o.emailError) return { tone: "rose", label: `Mail failing (try ${o.emailAttempts})`, Icon: MailWarning };
  return { tone: "amber", label: "Mail waiting", Icon: Mail };
};

/* ------------------------------------------------------------------ send the mail again, for some or all cases */
function SendMailModal({ order, onClose, onDone }) {
  const [picked, setPicked] = useState(() => new Set(order.items.map((i) => String(i.caseId))));
  const [attach, setAttach] = useState(false);
  const [to, setTo] = useState(order.buyer?.email || "");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(null);
  const [loadingPreview, setLoadingPreview] = useState(false);

  // nothing listed means the whole order
  const body = () => ({ caseIds: picked.size === order.items.length ? [] : [...picked], attachFiles: attach, note, to: to.trim().toLowerCase() === (order.buyer?.email || "").toLowerCase() ? "" : to.trim() });
  const toggle = (id) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const showPreview = async () => {
    setLoadingPreview(true);
    try {
      const { data } = await api.post(`/orders/${order.orderId}/preview`, body());
      setPreview(data.data);
    } catch (e) {
      toast.error(errMsg(e));
    }
    setLoadingPreview(false);
  };

  const send = async () => {
    setBusy(true);
    try {
      const { data } = await api.post(`/orders/${order.orderId}/send`, body());
      const r = data.data;
      toast.success(`Sent to ${r.to}${r.attached?.length ? ` with ${plural(r.attached.length, "PDF")} attached` : ""}${r.provider ? ` (${r.provider})` : ""}`);
      if (r.skipped) toast(r.skipped, { icon: "⚠️", duration: 9000 });
      onDone();
    } catch (e) {
      toast.error(errMsg(e), { duration: 9000 });
    }
    setBusy(false);
  };

  return (
    <Modal
      open
      wide
      onClose={busy ? () => {} : onClose}
      title="Send case mail"
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button variant="outline" loading={loadingPreview} onClick={showPreview} disabled={!picked.size}><Eye className="h-4 w-4" aria-hidden /> Preview</Button>
          <Button loading={busy} disabled={!picked.size || !to.trim()} onClick={send}><Send className="h-4 w-4" aria-hidden /> Send mail</Button>
        </>
      }
    >
      <div className="grid gap-5 lg:grid-cols-[1fr_1.1fr]">
        <div className="space-y-4">
          <div>
            <p className="mb-2 text-sm font-semibold text-stone-900">Which cases</p>
            <div className="space-y-2">
              {order.items.map((i) => (
                <Check key={i.caseId} checked={picked.has(String(i.caseId))} onChange={() => toggle(String(i.caseId))} hint={i.caseNumber || undefined}>{i.title}</Check>
              ))}
            </div>
          </div>
          <Check checked={attach} onChange={setAttach} hint="The case file and the hints & solution go in the email itself, as well as the download link. If they're too big (about 18 MB together) only the link is sent.">
            <span className="inline-flex items-center gap-1.5"><Paperclip className="h-4 w-4" aria-hidden /> Attach the PDFs</span>
          </Check>
          <Field label="Send to" htmlFor="send-to" hint="The buyer's email is filled in. Change it to send the files to somebody else.">
            <input id="send-to" type="email" className={inputClass(false)} value={to} onChange={(e) => setTo(e.target.value)} />
          </Field>
          <Field label="A personal line (optional)" htmlFor="send-note" hint="Shown in a highlighted box near the top of the email.">
            <textarea id="send-note" rows={3} maxLength={600} className={inputClass(false)} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Sorry about the trouble. Here are your files again." />
          </Field>
          <p className={cx("text-xs", MUTED)}>Goes out through Amazon SES from Target Trek Cases. A temporary failure is retried straight away.</p>
        </div>
        <div className="min-h-[18rem]">
          {preview ? (
            <div className="overflow-hidden rounded-xl border border-stone-200">
              <p className="border-b border-stone-200 bg-stone-50 px-3 py-2 text-xs text-stone-600"><b>To:</b> {preview.to} · <b>Subject:</b> {preview.subject}</p>
              <iframe title="Email preview" sandbox="" srcDoc={preview.html} className="h-[28rem] w-full bg-white" />
            </div>
          ) : (
            <div className="grid h-full min-h-[18rem] place-items-center rounded-xl border border-dashed border-stone-300 bg-stone-50 p-6 text-center text-sm text-stone-500">
              Press <b className="mx-1">Preview</b> to see exactly what the buyer will get.
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ give a case away */
function GiftModal({ onClose, onDone }) {
  const [cases, setCases] = useState(null);
  const [form, setForm] = useState({ name: "", email: "", phone: "", sendEmail: true, attachFiles: false, note: "" });
  const [picked, setPicked] = useState(() => new Set());
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.get("/").then(({ data }) => setCases(data.data.filter((c) => c.files.length))).catch((e) => toast.error(errMsg(e)));
  }, []);

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const toggle = (id) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    try {
      const { data } = await api.post("/orders/gift", { ...form, caseIds: [...picked] });
      const { mail } = data.data;
      if (mail && !mail.ok) toast.error(`Gift saved, but the email didn't go out: ${mail.error}`, { duration: 9000 });
      else toast.success(mail ? `Gift sent to ${mail.to}` : "Gift saved");
      onDone();
    } catch (e) {
      toast.error(errMsg(e));
    }
    setBusy(false);
  };

  return (
    <Modal open wide onClose={busy ? () => {} : onClose} title="Give a case away">
      <form onSubmit={submit} className="space-y-4">
        <p className={cx("text-sm", MUTED)}>Makes a free order, so the person gets the private download page and the email. It is never counted as a sale or as money.</p>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Name" htmlFor="g-name"><input id="g-name" required className={inputClass(false)} value={form.name} onChange={set("name")} /></Field>
          <Field label="Email" htmlFor="g-email"><input id="g-email" type="email" required className={inputClass(false)} value={form.email} onChange={set("email")} /></Field>
          <Field label="Phone (optional)" htmlFor="g-phone"><input id="g-phone" className={inputClass(false)} value={form.phone} onChange={set("phone")} /></Field>
        </div>
        <div>
          <p className="mb-2 text-sm font-semibold text-stone-900">Cases to give</p>
          {!cases ? <Spinner /> : !cases.length ? <p className={cx("text-sm", MUTED)}>No case has files yet.</p> : (
            <div className="grid max-h-56 gap-2 overflow-y-auto sm:grid-cols-2">
              {cases.map((c) => (
                <Check key={c._id} checked={picked.has(c._id)} onChange={() => toggle(c._id)} hint={`${c.status}${c.pricePaise ? ` · ${rupees(c.pricePaise)}` : ""}`}>{c.title}</Check>
              ))}
            </div>
          )}
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          <Check checked={form.sendEmail} onChange={(v) => setForm((f) => ({ ...f, sendEmail: v }))}>Email them now</Check>
          <Check checked={form.attachFiles} disabled={!form.sendEmail} onChange={(v) => setForm((f) => ({ ...f, attachFiles: v }))} hint="Adds the PDFs to the email (if they fit).">Attach the PDFs</Check>
        </div>
        <Field label="A personal line (optional)" htmlFor="g-note"><textarea id="g-note" rows={2} maxLength={600} className={inputClass(false)} value={form.note} onChange={set("note")} placeholder="A little thank-you from the team." /></Field>
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button type="submit" loading={busy} disabled={!picked.size}><Gift className="h-4 w-4" aria-hidden /> Give {picked.size ? plural(picked.size, "case") : "case"}</Button>
        </div>
      </form>
    </Modal>
  );
}

/* ------------------------------------------------------------------ one order, everything about it */
function DetailsModal({ order, onClose }) {
  const rows = [
    ["Order ID", order.orderId], ["Created", when(order.createdAt)], ["Paid", when(order.paidAt)],
    ["Gateway", order.gateway === "manual" ? "Gift (no payment)" : `${order.gateway}${order.mode ? ` (${order.mode})` : ""}`], ["Payment ID", order.paymentId || "—"], ["Method", order.method || "—"],
    ["Amount", rupees(order.amountPaise)], ["Offer saved", order.discountPaise ? rupees(order.discountPaise) : "—"],
    ["Ad source", order.source?.platform === "meta" ? "Meta ad" : order.source?.platform === "google" ? "Google ad" : "Organic / direct"],
    ...(order.source?.aff ? [["aff", order.source.aff]] : []),
    ...(order.source?.utmCampaign ? [["Campaign", order.source.utmCampaign]] : []),
    ...(order.source?.campaignId ? [["Campaign ID", order.source.campaignId]] : []),
    ...(order.source?.adsetId ? [["Ad set ID", order.source.adsetId]] : []),
    ...(order.source?.adId ? [["Ad ID", order.source.adId]] : []),
    ...(order.source?.landingPath ? [["Landed on", order.source.landingPath]] : []),
    ...(order.source?.platform === "meta" ? [["Sent to Meta", order.metaPurchaseSentAt ? when(order.metaPurchaseSentAt) : order.source.adConsent === false ? "No (buyer opted out)" : order.status === "PAID" ? "Not yet" : "—"]] : []),
    ["Downloads", `${order.downloadCount}${order.lastDownloadAt ? `, last ${when(order.lastDownloadAt)}` : ""}`], ["Failure reason", order.failureReason || "—"],
  ];
  return (
    <Modal open wide onClose={onClose} title={`Order ${order.orderId}`}>
      <div className="space-y-5">
        <div className="grid gap-x-6 gap-y-1.5 sm:grid-cols-2">
          {rows.map(([k, v]) => (
            <p key={k} className="flex justify-between gap-3 border-b border-stone-100 py-1 text-sm"><span className={MUTED}>{k}</span><span className="break-all text-right font-medium text-stone-900">{v}</span></p>
          ))}
        </div>
        <div>
          <p className="mb-1 text-sm font-semibold text-stone-900">Buyer</p>
          <p className="text-sm text-stone-700">{order.buyer?.name} · {order.buyer?.email} · {order.buyer?.phone || "no phone"}</p>
        </div>
        <div>
          <p className="mb-1 text-sm font-semibold text-stone-900">Cases</p>
          <ul className="space-y-1 text-sm text-stone-700">{order.items.map((i) => <li key={i.caseId}>{i.caseNumber ? `${i.caseNumber} · ` : ""}{i.title} <span className={MUTED}>{rupees(i.pricePaise)}</span></li>)}</ul>
        </div>
        <div>
          <p className="mb-2 text-sm font-semibold text-stone-900">Email history</p>
          {!order.emailLog?.length ? (
            <p className={cx("text-sm", MUTED)}>{order.emailSentAt ? `Accepted ${when(order.emailSentAt)}${order.emailProvider ? ` by ${order.emailProvider}` : ""}.` : "Nothing has been sent yet."}{order.emailError ? ` Last error: ${order.emailError}` : ""}</p>
          ) : (
            <ol className="space-y-2">
              {[...order.emailLog].reverse().map((l, i) => (
                <li key={i} className={cx("rounded-xl border p-3 text-sm", l.ok ? "border-emerald-200 bg-emerald-50/50" : "border-rose-200 bg-rose-50/60")}>
                  <p className="flex flex-wrap items-center gap-2 font-medium text-stone-900">
                    {l.ok ? <MailCheck className="h-4 w-4 text-emerald-700" aria-hidden /> : <MailWarning className="h-4 w-4 text-rose-700" aria-hidden />}
                    {l.ok ? "Accepted" : "Failed"} · {when(l.at)} <Badge>{l.kind === "admin" ? `sent by ${l.by || "admin"}` : "automatic"}</Badge>
                  </p>
                  <p className="mt-1 break-all text-xs text-stone-600">To {l.to}{l.provider ? ` · ${l.provider}` : ""}{l.messageId ? ` · ${l.messageId}` : ""}</p>
                  {l.cases?.length > 0 && <p className="text-xs text-stone-600">Cases: {l.cases.join(", ")}</p>}
                  {l.attached?.length > 0 && <p className="text-xs text-stone-600">Attached: {l.attached.join(", ")}</p>}
                  {l.error && <p className="mt-1 text-xs font-medium text-rose-700">{l.error}</p>}
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ the page */
const EMPTY = { q: "", status: "", kind: "", mail: "", source: "", from: "", to: "", page: 1 };
const clean = (o) => Object.fromEntries(Object.entries(o).filter(([k, v]) => v !== "" && k !== "page"));

export default function AdminCaseOrders({ initialQuery = "", initialStatus = "", initialSource = "" }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState({ ...EMPTY, q: initialQuery, status: initialStatus, source: initialSource });
  const [search, setSearch] = useState(initialQuery);
  const [busy, setBusy] = useState("");
  const [sending, setSending] = useState(null);
  const [details, setDetails] = useState(null);
  const [gifting, setGifting] = useState(false);
  const [selected, setSelected] = useState(() => new Set());
  const ask = useConfirm();

  const load = useCallback(() => {
    setError("");
    return api.get("/orders", { params: { ...clean(query), page: query.page } }).then(({ data: r }) => setData(r.data)).catch((e) => setError(errMsg(e)));
  }, [query]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { setSelected(new Set()); }, [query]);

  const patch = (p) => setQuery((s) => ({ ...s, ...p, page: 1 }));
  const filtered = useMemo(() => Object.keys(clean(query)).length > 0, [query]);

  const act = async (id, fn) => {
    setBusy(id);
    try {
      await fn();
      await load();
    } catch (e) {
      toast.error(e.response ? errMsg(e) : e.message);
    }
    setBusy("");
  };

  const copyLink = (o) => act(o.orderId, async () => {
    const { data: r } = await api.get(`/orders/${o.orderId}/link`);
    try {
      await navigator.clipboard.writeText(r.data.url);
      toast.success("Buyer's private link copied");
    } catch {
      window.prompt("Copy the buyer's private link:", r.data.url);
    }
  });

  const toggleAccess = async (o) => {
    if (!o.blocked && !(await ask({ title: "Turn downloads off?", body: <p>{o.buyer?.name} will no longer be able to open or download <b>{o.items.map((i) => i.title).join(", ")}</b>. This does not refund the money: do refunds in the gateway dashboard.</p>, confirmLabel: "Turn downloads off", danger: false }))) return;
    act(o.orderId, () => api.patch(`/orders/${o.orderId}/access`, { blocked: !o.blocked }));
  };

  const check = async (o) => act(o.orderId, async () => {
    const { data: r } = await api.post(`/orders/${o.orderId}/check`);
    toast(r.data.status === "PAID" ? "Payment found. Marked as paid." : "No successful payment at the gateway.");
  });

  const remove = async (o) => {
    const paid = o.status === "PAID" && o.gateway !== "manual";
    const yes = await ask({
      title: "Delete this payment for good?",
      danger: true,
      confirmLabel: "Delete permanently",
      typeToConfirm: o.orderId,
      body: (
        <>
          <p>The record of <b>{o.items.map((i) => i.title).join(" + ")}</b> ({rupees(o.amountPaise)}) for <b>{o.buyer?.name}</b> ({o.buyer?.email}) is removed from the database.</p>
          {o.status === "PAID" && <p className="font-medium text-rose-700">The buyer&apos;s download link stops working straight away.{paid ? " The case's sold count goes down by one." : ""}</p>}
          <p className={MUTED}>It does not refund or cancel anything at the payment gateway.</p>
        </>
      ),
    });
    if (!yes) return;
    act(o.orderId, async () => { await api.delete(`/orders/${o.orderId}`, { data: { confirm: o.orderId } }); toast.success("Order deleted"); });
  };

  const removeSelected = async () => {
    const ids = [...selected];
    const yes = await ask({
      title: `Delete ${plural(ids.length, "order")} for good?`,
      danger: true,
      confirmLabel: `Delete ${plural(ids.length, "order")}`,
      typeToConfirm: "DELETE",
      body: <p>Every selected payment record is removed from the database. Buyers lose their download links. Nothing is refunded at the gateway.</p>,
    });
    if (!yes) return;
    act("bulk", async () => { const { data: r } = await api.post("/orders/bulk-delete", { orderIds: ids, confirm: "DELETE" }); toast.success(`${plural(r.data.deleted, "order")} deleted`); });
  };

  const retryMail = async (o) => {
    const yes = await ask({ title: "Send the email now?", confirmLabel: "Send now", body: <p>Sends <b>{o.items.map((i) => i.title).join(", ")}</b> to <b>{o.buyer?.email}</b> again, without waiting for the automatic retry.</p> });
    if (!yes) return;
    act(o.orderId, async () => { const { data: r } = await api.post(`/orders/${o.orderId}/send`, {}); toast.success(`Sent to ${r.data.to}${r.data.provider ? ` (${r.data.provider})` : ""}`); });
  };

  const exportCsv = async () => {
    setBusy("csv");
    try {
      const { data: blob } = await api.get("/orders/export.csv", { params: clean(query), responseType: "blob" });
      const url = URL.createObjectURL(blob);
      const a = Object.assign(document.createElement("a"), { href: url, download: `case-orders-${new Date().toISOString().slice(0, 10)}.csv` });
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e) {
      toast.error(errMsg(e));
    }
    setBusy("");
  };

  const allOnPage = data?.orders?.length > 0 && data.orders.every((o) => selected.has(o.orderId));
  const toggleAll = () => setSelected(allOnPage ? new Set() : new Set(data.orders.map((o) => o.orderId)));
  const toggleOne = (id) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  return (
    <div className="space-y-4">
      {ask.dialog}
      {sending && <SendMailModal order={sending} onClose={() => setSending(null)} onDone={() => { setSending(null); load(); }} />}
      {details && <DetailsModal order={details} onClose={() => setDetails(null)} />}
      {gifting && <GiftModal onClose={() => setGifting(false)} onDone={() => { setGifting(false); load(); }} />}

      <Card className="space-y-3 p-4">
        <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); patch({ q: search }); }}>
          <div className="relative min-w-[14rem] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" aria-hidden />
            <input className={cx(inputClass(false), "pl-9")} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name, email, phone, order or payment ID, case" aria-label="Search orders" />
          </div>
          <Button type="submit" variant="outline">Search</Button>
        </form>
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-xs font-medium text-stone-600">Payment
            <select className={cx(inputClass(false), "mt-1 !min-h-[2.25rem] w-32 !py-1.5")} value={query.status} onChange={(e) => patch({ status: e.target.value })}>
              <option value="">All</option><option value="PAID">Paid</option><option value="PENDING">Pending</option><option value="FAILED">Failed</option>
            </select>
          </label>
          <label className="text-xs font-medium text-stone-600">Type
            <select className={cx(inputClass(false), "mt-1 !min-h-[2.25rem] w-32 !py-1.5")} value={query.kind} onChange={(e) => patch({ kind: e.target.value })}>
              <option value="">All</option><option value="live">Live money</option><option value="test">Test</option><option value="gift">Gifts</option>
            </select>
          </label>
          <label className="text-xs font-medium text-stone-600">Email
            <select className={cx(inputClass(false), "mt-1 !min-h-[2.25rem] w-36 !py-1.5")} value={query.mail} onChange={(e) => patch({ mail: e.target.value })}>
              <option value="">All</option><option value="sent">Sent</option><option value="unsent">Not sent yet</option><option value="failed">Failing</option>
            </select>
          </label>
          <label className="text-xs font-medium text-stone-600">Ad source
            <select className={cx(inputClass(false), "mt-1 !min-h-[2.25rem] w-32 !py-1.5")} value={query.source} onChange={(e) => patch({ source: e.target.value })}>
              <option value="">All</option><option value="meta">Meta ads</option><option value="google">Google ads</option><option value="organic">Organic</option>
            </select>
          </label>
          <label className="text-xs font-medium text-stone-600">From
            <input type="date" className={cx(inputClass(false), "mt-1 !min-h-[2.25rem] w-36 !py-1.5")} value={query.from} onChange={(e) => patch({ from: e.target.value })} />
          </label>
          <label className="text-xs font-medium text-stone-600">To
            <input type="date" className={cx(inputClass(false), "mt-1 !min-h-[2.25rem] w-36 !py-1.5")} value={query.to} onChange={(e) => patch({ to: e.target.value })} />
          </label>
          {filtered && <Button size="sm" variant="ghost" onClick={() => { setSearch(""); setQuery(EMPTY); }}><X className="h-4 w-4" aria-hidden /> Clear</Button>}
          <div className="ml-auto flex flex-wrap gap-2">
            <Button size="sm" variant="outline" loading={busy === "csv"} onClick={exportCsv}><Download className="h-4 w-4" aria-hidden /> Download CSV</Button>
            <Button size="sm" onClick={() => setGifting(true)}><Gift className="h-4 w-4" aria-hidden /> Give a case</Button>
          </div>
        </div>
      </Card>

      {data && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <label className="inline-flex cursor-pointer items-center gap-2 text-stone-700">
            <input type="checkbox" className="h-4 w-4 accent-teal-700" checked={Boolean(allOnPage)} onChange={toggleAll} /> Select this page
          </label>
          {selected.size > 0 ? (
            <div className="flex items-center gap-2">
              <span className="font-medium text-stone-800">{plural(selected.size, "order")} selected</span>
              <Button size="sm" variant="danger" loading={busy === "bulk"} onClick={removeSelected}><Trash2 className="h-4 w-4" aria-hidden /> Delete</Button>
            </div>
          ) : <span className={MUTED}>{data.total} {data.total === 1 ? "order" : "orders"}{filtered ? " match" : ""}</span>}
        </div>
      )}

      {error ? <LoadError message={error} retry={load} /> : !data ? <Spinner /> : !data.orders.length ? (
        <EmptyState icon={FolderSearch} title="No orders found">{filtered ? "Try different filters." : "Orders appear here when someone starts a checkout."}</EmptyState>
      ) : (
        <>
          {data.orders.map((o) => {
            const mail = mailState(o);
            const working = busy === o.orderId;
            return (
              <Card key={o.orderId} className={cx("p-4", selected.has(o.orderId) && "ring-2 ring-teal-600")}>
                <div className="flex items-start gap-3">
                  <input type="checkbox" aria-label={`Select order ${o.orderId}`} className="mt-1.5 h-4 w-4 shrink-0 accent-teal-700" checked={selected.has(o.orderId)} onChange={() => toggleOne(o.orderId)} />
                  <div className="min-w-0 flex-1 space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-semibold text-stone-900">{o.items.map((i) => i.title).join(" + ")} <span className="font-bold text-teal-800">· {o.gateway === "manual" ? "Free" : rupees(o.amountPaise)}</span></p>
                        {o.discountPaise > 0 && o.gateway !== "manual" && <p className="text-xs font-medium text-emerald-700">{plural(o.items.length, "case")}, offer saved {rupees(o.discountPaise)}</p>}
                        <p className="break-words text-sm text-stone-700">{o.buyer?.name} · {o.buyer?.email}{o.buyer?.phone ? ` · ${o.buyer.phone}` : ""}</p>
                        <p className={cx("break-all text-xs", MUTED)}>{o.orderId} · {o.gateway}{o.paymentId ? ` · ${o.paymentId}` : ""} · {when(o.createdAt)}</p>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        <Badge tone={STATUS_TONE[o.status]}>{o.status}</Badge>
                        {o.gateway === "manual" ? <Badge tone="brand">gift</Badge> : o.mode === "test" && <Badge>test</Badge>}
                        {o.blocked && <Badge tone="rose">downloads off</Badge>}
                        {o.source?.platform === "meta" && <Badge tone="brand">Meta ad{o.source.aff ? ` · aff=${o.source.aff}` : ""}</Badge>}
                        {o.source?.platform === "google" && <Badge tone="brand">Google ad</Badge>}
                        {mail && <Badge tone={mail.tone}><mail.Icon className="h-3.5 w-3.5" aria-hidden /> {mail.label}</Badge>}
                      </div>
                    </div>
                    {o.status === "PAID" ? (
                      <p className={cx("text-xs", MUTED)}>
                        {plural(o.downloadCount, "download")}{o.lastDownloadAt ? `, last ${when(o.lastDownloadAt)}` : ""}
                        {o.emailError && !o.emailSentAt ? <span className="text-rose-700"> · {o.emailError}</span> : o.emailSentAt ? ` · mail accepted ${when(o.emailSentAt)}` : ""}
                      </p>
                    ) : o.failureReason && <p className="text-xs text-rose-700">Reason: {o.failureReason}</p>}
                    <div className="flex flex-wrap gap-2">
                      {o.status !== "PAID" && <Button size="sm" variant="outline" disabled={working} onClick={() => check(o)}><RefreshCw className="h-4 w-4" aria-hidden /> Check with gateway</Button>}
                      {o.status === "PAID" && !o.blocked && (
                        <>
                          <Button size="sm" disabled={working} onClick={() => setSending(o)}><Send className="h-4 w-4" aria-hidden /> Send mail…</Button>
                          {!o.emailSentAt && <Button size="sm" variant="outline" disabled={working} onClick={() => retryMail(o)}>Retry now</Button>}
                          <Button size="sm" variant="outline" disabled={working} onClick={() => copyLink(o)}><Copy className="h-4 w-4" aria-hidden /> Copy link</Button>
                        </>
                      )}
                      <Button size="sm" variant="ghost" onClick={() => setDetails(o)}><Eye className="h-4 w-4" aria-hidden /> Details</Button>
                      {o.status === "PAID" && <Button size="sm" variant="ghost" disabled={working} onClick={() => toggleAccess(o)}>{o.blocked ? <><ShieldCheck className="h-4 w-4" aria-hidden /> Turn downloads on</> : <><ShieldOff className="h-4 w-4" aria-hidden /> Turn downloads off</>}</Button>}
                      <Button size="sm" variant="ghost" className="ml-auto !text-rose-700 hover:!bg-rose-50" disabled={working} onClick={() => remove(o)}><Trash2 className="h-4 w-4" aria-hidden /> Delete</Button>
                    </div>
                  </div>
                </div>
              </Card>
            );
          })}
          <div className="flex items-center justify-between text-sm">
            <Button variant="outline" size="sm" disabled={data.page <= 1} onClick={() => setQuery((s) => ({ ...s, page: s.page - 1 }))}>Previous</Button>
            <span className={MUTED}>Page {data.page} of {data.pages}</span>
            <Button variant="outline" size="sm" disabled={data.page >= data.pages} onClick={() => setQuery((s) => ({ ...s, page: s.page + 1 }))}>Next</Button>
          </div>
        </>
      )}
    </div>
  );
}
