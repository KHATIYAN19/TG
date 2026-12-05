import { useCallback, useEffect, useState } from "react";
import { Helmet } from "react-helmet-async";
import { Link, useSearchParams } from "react-router-dom";
import toast from "react-hot-toast";
import { Truck, CreditCard, Download, ExternalLink, FolderSearch, HardDrive, Film, Star, LayoutDashboard, Library, Mail, Plus, Receipt, Tag, Trash2, Users } from "lucide-react";

import { caseFilesAdminHttp as api, errMsg } from "../arena/api";
import { Badge, Button, Card, EmptyState, Spinner, cx } from "../arena/ui";
import { useArenaChrome } from "../arena/chrome";
import { rupees } from "../caseFiles/content";
import AdminCaseEditor from "./AdminCaseEditor.jsx";
import AdminCaseOffer from "./AdminCaseOffer.jsx";
import AdminCaseOrders from "./AdminCaseOrders.jsx";
import AdminCaseDashboard from "./AdminCaseDashboard.jsx";
import AdminCaseCustomers from "./AdminCaseCustomers.jsx";
import AdminCaseMail from "./AdminCaseMail.jsx";
import AdminCaseReviews from "./AdminCaseReviews.jsx";
import AdminCaseVideos from "./AdminCaseVideos.jsx";
import AdminCaseStorage from "./AdminCaseStorage.jsx";
import AdminCaseShipping from "./AdminCaseShipping.jsx";
import { LoadError, MUTED, STATUS_TONE, plural, useConfirm } from "./caseAdmin/ui.jsx";

const TABS = [
  ["dashboard", "Overview", LayoutDashboard],
  ["orders", "Orders", Receipt],
  ["shipping", "Shipping", Truck],
  ["customers", "Buyers", Users],
  ["cases", "Cases", Library],
  ["videos", "Videos", Film],
  ["reviews", "Reviews", Star],
  ["mail", "Mail", Mail],
  ["storage", "Storage", HardDrive],
  ["pricing", "Price & offer", Tag],
  ["payments", "Payment gateway", CreditCard],
];

/* ------------------------------------------------------------------ cases */
function Cases() {
  const [cases, setCases] = useState(null);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(undefined); // undefined = list, null = new case, object = edit
  const [busy, setBusy] = useState(false);
  const [defaultPrice, setDefaultPrice] = useState(0); // pre-filled on new cases
  const ask = useConfirm();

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
    const yes = await ask({
      title: `Delete "${item.title}"?`,
      danger: true,
      confirmLabel: "Delete case",
      body: <p>The case page and its files are removed. A case people have bought can&apos;t be deleted: set it to Archived instead.</p>,
    });
    if (!yes) return;
    try {
      await api.delete(`/${item._id}`);
      toast.success("Deleted");
      load();
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  const download = async (item, file) => {
    try {
      const { data: r } = await api.get(`/${item._id}/files/${file._id}/download`);
      window.open(r.data.url, "_blank", "noopener");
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
      {ask.dialog}
      <div className="flex items-center justify-between">
        <p className={cx("text-sm", MUTED)}>{plural(cases.length, "case")} · {cases.filter((c) => c.status === "published").length} live in the shop</p>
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
            {item.files.map((file) => (
              <Button key={file._id} variant="outline" size="sm" onClick={() => download(item, file)}>
                <Download className="h-4 w-4" aria-hidden /> {file.kind === "solution" ? "Solution PDF" : "Case PDF"}
              </Button>
            ))}
            <Button variant="outline" size="sm" onClick={() => setEditing(item)}>Edit</Button>
            <Button variant="ghost" size="sm" className="!text-rose-700 hover:!bg-rose-50" onClick={() => remove(item)}><Trash2 className="h-4 w-4" aria-hidden /> Delete</Button>
          </div>
        </Card>
      ))}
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
  const tab = TABS.some(([id]) => id === params.get("tab")) ? params.get("tab") : "dashboard";

  /* go("orders", { q: "asha@example.com" }) from any page opens that tab with a search already filled in */
  const go = (id, extra = {}) => setParams({ tab: id, ...extra });

  return (
    <main className="min-h-screen-safe bg-[#f5f8f7] pt-[calc(var(--arena-nav-h,5rem)+0.5rem)]">
      <Helmet>
        <title>Target Trek Cases | Admin</title>
        <meta name="robots" content="noindex" />
      </Helmet>
      <div className="mx-auto max-w-6xl px-4 pb-16 pt-6 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <img src="/brand/target-trek-cases-mark.png" alt="" className="h-11 w-11 rounded-xl" />
            <div>
              <h1 className="text-2xl font-bold leading-tight text-stone-900">Target Trek Cases</h1>
              <p className={cx("text-sm", MUTED)}>Admin: sales, orders, buyers, mail, files, cases and payments.</p>
            </div>
          </div>
          <Link to="/cases" className="inline-flex items-center gap-1.5 rounded-xl bg-white px-3 py-2 text-sm font-semibold text-teal-800 ring-1 ring-inset ring-stone-200 hover:bg-teal-50">
            Open the shop <ExternalLink className="h-4 w-4" aria-hidden />
          </Link>
        </div>
        <nav className="-mx-1 mt-5 flex gap-1 overflow-x-auto border-b border-stone-200 px-1" aria-label="Target Trek Cases sections">
          {TABS.map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              aria-current={tab === id ? "page" : undefined}
              onClick={() => go(id)}
              className={cx(
                "-mb-px inline-flex shrink-0 items-center gap-2 border-b-2 px-3.5 py-2.5 text-sm font-semibold transition-colors",
                tab === id ? "border-teal-700 text-teal-800" : "border-transparent text-stone-500 hover:border-stone-300 hover:text-stone-800"
              )}
            >
              <Icon className="h-4 w-4" aria-hidden /> {label}
            </button>
          ))}
        </nav>
        <div className="mt-6">
          {tab === "orders" ? <AdminCaseOrders key={`${params.get("q") || ""}|${params.get("status") || ""}|${params.get("source") || ""}`} initialQuery={params.get("q") || ""} initialStatus={params.get("status") || ""} initialSource={params.get("source") || ""} />
            : tab === "shipping" ? <AdminCaseShipping initialOrder={params.get("order") || ""} />
            : tab === "customers" ? <AdminCaseCustomers go={go} />
            : tab === "mail" ? <AdminCaseMail go={go} />
            : tab === "reviews" ? <AdminCaseReviews />
            : tab === "videos" ? <AdminCaseVideos />
            : tab === "storage" ? <AdminCaseStorage />
            : tab === "pricing" ? <AdminCaseOffer />
            : tab === "payments" ? <Payments />
            : tab === "cases" ? <Cases />
            : <AdminCaseDashboard go={go} />}
        </div>
      </div>
    </main>
  );
}
