import { useCallback, useEffect, useState } from "react";
import toast from "react-hot-toast";
import { CheckCircle2, Mail, MailWarning, RefreshCw, Send, XCircle } from "lucide-react";

import { caseFilesAdminHttp as api, errMsg } from "../arena/api";
import { Badge, Button, Card, Field, Spinner, cx, inputClass } from "../arena/ui";
import { LoadError, MUTED, Stat, plural, useConfirm, when } from "./caseAdmin/ui.jsx";

const Row = ({ k, children }) => (
  <p className="flex flex-wrap justify-between gap-x-4 gap-y-0.5 border-b border-stone-100 py-2 text-sm"><span className={MUTED}>{k}</span><span className="break-all text-right font-medium text-stone-900">{children}</span></p>
);

/* Is the email set up, does it work, and which buyers are still waiting for theirs. */
export default function AdminCaseMail({ go }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [to, setTo] = useState("");
  const [busy, setBusy] = useState("");
  const ask = useConfirm();

  const load = useCallback(() => {
    setError("");
    return api.get("/mail").then(({ data: r }) => setData(r.data)).catch((e) => setError(errMsg(e)));
  }, []);
  useEffect(() => { load(); }, [load]);

  if (error) return <LoadError message={error} retry={load} />;
  if (!data) return <Spinner />;

  const ses = data.providers.ses;
  const used = data.provider === "auto" ? null : data.providers[data.provider];

  const test = async (event) => {
    event.preventDefault();
    setBusy("test");
    try {
      const { data: r } = await api.post("/mail/test", { to });
      toast.success(`Test email accepted by ${r.data.provider || "the provider"}. Check the inbox and the spam folder.`, { duration: 7000 });
      load();
    } catch (e) {
      toast.error(errMsg(e), { duration: 10000 });
    }
    setBusy("");
  };

  const retryAll = async () => {
    const yes = await ask({ title: `Send ${plural(data.stuck.length, "waiting email")} now?`, confirmLabel: "Send them now", body: <p>Every paid order whose email has not arrived is tried again straight away, up to 25 at a time. Buyers who already have their email are not mailed again.</p> });
    if (!yes) return;
    setBusy("retry");
    try {
      const { data: r } = await api.post("/mail/retry-stuck");
      if (r.data.failed) toast.error(`${r.data.sent} sent, ${r.data.failed} failed${r.data.error ? `: ${r.data.error}` : ""}`, { duration: 10000 });
      else toast.success(`${plural(r.data.sent, "email")} sent`);
      load();
    } catch (e) {
      toast.error(errMsg(e));
    }
    setBusy("");
  };

  return (
    <div className="space-y-5">
      {ask.dialog}
      <div className="grid gap-3 sm:grid-cols-3">
        <Stat icon={Mail} label="Sent, last 24 hours" value={data.sentToday} tone="emerald" />
        <Stat icon={MailWarning} label="Not delivered" value={data.stuck.length} tone={data.stuck.length ? "rose" : "stone"} hint={data.failing ? `${data.failing} with an error` : "none failing"} />
        <Stat icon={Send} label="Sent by this server" value={ses.configured ? data.stats.ses.sent : "-"} hint={ses.configured ? `${data.stats.ses.failed} failed since it started` : "SES is not set up"} />
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card className="p-5">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-stone-900">How mail is sent</h2>
            {ses.configured ? <Badge tone="emerald"><CheckCircle2 className="h-3.5 w-3.5" aria-hidden /> SES ready</Badge> : <Badge tone="rose"><XCircle className="h-3.5 w-3.5" aria-hidden /> SES not set up</Badge>}
          </div>
          <Row k="Provider">{data.provider === "auto" ? "Whatever the main mail page selects" : <>Amazon {data.provider === "ses" ? "SES" : data.provider}{used && !used.configured ? " (not configured)" : ""}</>}</Row>
          <Row k="From">{data.from}</Row>
          <Row k="Replies go to">{data.replyTo}</Row>
          <Row k="Links in emails use">{data.siteUrl}</Row>
          <Row k="SES region">{ses.region || "not set"}</Row>
          <Row k="If a send fails">Tried again at once (3 tries), then every few minutes for about 4 hours</Row>
          {!ses.configured && <p role="alert" className="mt-3 rounded-xl bg-rose-50 p-3 text-sm text-rose-700">Missing on the server: {ses.missing.join(", ")}. Buyers won&apos;t get emails until these are set.</p>}
          {data.stats.ses.lastError && <p className="mt-3 rounded-xl bg-amber-50 p-3 text-xs text-amber-900">Last SES error ({when(data.stats.ses.lastErrorAt)}): {data.stats.ses.lastError}</p>}
          <p className={cx("mt-3 text-xs", MUTED)}>New Amazon SES accounts can only mail addresses they have verified (&ldquo;sandbox&rdquo;) until AWS approves production access. If a test works for your own address but buyers don&apos;t get mail, that is why.</p>
        </Card>

        <Card className="p-5">
          <h2 className="mb-1 text-base font-semibold text-stone-900">Send a test email</h2>
          <p className={cx("mb-3 text-sm", MUTED)}>A real case email with sample details, through the same route buyers&apos; emails use. It proves SES works and shows what buyers see.</p>
          <form onSubmit={test} className="space-y-3">
            <Field label="Send it to" htmlFor="test-to"><input id="test-to" type="email" required className={inputClass(false)} value={to} onChange={(e) => setTo(e.target.value)} placeholder="you@example.com" /></Field>
            <Button type="submit" loading={busy === "test"}><Send className="h-4 w-4" aria-hidden /> Send test email</Button>
          </form>
        </Card>
      </div>

      <Card className="p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-stone-900">Emails that haven&apos;t arrived</h2>
            <p className={cx("text-sm", MUTED)}>Paid orders where the email was never accepted by the provider.</p>
          </div>
          {data.stuck.length > 0 && <Button size="sm" loading={busy === "retry"} onClick={retryAll}><RefreshCw className="h-4 w-4" aria-hidden /> Send all now</Button>}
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
