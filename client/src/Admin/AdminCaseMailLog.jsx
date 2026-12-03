import { useCallback, useEffect, useState } from "react";
import toast from "react-hot-toast";
import { ChevronDown, ChevronRight, Paperclip, RefreshCw, RotateCcw, Search, Send, Trash2, Undo2 } from "lucide-react";

import { caseFilesAdminHttp as api, errMsg } from "../arena/api";
import { Badge, Button, Card, EmptyState, Spinner, cx, inputClass } from "../arena/ui";
import { LoadError, MUTED, plural, useConfirm, when } from "./caseAdmin/ui.jsx";

const STATUS_TONE = { sent: "emerald", failed: "rose", retrying: "amber", sending: "slate" };
const STATUS_NAME = { sent: "Sent", failed: "Failed", retrying: "Will retry", sending: "Sending…" };
const KIND_NAME = { auto: "After payment", admin: "Sent by admin", gift: "Gift", test: "Test", retry: "Retry" };
const FILTERS = [["", "All"], ["sent", "Sent"], ["failed", "Failed"], ["retrying", "Will retry"]];

/* Every attempt, with the service that made it and what it answered. */
function Attempts({ mail }) {
  return (
    <ol className="space-y-1.5">
      {mail.attempts.map((a, i) => (
        <li key={i} className="flex flex-wrap items-start gap-x-3 gap-y-0.5 text-xs">
          <span className={cx("w-36 shrink-0", MUTED)}>{when(a.at)}</span>
          <Badge tone={a.ok ? "emerald" : "rose"}>{a.ok ? "accepted" : "refused"}</Badge>
          <span className="font-medium text-stone-800">{a.provider || "platform"}</span>
          {a.ms != null && <span className={MUTED}>{a.ms} ms</span>}
          {a.error && <span className="min-w-0 flex-1 break-words font-medium text-rose-700">{a.error}</span>}
          {a.messageId && <code className={cx("break-all", MUTED)}>{a.messageId}</code>}
        </li>
      ))}
      {!mail.attempts.length && <li className={cx("text-xs", MUTED)}>No attempt was recorded.</li>}
    </ol>
  );
}

function Retry({ mail, services, done }) {
  const [provider, setProvider] = useState("");
  const [attach, setAttach] = useState(true);
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try {
      const { data } = await api.post(`/mail/log/${mail.id}/retry`, { provider, attachFiles: attach });
      toast.success(`Sent through ${data.data.provider || "the mail service"}${data.data.attached?.length ? ` with ${plural(data.data.attached.length, "PDF")}` : ""}`);
      done();
    } catch (e) {
      toast.error(errMsg(e), { duration: 10000 });
      done();
    }
    setBusy(false);
  };
  return (
    <div className="flex flex-wrap items-end gap-3 rounded-xl bg-stone-50 p-3">
      <label className="text-xs font-medium text-stone-700">
        Try again through
        <select className={cx(inputClass(false), "mt-1 !min-h-0 py-2")} value={provider} onChange={(e) => setProvider(e.target.value)}>
          <option value="">The usual service</option>
          {services.map((s) => <option key={s.id} value={s.id} disabled={!s.configured}>{s.label}{s.configured ? "" : " (no keys)"}</option>)}
        </select>
      </label>
      <label className="flex items-center gap-2 pb-2 text-xs font-medium text-stone-700">
        <input type="checkbox" className="h-4 w-4 accent-teal-700" checked={attach} onChange={(e) => setAttach(e.target.checked)} /> Attach the PDFs
      </label>
      <Button size="sm" loading={busy} onClick={go}><Send className="h-4 w-4" aria-hidden /> Send again</Button>
    </div>
  );
}

export default function AdminCaseMailLog({ go, services }) {
  const [status, setStatus] = useState("");
  const [trash, setTrash] = useState(false);
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState("");
  const [picked, setPicked] = useState([]);
  const [busy, setBusy] = useState(false);
  const ask = useConfirm();

  const load = useCallback(() => {
    setError("");
    const params = { page, ...(status ? { status } : {}), ...(query ? { q: query } : {}), ...(trash ? { trash: 1 } : {}) };
    return api.get("/mail/log", { params }).then(({ data: r }) => { setData(r.data); setPicked([]); }).catch((e) => setError(errMsg(e)));
  }, [page, status, query, trash]);
  useEffect(() => { load(); }, [load]);

  const bulk = async (action, ids, confirm = "") => {
    setBusy(true);
    try {
      await api.post("/mail/log/bulk", { action, ids, confirm });
      toast.success(action === "delete" ? "Moved to the bin" : action === "restore" ? "Restored" : "Deleted for good");
      await load();
    } catch (e) {
      toast.error(errMsg(e));
    }
    setBusy(false);
  };

  const remove = async (mails) => {
    const yes = await ask({ title: `Delete ${plural(mails.length, "email record")}?`, confirmLabel: "Move to the bin", body: <p>They disappear from this list but can be restored from the bin. The emails themselves, already sent, are not affected.</p> });
    if (yes) bulk("delete", mails.map((m) => m.id));
  };
  const purge = async (mails, all = false) => {
    const yes = await ask({
      title: all ? "Empty the bin for good?" : `Permanently delete ${plural(mails.length, "email record")}?`,
      danger: true, confirmLabel: "Delete permanently", typeToConfirm: "DELETE",
      body: <p>{all ? "Every record in the bin is erased." : "The record, with every attempt and error, is erased."} Orders and buyers are not touched, and nothing is un-sent.</p>,
    });
    if (yes) bulk(all ? "empty-bin" : "purge", mails.map((m) => m.id), "DELETE");
  };

  if (error) return <LoadError message={error} retry={load} />;
  if (!data) return <Spinner />;

  const rows = data.mails;
  const all = rows.length > 0 && picked.length === rows.length;
  const chosen = rows.filter((m) => picked.includes(m.id));
  const counts = data.counts;

  return (
    <div className="space-y-4">
      {ask.dialog}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Filter emails">
          {FILTERS.map(([id, label]) => (
            <button key={id || "all"} type="button" role="tab" aria-selected={!trash && status === id} onClick={() => { setTrash(false); setStatus(id); setPage(1); }}
              className={cx("rounded-full px-3 py-1.5 text-sm font-semibold ring-1 ring-inset", !trash && status === id ? "bg-teal-700 text-white ring-teal-700" : "bg-white text-stone-700 ring-stone-300 hover:bg-teal-50")}>
              {label}{id && counts[id] ? ` · ${counts[id]}` : ""}
            </button>
          ))}
          <button type="button" role="tab" aria-selected={trash} onClick={() => { setTrash(true); setStatus(""); setPage(1); }}
            className={cx("inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-semibold ring-1 ring-inset", trash ? "bg-stone-800 text-white ring-stone-800" : "bg-white text-stone-700 ring-stone-300 hover:bg-stone-50")}>
            <Trash2 className="h-3.5 w-3.5" aria-hidden /> Bin{data.trashed ? ` · ${data.trashed}` : ""}
          </button>
        </div>
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); setQuery(q.trim()); setPage(1); }}>
          <input className={cx(inputClass(false), "!min-h-0 w-56 py-2")} placeholder="Email, order or subject" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search emails" />
          <Button type="submit" size="sm" variant="outline"><Search className="h-4 w-4" aria-hidden /> Search</Button>
          <Button type="button" size="sm" variant="ghost" onClick={load} aria-label="Refresh"><RefreshCw className="h-4 w-4" aria-hidden /></Button>
        </form>
      </div>

      {picked.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl bg-teal-50 p-2.5 text-sm">
          <b className="px-1">{picked.length} selected</b>
          {trash ? <Button size="sm" variant="outline" loading={busy} onClick={() => bulk("restore", picked)}><Undo2 className="h-4 w-4" aria-hidden /> Restore</Button>
            : <Button size="sm" variant="outline" loading={busy} onClick={() => remove(chosen)}><Trash2 className="h-4 w-4" aria-hidden /> Delete</Button>}
          <Button size="sm" variant="ghost" className="!text-rose-700 hover:!bg-rose-50" onClick={() => purge(chosen)}>Delete permanently</Button>
        </div>
      )}
      {trash && data.trashed > 0 && picked.length === 0 && (
        <div className="flex justify-end"><Button size="sm" variant="ghost" className="!text-rose-700 hover:!bg-rose-50" onClick={() => purge([], true)}>Empty the bin</Button></div>
      )}

      {!rows.length ? (
        <EmptyState title={trash ? "The bin is empty" : query || status ? "No email matches" : "No email has been sent yet"}>
          {trash ? "Deleted records wait here until you restore or erase them." : "Every email the shop sends, after a payment or by an admin, is listed here with what happened to it."}
        </EmptyState>
      ) : (
        <Card className="overflow-hidden">
          <div className="flex items-center gap-3 border-b border-stone-100 px-3 py-2 text-xs font-semibold uppercase tracking-wide text-stone-500">
            <input type="checkbox" className="h-4 w-4 accent-teal-700" checked={all} onChange={(e) => setPicked(e.target.checked ? rows.map((m) => m.id) : [])} aria-label="Select all on this page" />
            {plural(data.total, "email")}
          </div>
          <ul className="divide-y divide-stone-100">
            {rows.map((m) => {
              const isOpen = open === m.id;
              return (
                <li key={m.id} className="px-3 py-3">
                  <div className="flex items-start gap-3">
                    <input type="checkbox" className="mt-1 h-4 w-4 accent-teal-700" checked={picked.includes(m.id)} onChange={(e) => setPicked((p) => (e.target.checked ? [...p, m.id] : p.filter((x) => x !== m.id)))} aria-label={`Select email to ${m.to}`} />
                    <button type="button" className="flex min-w-0 flex-1 items-start gap-2 text-left" onClick={() => setOpen(isOpen ? "" : m.id)} aria-expanded={isOpen}>
                      {isOpen ? <ChevronDown className="mt-0.5 h-4 w-4 shrink-0 text-stone-400" aria-hidden /> : <ChevronRight className="mt-0.5 h-4 w-4 shrink-0 text-stone-400" aria-hidden />}
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-2">
                          <Badge tone={STATUS_TONE[m.status]}>{STATUS_NAME[m.status]}</Badge>
                          <span className="break-all text-sm font-medium text-stone-900">{m.to}</span>
                          <span className={cx("text-xs", MUTED)}>{KIND_NAME[m.kind] || m.kind}</span>
                          {m.attached.length > 0 && <span className="inline-flex items-center gap-1 text-xs text-emerald-700"><Paperclip className="h-3 w-3" aria-hidden />{m.attached.length}</span>}
                        </span>
                        <span className="mt-0.5 block truncate text-xs text-stone-600">{m.subject}</span>
                        <span className={cx("block text-xs", MUTED)}>
                          {when(m.createdAt)}{m.provider ? ` · ${m.provider}` : ""}{m.tries ? ` · ${plural(m.tries, "try", "tries")}` : ""}
                          {m.status !== "sent" && m.error ? <span className="font-medium text-rose-700"> · {m.error}</span> : null}
                        </span>
                      </span>
                    </button>
                  </div>
                  {isOpen && (
                    <div className="ml-11 mt-3 space-y-3">
                      <dl className="grid gap-x-6 gap-y-1 text-xs sm:grid-cols-2">
                        <div><dt className={MUTED}>Order</dt><dd className="font-medium">{m.orderId ? <button type="button" className="text-teal-800 underline" onClick={() => go("orders", { q: m.orderId })}>{m.orderId}</button> : "—"}</dd></div>
                        <div><dt className={MUTED}>Cases</dt><dd className="font-medium">{m.cases.join(" + ") || "—"}</dd></div>
                        <div><dt className={MUTED}>Attached</dt><dd className="break-words font-medium">{m.attached.join(", ") || "no PDFs"}{m.skipped ? <span className="block text-amber-700">{m.skipped}</span> : null}</dd></div>
                        <div><dt className={MUTED}>Provider message id</dt><dd className="break-all font-medium">{m.messageId || "—"}</dd></div>
                        {m.nextTryAt && <div><dt className={MUTED}>Next automatic try</dt><dd className="font-medium">{when(m.nextTryAt)}</dd></div>}
                        {m.by && <div><dt className={MUTED}>Sent by</dt><dd className="font-medium">{m.by}</dd></div>}
                      </dl>
                      <div><p className={cx("mb-1.5 text-xs font-semibold uppercase tracking-wide", MUTED)}>What happened</p><Attempts mail={m} /></div>
                      {!trash && m.kind !== "test" && m.orderId && <Retry mail={m} services={services} done={load} />}
                      <div className="flex flex-wrap gap-2">
                        {trash ? <Button size="sm" variant="outline" onClick={() => bulk("restore", [m.id])}><RotateCcw className="h-4 w-4" aria-hidden /> Restore</Button>
                          : <Button size="sm" variant="outline" onClick={() => remove([m])}><Trash2 className="h-4 w-4" aria-hidden /> Delete</Button>}
                        <Button size="sm" variant="ghost" className="!text-rose-700 hover:!bg-rose-50" onClick={() => purge([m])}>Delete permanently</Button>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      {data.pages > 1 && (
        <div className="flex items-center justify-center gap-3 text-sm">
          <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
          <span className={MUTED}>Page {data.page} of {data.pages}</span>
          <Button size="sm" variant="outline" disabled={page >= data.pages} onClick={() => setPage(page + 1)}>Next</Button>
        </div>
      )}
    </div>
  );
}
