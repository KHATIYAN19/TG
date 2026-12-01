import { useCallback, useEffect, useState } from "react";
import { Helmet } from "react-helmet-async";
import { Link, useSearchParams } from "react-router-dom";
import toast from "react-hot-toast";
import { Copy, ExternalLink, FolderSearch, Plus } from "lucide-react";

import { caseFilesAdminHttp as api, errMsg } from "../arena/api";
import { Badge, Button, Card, EmptyState, Spinner, cx, inputClass } from "../arena/ui";
import { useArenaChrome } from "../arena/chrome";
import { rupees } from "../caseFiles/content";
import AdminCaseEditor from "./AdminCaseEditor.jsx";
import AdminCaseOffer from "./AdminCaseOffer.jsx";

const TABS = [["cases", "Cases"], ["orders", "Orders"], ["pricing", "Price & offer"], ["payments", "Payment gateway"]];
const MUTED = "text-stone-500";
const STATUS_TONE = { published: "emerald", draft: "amber", archived: "slate", PAID: "emerald", PENDING: "amber", FAILED: "rose" };
const when = (d) => (d ? new Date(d).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "—");

function LoadError({ message, retry }) {
  return (
    <Card className="p-6 text-center">
      <p className="mb-3 text-sm text-rose-700">{message}</p>
      <Button variant="outline" onClick={retry}>Try again</Button>
    </Card>
  );
}

/* ------------------------------------------------------------------ cases */
function Cases() {
  const [cases, setCases] = useState(null);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(undefined); // undefined = list, null = new case, object = edit
  const [busy, setBusy] = useState(false);
  const [defaultPrice, setDefaultPrice] = useState(0); // pre-filled on new cases

  useEffect(() => {
    api.get("/settings").then(({ data }) => setDefaultPrice(data.data.defaultPricePaise)).catch(() => {});
  }, []);

  const load = useCallback(() => {
    setError("");
    return api.get("/").then(({ data }) => setCases(data.data)).catch((e) => setError(errMsg(e)));
  }, []);
  useEffect(() => { load(); }, [load]);

  if (editing !== undefined) {
    return (
      <AdminCaseEditor
        key={editing?._id || `new-${defaultPrice}`}
        item={editing}
        defaultPricePaise={defaultPrice}
        onClose={() => setEditing(undefined)}
        onSaved={() => { setEditing(undefined); load(); }}
      />
    );
  }
  if (error) return <LoadError message={error} retry={load} />;
  if (!cases) return <Spinner />;

  const addSamples = async () => {
    setBusy(true);
    try {
      const { data } = await api.post("/samples");
      toast.success(data.data.added ? `Added ${data.data.added} sample drafts` : "The samples are already here");
      await load();
    } catch (e) {
      toast.error(errMsg(e));
    }
    setBusy(false);
  };

  const remove = async (item) => {
    if (!window.confirm(`Delete "${item.title}"? This can't be undone.`)) return;
    try {
      await api.delete(`/${item._id}`);
      toast.success("Deleted");
      load();
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  if (!cases.length) {
    return (
      <EmptyState
        icon={FolderSearch}
        title="No cases yet"
        action={
          <div className="flex flex-wrap justify-center gap-3">
            <Button onClick={() => setEditing(null)}><Plus className="h-4 w-4" aria-hidden /> Add your first case</Button>
            <Button variant="outline" loading={busy} onClick={addSamples}>Add 3 sample drafts</Button>
          </div>
        }
      >
        The samples are made-up cases saved as hidden drafts, so you can see how a filled-in case looks.
      </EmptyState>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <Button onClick={() => setEditing(null)}><Plus className="h-4 w-4" aria-hidden /> New case</Button>
      </div>
      {cases.map((item) => (
        <Card key={item._id} className="flex flex-wrap items-center gap-4 p-4">
          {item.images?.[0] ? (
            <img src={item.images[0].url} alt="" className="h-16 w-16 rounded-lg object-cover" />
          ) : (
            <span className="h-16 w-16 rounded-lg" style={{ background: item.tone }} aria-hidden />
          )}
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-semibold text-stone-900">{item.title}</h2>
              <Badge tone={STATUS_TONE[item.status]}>{item.status}</Badge>
            </div>
            <p className={cx("text-sm", MUTED)}>
              {item.pricePaise ? rupees(item.pricePaise) : "No price"} · {item.files.length} PDF {item.files.length === 1 ? "file" : "files"} · {item.salesCount} sold
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {item.status === "published" && (
              <Link to={`/cases/${item.slug}`} className="inline-flex items-center gap-1.5 px-2 text-sm font-semibold text-teal-800">
                View <ExternalLink className="h-4 w-4" aria-hidden />
              </Link>
            )}
            <Button variant="outline" size="sm" onClick={() => setEditing(item)}>Edit</Button>
            <Button variant="ghost" size="sm" onClick={() => remove(item)}>Delete</Button>
          </div>
        </Card>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ orders */
function Orders() {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState({ q: "", status: "", page: 1 });
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState("");

  const load = useCallback(() => {
    setError("");
    return api.get("/orders", { params: query }).then(({ data: r }) => setData(r.data)).catch((e) => setError(errMsg(e)));
  }, [query]);
  useEffect(() => { load(); }, [load]);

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

  return (
    <div className="space-y-4">
      {data && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Card className="p-4"><p className={cx("text-sm", MUTED)}>Live sales</p><p className="text-2xl font-bold text-stone-900">{data.sales}</p></Card>
          <Card className="p-4"><p className={cx("text-sm", MUTED)}>Live revenue (before gateway fees)</p><p className="text-2xl font-bold text-stone-900">{rupees(data.revenuePaise)}</p></Card>
        </div>
      )}
      <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); setQuery((s) => ({ ...s, q: search, page: 1 })); }}>
        <div className="min-w-[12rem] flex-1">
          <input className={inputClass(false)} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name, email, phone, order ID or case" aria-label="Search orders" />
        </div>
        <div className="w-36">
        <select className={inputClass(false)} aria-label="Payment status" value={query.status} onChange={(e) => setQuery((s) => ({ ...s, status: e.target.value, page: 1 }))}>
          <option value="">All</option><option value="PAID">Paid</option><option value="PENDING">Pending</option><option value="FAILED">Failed</option>
        </select>
        </div>
        <Button type="submit" variant="outline">Search</Button>
      </form>

      {error ? <LoadError message={error} retry={load} /> : !data ? <Spinner /> : !data.orders.length ? (
        <EmptyState icon={FolderSearch} title="No orders found" />
      ) : (
        <>
          {data.orders.map((o) => (
            <Card key={o.orderId} className="space-y-3 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-semibold text-stone-900">{o.items.map((i) => i.title).join(" + ")} · {rupees(o.amountPaise)}</p>
                  {o.discountPaise > 0 && <p className="text-xs font-medium text-emerald-700">{o.items.length} cases, offer saved {rupees(o.discountPaise)}</p>}
                  <p className="break-words text-sm text-stone-700">{o.buyer?.name} · {o.buyer?.email} · {o.buyer?.phone}</p>
                  <p className={cx("break-all text-xs", MUTED)}>{o.orderId} · {o.gateway}{o.paymentId ? ` · ${o.paymentId}` : ""} · {when(o.createdAt)}</p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <Badge tone={STATUS_TONE[o.status]}>{o.status}</Badge>
                  {o.mode === "test" && <Badge>test</Badge>}
                  {o.blocked && <Badge tone="rose">downloads off</Badge>}
                </div>
              </div>
              {o.status === "PAID" ? (
                <p className={cx("text-xs", MUTED)}>
                  {o.downloadCount} downloads{o.lastDownloadAt ? `, last ${when(o.lastDownloadAt)}` : ""} · {o.emailError ? `Email failed (try ${o.emailAttempts}): ${o.emailError}` : o.emailSentAt ? `Email accepted${o.emailProvider ? ` by ${o.emailProvider}` : ""} ${when(o.emailSentAt)}` : "Email waiting"}
                </p>
              ) : o.failureReason && <p className="text-xs text-rose-700">Reason: {o.failureReason}</p>}
              <div className="flex flex-wrap gap-2">
                {o.status !== "PAID" && (
                  <Button size="sm" variant="outline" disabled={busy === o.orderId} onClick={() => act(o.orderId, async () => {
                    const { data: r } = await api.post(`/orders/${o.orderId}/check`);
                    toast(r.data.status === "PAID" ? "Payment found. Marked as paid." : "No successful payment at the gateway.");
                  })}>Check with gateway</Button>
                )}
                {o.status === "PAID" && !o.blocked && (
                  <>
                    <Button size="sm" variant="outline" disabled={busy === o.orderId} onClick={() => act(o.orderId, async () => { const { data: r } = await api.post(`/orders/${o.orderId}/resend`); toast.success(`Email accepted${r.data?.provider ? ` by ${r.data.provider}` : ""}. Check the inbox and spam folder.`); })}>Send email again</Button>
                    <Button size="sm" variant="outline" disabled={busy === o.orderId} onClick={() => copyLink(o)}><Copy className="h-4 w-4" aria-hidden /> Copy buyer link</Button>
                  </>
                )}
                {o.status === "PAID" && (
                  <Button size="sm" variant="ghost" disabled={busy === o.orderId} onClick={() => {
                    if (!o.blocked && !window.confirm("Turn off downloads for this order? This does not refund the money: do refunds in the gateway dashboard.")) return;
                    act(o.orderId, () => api.patch(`/orders/${o.orderId}/access`, { blocked: !o.blocked }));
                  }}>{o.blocked ? "Turn downloads on" : "Turn downloads off"}</Button>
                )}
              </div>
            </Card>
          ))}
          <div className="flex items-center justify-between text-sm">
            <Button variant="outline" size="sm" disabled={data.page <= 1} onClick={() => setQuery((s) => ({ ...s, page: s.page - 1 }))}>Previous</Button>
            <span className={MUTED}>Page {data.page} of {data.pages} · {data.total} orders</span>
            <Button variant="outline" size="sm" disabled={data.page >= data.pages} onClick={() => setQuery((s) => ({ ...s, page: s.page + 1 }))}>Next</Button>
          </div>
        </>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ payment gateway */
const GATEWAY_NAMES = { razorpay: "Razorpay", cashfree: "Cashfree" };

function Payments() {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState("");

  const load = useCallback(() => {
    setError("");
    return api.get("/settings").then(({ data: r }) => setData(r.data)).catch((e) => setError(errMsg(e)));
  }, []);
  useEffect(() => { load(); }, [load]);

  if (error) return <LoadError message={error} retry={load} />;
  if (!data) return <Spinner />;

  const choose = async (gateway) => {
    setSaving(gateway);
    try {
      const { data: r } = await api.put("/settings", { gateway });
      setData(r.data);
      toast.success(gateway ? `New orders now use ${GATEWAY_NAMES[gateway]}` : "Following the PAYMENT_GATEWAY setting again");
    } catch (e) {
      toast.error(errMsg(e));
    }
    setSaving("");
  };

  return (
    <div className="space-y-4">
      <p className={cx("text-sm", MUTED)}>Who takes payment for new orders. Orders already started stay with their own gateway.</p>
      <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
        <p className="text-sm text-stone-800">
          {data.saved ? (
            <>You have <b>overridden</b> the server&apos;s PAYMENT_GATEWAY setting ({GATEWAY_NAMES[data.fromEnv]}) with <b>{GATEWAY_NAMES[data.gateway]}</b>.</>
          ) : (
            <>Following the server&apos;s <b>PAYMENT_GATEWAY</b> setting: <b>{GATEWAY_NAMES[data.gateway]}</b>.</>
          )}
        </p>
        {data.saved && (
          <Button size="sm" variant="outline" disabled={Boolean(saving)} onClick={() => choose("")}>Follow PAYMENT_GATEWAY again</Button>
        )}
      </Card>
      {!data.ready && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{GATEWAY_NAMES[data.gateway]} has no keys on this server, so buyers can&apos;t pay.</p>}
      <div className="grid gap-4 sm:grid-cols-2">
        {data.options.map((o) => (
          <Card key={o.id} className={cx("space-y-3 p-5", data.gateway === o.id && "ring-2 ring-teal-700")}>
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-lg font-semibold text-stone-900">{GATEWAY_NAMES[o.id]}</h2>
              {data.gateway === o.id && <Badge tone="emerald">In use</Badge>}
            </div>
            <p className="text-sm text-stone-700">
              {o.configured ? <>Keys found: <b>{o.mode === "live" ? "LIVE (real money)" : "test mode"}</b></> : "Keys are not set on the server."}
            </p>
            <Button disabled={!o.configured || (data.gateway === o.id && data.saved)} loading={saving === o.id} onClick={() => choose(o.id)}>
              Use {GATEWAY_NAMES[o.id]}
            </Button>
            <div>
              <p className="text-xs font-medium text-stone-800">Webhook address</p>
              <code className="mt-1 block break-all rounded-lg bg-stone-100 p-2 text-xs">{data.webhookUrls[o.id]}</code>
              <p className={cx("mt-1 text-xs", MUTED)}>
                {o.id === "razorpay"
                  ? "Add this in the Razorpay dashboard with the events payment.captured and order.paid."
                  : "Sent to Cashfree with each order, so there's nothing to set up."}
              </p>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ page */
export default function AdminCaseFiles() {
  useArenaChrome();
  const [params, setParams] = useSearchParams();
  const tab = TABS.some(([id]) => id === params.get("tab")) ? params.get("tab") : "cases";

  return (
    <main className="min-h-screen-safe bg-[#f5f8f7] pt-[calc(var(--arena-nav-h,5rem)+0.5rem)]">
      <Helmet>
        <title>Target Trek Cases | Admin</title>
        <meta name="robots" content="noindex" />
      </Helmet>
      <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-stone-900">Target Trek Cases</h1>
            <p className={cx("text-sm", MUTED)}>Printable murder mysteries: cases, prices, files and orders.</p>
          </div>
          <Link to="/cases" className="inline-flex items-center gap-1.5 text-sm font-semibold text-teal-800">
            Open the shop <ExternalLink className="h-4 w-4" aria-hidden />
          </Link>
        </div>
        <nav className="my-5 flex flex-wrap gap-2" aria-label="Target Trek Cases sections">
          {TABS.map(([id, label]) => (
            <Button key={id} size="sm" variant={tab === id ? "primary" : "outline"} aria-current={tab === id ? "page" : undefined} onClick={() => setParams(id === "cases" ? {} : { tab: id })}>
              {label}
            </Button>
          ))}
        </nav>
        {tab === "orders" ? <Orders /> : tab === "pricing" ? <AdminCaseOffer /> : tab === "payments" ? <Payments /> : <Cases />}
      </div>
    </main>
  );
}
