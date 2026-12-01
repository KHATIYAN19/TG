/* How an email's state is shown, the same in the list, on its page and on an order. */
import { dateTime, Badge } from "../ui/index.jsx";

export const MAIL_STATUS = {
  waiting: ["Waiting to send", "blue"],
  sending: ["Sending now", "blue"],
  retrying: ["Retrying", "amber"],
  sent: ["Sent", "green"],
  failed: ["Failed", "red"],
  stopped: ["Stopped", "gray"],
  replaced: ["Replaced", "gray"],
};

export const MailBadge = ({ email }) => {
  const [text, tone] = MAIL_STATUS[email.status] || [email.status, "gray"];
  return (
    <span className="inline-flex flex-wrap gap-1">
      <Badge tone={tone}>{text}</Badge>
      {email.handled && <Badge tone="gray">Handled</Badge>}
    </span>
  );
};

/* "2 of 6 tries · 1 failed". One that is never retried says only how often it was tried. */
export const triesText = (e) => {
  const of = Math.max(e.maxTries, e.tries);
  return `${e.tries}${of > 1 ? ` of ${of}` : ""} tr${of === 1 ? "y" : "ies"}${e.failedTries ? ` · ${e.failedTries} failed` : ""}`;
};

/* Still moving: the page keeps looking. */
export const isMoving = (e) => ["waiting", "sending"].includes(e.status);

export const nextText = (e) => (e.status === "retrying" && e.nextAttemptAt ? `Next try about ${dateTime(e.nextAttemptAt)}` : "");

export const sizeText = (bytes) => (bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);
