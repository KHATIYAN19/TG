/* Every admin action on guidance sessions and hosts, as data for ActionDialog. */
import {
  ArrowCounterClockwise, CheckCircle, Copy, EyeSlash, SealCheck, Trash, TrashSimple, XCircle,
} from "@phosphor-icons/react";

import { adminSend } from "../../api/client.js";
import { fromLocalInput, humanize } from "../../lib/format.js";

const reason = (required) => ({
  name: "reason", label: required ? "Reason" : "Note", type: "textarea", required, minLength: required ? 3 : undefined,
  maxLength: 500, hint: "The host will see this.",
});

/* What makes sense for a session in each state. The server checks again. */
export const sessionActions = (s, { onDuplicated, onPurged } = {}) => {
  const path = `/guidance-sessions/${s.id}`;
  const title = <>Session: <b>{s.title}</b></>;
  const list = [];
  const add = (states, key, label, icon, action, danger = false) => {
    if (states) list.push({ key, label, icon, danger, action: { title: label, description: title, confirmLabel: label, danger, ...action } });
  };
  const is = (...states) => states.includes(s.state);
  const live = s.state !== "deleted";
  const post = (what, v) => adminSend("POST", `${path}/${what}`, v);

  add(is("pending_review", "draft", "rejected"), "approve", s.state === "pending_review" ? "Approve and publish" : "Publish", CheckCircle, {
    description: <>{title}. Check the details and open the meeting link before you publish.</>,
    // The revision is what the admin is looking at: if the host changed it since, this is refused.
    submit: () => post("approve", { revision: s.revision }),
    done: () => "Session published.",
  });
  add(is("pending_review", "expired"), "reject", "Reject", XCircle, {
    fields: [reason(true)], submit: (v) => post("reject", v), done: () => "Session rejected.",
  }, true);
  add(live && Boolean(s.meeting.url) && !s.meeting.verified, "verify", "Mark link as verified", SealCheck, {
    description: <>{title}. Use this only after you opened the link and it is correct: <b>{s.meeting.url}</b></>,
    submit: () => post("verify-meeting", { revision: s.revision }),
    done: () => "Meeting link marked as verified.",
  });
  add(is("published"), "unpublish", "Unpublish", EyeSlash, {
    description: <>{title}. It leaves public view and becomes a draft.</>,
    fields: [reason(false)], submit: (v) => post("unpublish", v), done: () => "Session unpublished.",
  });
  add(is("published", "pending_review", "expired"), "cancel", "Cancel session", XCircle, {
    description: <>{title}. A cancelled session cannot be brought back (it can be copied).</>,
    fields: [reason(true)], submit: (v) => post("cancel", v), done: () => "Session cancelled.",
  }, true);
  add(live && s.state !== "removed", "remove", "Remove (take down)", EyeSlash, {
    description: <>{title}. It leaves public view, and the host cannot edit, resubmit or delete it.</>,
    fields: [reason(true)], submit: (v) => post("remove", v), done: () => "Session removed.",
  }, true);
  add(is("removed"), "reinstate", "Reinstate", ArrowCounterClockwise, {
    description: <>{title}. It goes back to the host as a draft.</>,
    fields: [reason(false)], submit: (v) => post("reinstate", v), done: () => "Session reinstated as a draft.",
  });
  add(live, "duplicate", "Duplicate", Copy, {
    description: <>{title}. Creates a draft copy on a new date.</>,
    fields: [{ name: "startsAt", label: "New start (your local time)", type: "datetime", required: true }],
    submit: (v) => post("duplicate", { startsAt: fromLocalInput(v.startsAt) }),
    done: () => "Draft copy created.",
    after: onDuplicated ? (r) => onDuplicated(r.session) : undefined,
  });
  add(live, "delete", "Delete", Trash, {
    fields: [reason(false)], submit: (v) => adminSend("DELETE", path, v), done: () => "Session deleted.",
  }, true);
  add(is("deleted"), "restore", "Restore", ArrowCounterClockwise, {
    description: <>{title}. A published or waiting session comes back as a draft.</>,
    submit: () => post("restore", {}), done: () => "Session restored.",
  });
  add(is("deleted"), "purge", "Erase permanently", TrashSimple, {
    description: <>{title}. <b>This cannot be undone.</b></>,
    fields: [reason(true)], submit: (v) => adminSend("DELETE", `${path}/permanent`, v), done: () => "Session erased.",
    after: onPurged,
  }, true);
  return list;
};

export const canEditSession = (s) => !["deleted", "completed", "cancelled"].includes(s.state);

export const bulkSessionAction = (kind, ids, after) => ({
  title: `${humanize(kind)} ${ids.length} session${ids.length === 1 ? "" : "s"}`,
  confirmLabel: humanize(kind),
  danger: ["remove", "delete"].includes(kind),
  fields: kind === "restore" ? [] : [reason(kind === "remove")],
  submit: (v) => adminSend("POST", "/guidance-sessions/bulk", { action: kind, ids, ...v }),
  done: (r) => (r.failed ? `${r.succeeded} done, ${r.failed} failed: ${r.results.find((x) => !x.ok)?.message}` : `${r.succeeded} done.`),
  after,
});

/* "" = follow the platform setting */
const tri = (name, label, value, yes = "Yes", no = "No") => ({
  name, label, type: "select", required: false, initial: value === null ? "" : String(value),
  options: [["", "Follow platform setting"], ["true", yes], ["false", no]],
});
const fromTri = (v) => (v === "" ? null : v === "true");

export const hostAccessAction = (user, overrides) => ({
  title: "Hosting access",
  description: <>Rules for <b>{user.name}</b>. They apply only if the user's role allows hosting.</>,
  confirmLabel: "Save",
  fields: [
    tri("canCreate", "Creating and editing sessions", overrides.canCreate, "Allowed", "Turned off"),
    tri("requiresReview", "Needs admin review", overrides.requiresReview),
    tri("allowPaid", "May offer paid sessions", overrides.allowPaid),
    { name: "maxOpenSessions", label: "Open session limit", type: "number", min: 0, max: 500, initial: overrides.maxOpenSessions ?? "", hint: "Leave empty to follow the platform setting." },
    { name: "reason", label: "Reason", type: "textarea", maxLength: 300, hint: "Only admins can see this." },
  ],
  submit: (v) => adminSend("PUT", `/hosts/${user.id}/access`, {
    canCreate: fromTri(v.canCreate),
    requiresReview: fromTri(v.requiresReview),
    allowPaid: fromTri(v.allowPaid),
    maxOpenSessions: v.maxOpenSessions === "" ? null : Number(v.maxOpenSessions),
    reason: v.reason,
  }),
  done: () => "Hosting access saved.",
});

export const takeDownAction = (user) => ({
  title: "Remove all sessions from public",
  description: <>All waiting and upcoming published sessions of <b>{user.name}</b> are taken down at once.</>,
  confirmLabel: "Remove all",
  danger: true,
  fields: [
    reason(true),
    { name: "includeDrafts", label: "Also remove drafts and rejected sessions", type: "checkbox", initial: true },
    { name: "disableHosting", label: "Stop this user creating new sessions", type: "checkbox", initial: false },
    { name: "notify", label: "Email the host", type: "checkbox", initial: true },
  ],
  submit: (v) => adminSend("POST", `/hosts/${user.id}/take-down-sessions`, v),
  done: (r) => `${r.removed} session${r.removed === 1 ? "" : "s"} removed${r.hostingDisabled ? ", and hosting turned off" : ""}.`,
});
