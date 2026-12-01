/* On an order's page: every email about it, newest first, each opening its full record. */
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { EnvelopeSimple } from "@phosphor-icons/react";

import { adminApi } from "../lib/api.js";
import Button from "../ui/Button.jsx";
import { dateTime, Panel } from "../ui/index.jsx";
import { MailBadge, nextText, triesText } from "./status.jsx";

/* `current` changes whenever the order's email does, which is when the list is read again. */
export default function OrderEmails({ orderId, current, busy, onSend }) {
  const [emails, setEmails] = useState(null);
  useEffect(() => {
    let alive = true;
    const read = () => adminApi.emails({ orderId, limit: 20 }).then((r) => alive && setEmails(r.emails), () => alive && setEmails([]));
    read();
    // A send takes a moment after the button is pressed.
    const again = setTimeout(read, 4000);
    return () => { alive = false; clearTimeout(again); };
  }, [orderId, current.status, current.attempts, current.sentAt]);

  return (
    <Panel icon={EnvelopeSimple} title="Emails" actions={<Button type="button" size="sm" variant="outline" busy={busy} onClick={onSend}>{current.status === "sent" ? "Send again" : "Send email"}</Button>}>
      {emails === null ? <p className="text-muted">Loading…</p> : emails.length === 0 ? (
        <p className="text-muted">{current.status === "off" ? "No email was sent (switched off)." : "No email yet."}</p>
      ) : (
        <ul className="space-y-3">
          {emails.map((e) => (
            <li key={e.id}>
              <Link to={`/admin/emails/${e.id}`} className="group block">
                <span className="flex items-start justify-between gap-3"><span className="min-w-0 font-semibold group-hover:text-primary">{e.label}</span><MailBadge email={e} /></span>
                <span className="block text-[13px] text-muted">{dateTime(e.sentAt || e.createdAt)} · {triesText(e)}</span>
                {e.problem && e.status !== "sent" && <span className="block text-[13px] font-medium text-danger">{e.problem.title}</span>}
                {e.note && <span className="block text-[13px] text-muted">{e.note}</span>}
                {nextText(e) && <span className="block text-[13px] text-muted">{nextText(e)}</span>}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
