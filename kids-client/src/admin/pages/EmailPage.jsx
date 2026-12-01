/* One email: every try and why it failed, what was in it, its order, and what can be done. */
import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowsClockwise, ClockCounterClockwise, DeviceMobile, Desktop, EnvelopeSimple, Eye, Files, PaperPlaneTilt, Receipt, StopCircle } from "@phosphor-icons/react";

import { PRODUCT } from "../../config/product.js";
import { rupees } from "../../lib/money.js";
import { humanize } from "../../lib/text.js";
import { ConfirmDialog, ErrorNote } from "../components/dialogs.jsx";
import { isMoving, MailBadge, nextText, sizeText, triesText } from "../emails/status.jsx";
import { adminApi } from "../lib/api.js";
import Alert from "../ui/Alert.jsx";
import Button from "../ui/Button.jsx";
import { Badge, dateTime, Facts, Menu, MenuItem, PageHeader, Panel, Spinner } from "../ui/index.jsx";

const OUTCOME = { sending: ["Sending", "blue"], sent: ["Accepted", "green"], failed: ["Failed", "red"], interrupted: ["Interrupted", "amber"] };
const timeOf = (d) => new Date(d).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "medium" });
const took = (ms) => (ms === null ? "" : ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`);

function Try({ attempt }) {
  const [text, tone] = OUTCOME[attempt.outcome] || [attempt.outcome, "gray"];
  return (
    <li className="relative border-l-2 border-line pb-5 pl-5 last:pb-0">
      <span aria-hidden="true" className={`absolute -left-[7px] top-1 h-3 w-3 rounded-full ${tone === "green" ? "bg-mint" : tone === "red" ? "bg-coral" : tone === "amber" ? "bg-sun" : "bg-sky"}`} />
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <strong>Try {attempt.n}</strong> <Badge tone={tone}>{text}</Badge>
        <span className="num text-[13px] text-muted">{timeOf(attempt.at)}{attempt.durationMs !== null && ` · took ${took(attempt.durationMs)}`}</span>
      </p>
      <p className="mt-0.5 text-[13px] text-muted">
        {attempt.trigger === "admin" ? `Asked for by ${attempt.by || "an admin"}` : "Automatic"}
        {attempt.provider && ` · through ${attempt.provider === "ses" ? "Amazon SES" : attempt.provider}`}
        {attempt.attached > 0 && ` · ${attempt.attached} file${attempt.attached === 1 ? "" : "s"} attached (${sizeText(attempt.attachedBytes)})`}
      </p>
      {attempt.note && <p className="mt-1 text-[13px] font-medium">{attempt.note}</p>}
      {attempt.problem && (
        <div className="mt-2 rounded-lg bg-danger-soft p-3">
          <p className="font-semibold text-danger">{attempt.problem.title}</p>
          <p className="mt-0.5 break-words font-mono text-xs">{attempt.error}{attempt.errorCode && ` (${attempt.errorCode})`}</p>
        </div>
      )}
      {attempt.messageId && <p className="mt-1 break-all text-xs text-muted">Message ID {attempt.messageId}</p>}
    </li>
  );
}

/* The message as the buyer got it, in a locked frame: nothing in it can run. */
function Preview({ html, secret, imported }) {
  const [phone, setPhone] = useState(true);
  if (!html) {
    return <p className="text-muted">{secret ? "This email carried a one-time code, so no copy of it is saved." : imported ? "This email is from before the email record, so no copy was kept." : "The email hasn't been written yet: it is built when it is first sent."}</p>;
  }
  return (
    <div className="space-y-3">
      <div role="group" aria-label="Preview width" className="flex gap-2">
        {[[true, "Phone", DeviceMobile], [false, "Computer", Desktop]].map(([id, label, Icon]) => (
          <Button key={label} type="button" size="sm" variant={phone === id ? "primary" : "outline"} aria-pressed={phone === id} onClick={() => setPhone(id)}><Icon size={14} aria-hidden="true" /> {label}</Button>
        ))}
      </div>
      <div className="rounded-lg border border-line bg-surface-2 p-2">
        <iframe title="Email preview" sandbox="" srcDoc={html} className={`mx-auto block h-[34rem] w-full rounded bg-surface ${phone ? "max-w-[390px]" : ""}`} />
      </div>
      <p className="text-[13px] text-muted">The buyer's private order link is hidden in this copy; the email they got has the working one.</p>
    </div>
  );
}

function OrderPanel({ order }) {
  return (
    <Panel icon={Receipt} title="Order" actions={<Button to={`/admin/orders/${order.orderId}`} size="sm" variant="outline">Open order</Button>}>
      <Facts rows={[
        ["Order ID", <span key="id" className="break-all">{order.orderId}</span>],
        ["Total", order.amountPaise ? rupees(order.amountPaise) : "Free"],
        ["Payment", <span key="p">{humanize(order.status)}{order.mode === "test" ? " (test)" : ""}</span>],
        ["Paid", order.paidAt && dateTime(order.paidAt)],
        ["Delivery", order.delivery && humanize(order.delivery)],
        ["Downloads", order.access !== "open" && humanize(order.access)],
        ["Buyer", order.customer.name],
        ["Email now", <span key="e" className="break-all">{order.customer.email}</span>],
        ["Mobile", order.customer.phone],
      ]} />
      <ul className="mt-4 space-y-3 border-t border-line pt-3">
        {order.items.map((item, i) => (
          <li key={`${item.title}-${i}`}>
            <p className="flex justify-between gap-3 font-semibold"><span className="min-w-0 break-words">{item.title}</span><span className="num shrink-0">{rupees(item.pricePaise * item.quantity)}</span></p>
            <p className="text-[13px] text-muted">{item.format === "digital" ? "Printable" : "Printed"} · Qty {item.quantity}{item.active < item.quantity ? ` · ${item.quantity - item.active} cancelled` : ""}</p>
            {item.files.map((f) => <p key={f.name} className="break-words text-[13px] text-muted">↳ {f.name} · {sizeText(f.size)} · downloaded {f.downloads}{f.limit ? ` of ${f.limit}` : ""} time{f.downloads === 1 && !f.limit ? "" : "s"}</p>)}
          </li>
        ))}
      </ul>
    </Panel>
  );
}

export default function EmailPage() {
  const { id } = useParams();
  const [email, setEmail] = useState(null);
  const [failure, setFailure] = useState(null);
  const [busy, setBusy] = useState("");
  const [confirm, setConfirm] = useState(null);

  const load = useCallback(() => adminApi.email(id).then((r) => { setEmail(r.email); setFailure(null); }, setFailure), [id]);
  useEffect(() => { setEmail(null); load(); window.scrollTo({ top: 0 }); }, [load]);
  useEffect(() => { document.title = `Email | ${PRODUCT.name} admin`; }, []);
  // Keeps looking while it is on its way, or about to be tried again.
  useEffect(() => {
    if (!email || !(isMoving(email) || email.status === "retrying")) return undefined;
    const timer = setTimeout(load, isMoving(email) ? 3000 : 15000);
    return () => clearTimeout(timer);
  }, [email, load]);

  if (!email) {
    return failure ? <div className="space-y-3"><ErrorNote error={failure} /><Button to="/admin/emails" variant="outline" size="sm">Back to emails</Button></div> : <Spinner full label="Loading the email" />;
  }

  const run = async (key, work) => {
    setBusy(key); setFailure(null);
    try {
      const r = await work();
      // Sending again makes a new email: the page moves to it.
      if (r.email.id !== id) window.history.replaceState(null, "", `/admin/emails/${r.email.id}`);
      setEmail(r.email);
    } catch (error) {
      setFailure(error);
      await adminApi.email(email.id).then((r) => setEmail(r.email), () => {});
      window.scrollTo({ top: 0, behavior: "smooth" });
    } finally {
      setBusy("");
    }
  };
  const { actions } = email;
  const send = (files) => {
    const work = () => run(`send-${files}`, () => adminApi.retryEmail(email.id, { files }));
    // Asked first when the buyer may already have it.
    const mayHaveIt = actions.again && email.status === "sent" ? "This email was already accepted by the mail service."
      : email.attempts[0]?.outcome === "interrupted" ? "The last try was cut off, so it may have arrived." : "";
    if (mayHaveIt) setConfirm({ text: `${mayHaveIt} Sending again can give ${email.to} a second copy.`, work });
    else work();
  };
  const sendable = actions.retry || actions.again;
  const primaryText = actions.retry ? (email.status === "retrying" ? "Retry now" : email.status === "waiting" ? "Send now" : "Retry") : "Send again";
  const goingTo = email.order && email.order.customer.email !== email.to ? email.order.customer.email : "";

  return (
    <div className="space-y-5">
      <PageHeader back="/admin/emails" backLabel="Emails" title={email.label} text={email.subject}
        badges={<><MailBadge email={email} />{email.isResend && <Badge tone="gray">Sent again</Badge>}</>}
        actions={<>
          {actions.stop && <Button type="button" variant="dangerOutline" busy={busy === "stop"} disabled={Boolean(busy)} onClick={() => run("stop", () => adminApi.stopEmail(email.id))}><StopCircle size={16} aria-hidden="true" /> Stop retrying</Button>}
          {actions.handle && <Button type="button" variant="outline" busy={busy === "handled"} disabled={Boolean(busy)} onClick={() => run("handled", () => adminApi.handleEmail(email.id, !email.handled))}>{email.handled ? "Needs attention again" : "Mark as handled"}</Button>}
          {sendable && <Button type="button" busy={busy === "send-same"} disabled={Boolean(busy)} onClick={() => send("same")}><PaperPlaneTilt size={16} weight="bold" aria-hidden="true" /> {primaryText}</Button>}
          {sendable && actions.withFiles && (
            <Menu label="Other ways to send" text="More">
              <MenuItem Icon={Files} onClick={() => send("attach")}>{primaryText} with attachments</MenuItem>
              <MenuItem Icon={EnvelopeSimple} onClick={() => send("links")}>{primaryText} without attachments</MenuItem>
            </Menu>
          )}
        </>} />

      {failure && <ErrorNote error={failure} />}
      {busy.startsWith("send") && <Alert tone="success">Sending… a large email can take a minute. You can leave this page.</Alert>}
      {goingTo && sendable && <Alert tone="success">The order's email address has changed. Sending now goes to <strong className="break-all">{goingTo}</strong>.</Alert>}

      {email.problem && email.status !== "sent" && (
        <div role="note" className="rounded-xl border border-coral/40 bg-danger-soft p-4">
          <p className="text-[15px] font-semibold text-danger">{email.problem.title}</p>
          <p className="mt-1"><strong>What to do:</strong> {email.problem.fix}</p>
          <p className="mt-2 break-words font-mono text-xs">{email.error}</p>
          {nextText(email) && <p className="mt-2 font-medium">{nextText(email)}. You don't need to do anything yet.</p>}
        </div>
      )}
      {!sendable && actions.why && <p className="rounded-xl bg-surface-2 p-3 text-muted">{actions.why}</p>}
      {email.handled && <p className="text-[13px] text-muted">Handled {dateTime(email.handled.at)}{email.handled.by && ` · ${email.handled.by}`}</p>}

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="min-w-0 space-y-4">
          <Panel icon={ClockCounterClockwise} title="Every try" text={triesText(email)}>
            {email.attempts.length > 0 ? <ol>{email.attempts.map((a) => <Try key={a.n} attempt={a} />)}</ol>
              : <p className="text-muted">{email.imported ? `This email is from before the email record. It was tried ${email.tries} time${email.tries === 1 ? "" : "s"}; the details of each try weren't kept.` : email.status === "replaced" ? "It was never sent: a newer email about this order took its place." : "No try yet."}</p>}
          </Panel>
          <Panel icon={Eye} title="What was in it"><Preview html={email.preview} secret={email.secret} imported={email.imported} /></Panel>
        </div>

        <div className="min-w-0 space-y-4">
          <Panel icon={EnvelopeSimple} title="Details">
            <Facts rows={[
              ["To", <span key="to" className="break-all">{email.to}</span>],
              ["From", <span key="from" className="break-all">{email.from}</span>],
              ["Replies go to", email.replyTo],
              ["Created", dateTime(email.createdAt)],
              ["Accepted", email.sentAt && dateTime(email.sentAt)],
              ["Asked for by", email.requestedBy],
              ["Tries", triesText(email)],
              ["Attachments wanted", email.category === "order" && (email.attachFiles ? "Yes" : "No")],
            ]} />
          </Panel>

          {email.files.length > 0 && (
            <Panel icon={Files} title={`Files (${email.files.length})`} text="As of the latest try">
              <ul className="space-y-2.5">
                {email.files.map((f) => (
                  <li key={f.name} className="flex items-start justify-between gap-3">
                    <span className="min-w-0 break-words">{f.name}<span className="block text-[13px] text-muted">{sizeText(f.size)}</span></span>
                    <Badge tone={f.attached ? "green" : "gray"}>{f.attached ? "Attached" : "Download link"}</Badge>
                  </li>
                ))}
              </ul>
            </Panel>
          )}

          {email.order && <OrderPanel order={email.order} />}
          {email.orderGone && <Alert>The order of this email no longer exists.</Alert>}

          {email.others.length > 0 && (
            <Panel icon={ArrowsClockwise} title={email.orderId ? "Other emails for this order" : "Other emails to this address"}>
              <ul className="space-y-3">
                {email.others.map((o) => (
                  <li key={o.id} className="flex items-start justify-between gap-3">
                    <Link to={`/admin/emails/${o.id}`} className="min-w-0"><span className="block font-semibold hover:text-primary">{o.label}</span><span className="block text-[13px] text-muted">{dateTime(o.createdAt)}</span></Link>
                    <MailBadge email={o} />
                  </li>
                ))}
              </ul>
            </Panel>
          )}
        </div>
      </div>

      {confirm && <ConfirmDialog title="Send it again?" text={confirm.text} confirmLabel="Send again" onConfirm={async () => { confirm.work(); }} onClose={() => setConfirm(null)} />}
    </div>
  );
}
