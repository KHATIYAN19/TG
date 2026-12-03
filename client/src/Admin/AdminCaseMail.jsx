import { useCallback, useEffect, useState } from "react";
import toast from "react-hot-toast";
import { CheckCircle2, Inbox, Mail, MailWarning, RefreshCw, Send, Settings2, XCircle } from "lucide-react";

import { caseFilesAdminHttp as api, errMsg } from "../arena/api";
import { Badge, Button, Card, Field, Spinner, cx, inputClass } from "../arena/ui";
import AdminCaseMailLog from "./AdminCaseMailLog.jsx";
import { Check, LoadError, MUTED, Stat, plural, useConfirm, when } from "./caseAdmin/ui.jsx";

const Row = ({ k, children }) => (
  <p className="flex flex-wrap justify-between gap-x-4 gap-y-0.5 border-b border-stone-100 py-2 text-sm"><span className={MUTED}>{k}</span><span className="break-all text-right font-medium text-stone-900">{children}</span></p>
);

/* ------------------------------------------------------------------ which service sends the mail */
function Service({ data, reload }) {
  const saved = data.source === "admin";
  const [provider, setProvider] = useState(saved ? data.provider : "");
  const [fallback, setFallback] = useState(Boolean(data.fallback));
  const [busy, setBusy] = useState(false);
  const dirty = provider !== (saved ? data.provider : "") || (provider && fallback !== Boolean(data.fallback));

  const save = async () => {
    setBusy(true);
    try {
      await api.put("/mail/settings", { provider, fallback });
      toast.success(provider ? `Case emails now go through ${data.services.find((s) => s.id === provider)?.label}${fallback ? ", with the others as backup" : ""}` : "Case emails follow the server's setting again");
      await reload();
    } catch (e) {
      toast.error(errMsg(e), { duration: 9000 });
    }
    setBusy(false);
  };

  return (
    <Card className="space-y-4 p-5">
      <div>
        <h2 className="text-base font-semibold text-stone-900">Which service sends the emails</h2>
        <p className={cx("text-sm", MUTED)}>Every case email (after a payment, a resend, a gift) leaves through the service you choose. A change applies within seconds, with no redeploy.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {data.services.map((s) => (
          <label key={s.id} className={cx("flex cursor-pointer items-start gap-3 rounded-xl border bg-white p-3.5 text-sm", provider === s.id ? "border-teal-600 bg-teal-50/50 ring-1 ring-teal-600" : "border-stone-200", !s.configured && "cursor-not-allowed opacity-60")}>
            <input type="radio" name="mail-service" className="mt-1 accent-teal-700" disabled={!s.configured} checked={provider === s.id} onChange={() => setProvider(s.id)} />
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center gap-2 font-semibold text-stone-900">{s.label} {s.configured ? <Badge tone="emerald">keys found</Badge> : <Badge tone="rose">no keys</Badge>}</span>
              {s.configured && s.from && <span className={cx("block break-all text-xs", MUTED)}>Sends as {s.from}</span>}
              {!s.configured && <span className="block text-xs text-rose-700">Add {s.missing.join(", ")} to the server to use it.</span>}
            </span>
          </label>
        ))}
        <label className={cx("flex cursor-pointer items-start gap-3 rounded-xl border bg-white p-3.5 text-sm", provider === "" ? "border-teal-600 bg-teal-50/50 ring-1 ring-teal-600" : "border-stone-200")}>
          <input type="radio" name="mail-service" className="mt-1 accent-teal-700" checked={provider === ""} onChange={() => setProvider("")} />
          <span><span className="font-semibold text-stone-900">Follow the server&apos;s setting</span><span className={cx("block text-xs", MUTED)}>Currently: {data.server ? data.services.find((s) => s.id === data.server)?.label || data.server : "the main mail page, with its failover"}.</span></span>
        </label>
      </div>
      {provider && (
        <Check checked={fallback} onChange={setFallback} hint="If the chosen service refuses an email, the other services that have keys are tried before the email is marked failed.">Use the other services as backup</Check>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button loading={busy} disabled={!dirty} onClick={save}>Save choice</Button>
        <p className={cx("text-xs", MUTED)}>Now sending through: <b className="text-stone-800">{data.provider === "auto" ? "the main mail page" : data.services.find((s) => s.id === data.provider)?.label || data.provider}</b>{data.fallback ? " (with backup)" : ""}</p>
      </div>
    </Card>
  );
}

/* ------------------------------------------------------------------ overview */
function Overview({ go, data, reload }) {
  const [to, setTo] = useState("");
  const [testWith, setTestWith] = useState("");
  const [retryWith, setRetryWith] = useState("");
  const [busy, setBusy] = useState("");
  const ask = useConfirm();

  const used = data.services.find((s) => s.id === data.provider);
  const sent = Object.values(data.stats).reduce((n, s) => n + (s.sent || 0), 0);
  const failedSends = Object.values(data.stats).reduce((n, s) => n + (s.failed || 0), 0);

  const test = async (event) => {
    event.preventDefault();
    setBusy("test");
    try {
      const { data: r } = await api.post("/mail/test", { to, provider: testWith });
      toast.success(`Test email accepted by ${r.data.provider || "the provider"}. Check the inbox and the spam folder.`, { duration: 7000 });
    } catch (e) {
      toast.error(errMsg(e), { duration: 10000 });
    }
    reload();
    setBusy("");
  };

  const retryAll = async () => {
    const yes = await ask({ title: `Send ${plural(data.stuck.length, "waiting email")} now?`, confirmLabel: "Send them now", body: <p>Every paid order whose email has not arrived is tried again straight away, with its PDFs attached, up to 25 at a time. Buyers who already have their email are not mailed again.</p> });
    if (!yes) return;
    setBusy("retry");
    try {
      const { data: r } = await api.post("/mail/retry-stuck", { provider: retryWith });
      if (r.data.failed) toast.error(`${r.data.sent} sent, ${r.data.failed} failed${r.data.error ? `: ${r.data.error}` : ""}`, { duration: 10000 });
      else toast.success(`${plural(r.data.sent, "email")} sent`);
    } catch (e) {
      toast.error(errMsg(e));
    }
    reload();
    setBusy("");
  };

  const serviceSelect = (value, set, id) => (
    <select id={id} className={inputClass(false)} value={value} onChange={(e) => set(e.target.value)}>
      <option value="">The chosen service</option>
      {data.services.map((s) => <option key={s.id} value={s.id} disabled={!s.configured}>{s.label}{s.configured ? "" : " (no keys)"}</option>)}
    </select>
  );

  return (
    <div className="space-y-5">
      {ask.dialog}
      <div className="grid gap-3 sm:grid-cols-3">
        <Stat icon={Mail} label="Sent, last 24 hours" value={data.sentToday} tone="emerald" />
        <Stat icon={MailWarning} label="Not delivered" value={data.stuck.length} tone={data.stuck.length ? "rose" : "stone"} hint={data.failing ? `${data.failing} with an error` : "none failing"} />
        <Stat icon={Send} label="Sent by this server" value={sent} hint={`${failedSends} refused since it started`} />
      </div>

      <Service key={`${data.provider}-${data.source}-${data.fallback}`} data={data} reload={reload} />

      <div className="grid gap-5 lg:grid-cols-2">
        <Card className="p-5">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-stone-900">How mail is sent</h2>
            {used ? (used.configured ? <Badge tone="emerald"><CheckCircle2 className="h-3.5 w-3.5" aria-hidden /> {used.label} ready</Badge> : <Badge tone="rose"><XCircle className="h-3.5 w-3.5" aria-hidden /> {used.label} not set up</Badge>) : null}
          </div>
          <Row k="Service">{used ? used.label : "Whatever the main mail page selects, with failover"}{data.fallback ? " + backup" : ""}</Row>
          <Row k="Chosen by">{data.source === "admin" ? "You (this page)" : "The server's CASES_MAIL_PROVIDER setting"}</Row>
          <Row k="From">{data.from}</Row>
          <Row k="Replies go to">{data.replyTo}</Row>
          <Row k="Links in emails use">{data.siteUrl}</Row>
          <Row k="PDFs">Attached to every email after a payment (up to 18 MB together; bigger ones go as a download link)</Row>
          <Row k="If a send fails">Tried again at once (3 tries), then every few minutes for about 4 hours</Row>
          {used && !used.configured && <p role="alert" className="mt-3 rounded-xl bg-rose-50 p-3 text-sm text-rose-700">Missing on the server: {used.missing.join(", ")}. Buyers won&apos;t get emails until these are set, or another service is chosen.</p>}
          {Object.entries(data.stats).filter(([, s]) => s?.lastError).map(([id, s]) => <p key={id} className="mt-3 rounded-xl bg-amber-50 p-3 text-xs text-amber-900">Last {id} error ({when(s.lastErrorAt)}): {s.lastError}</p>)}
          <p className={cx("mt-3 text-xs", MUTED)}>New Amazon SES accounts can only mail addresses they have verified (&ldquo;sandbox&rdquo;) until AWS approves production access. If a test works for your own address but buyers don&apos;t get mail, that is why.</p>
        </Card>

        <Card className="p-5">
          <h2 className="mb-1 text-base font-semibold text-stone-900">Send a test email</h2>
          <p className={cx("mb-3 text-sm", MUTED)}>A real case email with sample details. Pick a service to prove it works, or leave it on the chosen one.</p>
          <form onSubmit={test} className="space-y-3">
            <Field label="Send it to" htmlFor="test-to"><input id="test-to" type="email" required className={inputClass(false)} value={to} onChange={(e) => setTo(e.target.value)} placeholder="you@example.com" /></Field>
            <Field label="Through" htmlFor="test-with">{serviceSelect(testWith, setTestWith, "test-with")}</Field>
            <Button type="submit" loading={busy === "test"}><Send className="h-4 w-4" aria-hidden /> Send test email</Button>
          </form>
        </Card>
      </div>

      <Card className="p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-stone-900">Emails that haven&apos;t arrived</h2>
            <p className={cx("text-sm", MUTED)}>Paid orders where the email was never accepted by a service.</p>
          </div>
          {data.stuck.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <div className="w-48">{serviceSelect(retryWith, setRetryWith, "retry-with")}</div>
              <Button size="sm" loading={busy === "retry"} onClick={retryAll}><RefreshCw className="h-4 w-4" aria-hidden /> Send all now</Button>
            </div>
          )}
        </div>
        {!data.stuck.length ? <p className="rounded-xl bg-emerald-50 px-3 py-3 text-sm font-medium text-emerald-800">Every paid order has its email.</p> : (
          <ul className="divide-y divide-stone-100">
            {data.stuck.map((o) => (
              <li key={o.orderId} className="flex flex-wrap items-start justify-between gap-3 py-3 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-stone-900">{o.titles.join(" + ")}</p>
                  <p className={cx("break-all text-xs", MUTED)}>{o.buyer?.name} · {o.buyer?.email} · {when(o.createdAt)}</p>
                  {o.error ? <p className="mt-1 text-xs font-medium text-rose-700">Try {o.attempts}: {o.error}{o.nextTryAt ? ` · next automatic try ${when(o.nextTryAt)}` : ""}</p> : <p className="mt-1 text-xs text-amber-700">Waiting for its first try.</p>}
                </div>
                <Button size="sm" variant="outline" onClick={() => go("orders", { q: o.orderId })}>Open order</Button>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

/* ------------------------------------------------------------------ page */
const SECTIONS = [["log", "Mail log", Inbox], ["setup", "Service & health", Settings2]];

export default function AdminCaseMail({ go }) {
  const [section, setSection] = useState("log");
  const [data, setData] = useState(null);
  const [error, setError] = useState("");

  const load = useCallback(() => {
    setError("");
    return Promise.all([api.get("/mail"), api.get("/mail/settings")])
      .then(([{ data: a }, { data: b }]) => setData({ ...a.data, server: b.data.server }))
      .catch((e) => setError(errMsg(e)));
  }, []);
  useEffect(() => { load(); }, [load]);

  if (error) return <LoadError message={error} retry={load} />;
  if (!data) return <Spinner />;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl bg-stone-100 p-1" role="tablist" aria-label="Mail sections">
          {SECTIONS.map(([id, label, Icon]) => (
            <button key={id} type="button" role="tab" aria-selected={section === id} onClick={() => setSection(id)}
              className={cx("inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-semibold", section === id ? "bg-white text-teal-800 shadow-sm" : "text-stone-600 hover:text-stone-900")}>
              <Icon className="h-4 w-4" aria-hidden /> {label}
              {id === "log" && data.stuck.length > 0 && <Badge tone="rose">{data.stuck.length}</Badge>}
            </button>
          ))}
        </div>
        <p className={cx("text-sm", MUTED)}>Sending through <b className="text-stone-800">{data.services.find((s) => s.id === data.provider)?.label || "the main mail page"}</b></p>
      </div>
      {section === "log" ? <AdminCaseMailLog go={go} services={data.services} /> : <Overview go={go} data={data} reload={load} />}
    </div>
  );
}
