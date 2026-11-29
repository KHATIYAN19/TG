import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Plus, Trash } from "@phosphor-icons/react";

import { adminGet, adminSend } from "../../api/client.js";
import { useFetch } from "../../hooks/useFetch.js";
import { formatDateTime, humanize } from "../../lib/format.js";
import { usePermissions } from "../usePermissions.js";
import { userActions } from "../users/userActions.jsx";
import HostingPanel from "../users/HostingPanel.jsx";
import SecurityPanel from "../users/SecurityPanel.jsx";
import { Badge, Btn, Details, Empty, Loaded, PageHeader, Section } from "../ui/kit.jsx";
import { useAction } from "../ui/useAction.jsx";

export default function UserDetailPage() {
  const { id } = useParams();
  return <UserDetail key={id} id={id} />;
}

function UserDetail({ id }) {
  const can = usePermissions();
  const navigate = useNavigate();
  const query = useFetch(() => adminGet(`/users/${id}`), `user-${id}`);
  const roles = useFetch(() => adminGet("/roles"), "roles").data?.roles || [];
  // Bumped after every change, so the side panels load again too.
  const [version, setVersion] = useState(0);
  const refresh = () => { query.reload(); setVersion((v) => v + 1); };
  const { open, dialog } = useAction(refresh);
  const isSelf = id === can.me.id;

  const addNote = () => open({
    title: "Add a private note",
    confirmLabel: "Save note",
    fields: [{ name: "text", label: "Note", type: "textarea", required: true, maxLength: 1000, hint: "Only admins can see notes." }],
    submit: (v) => adminSend("POST", `/users/${id}/notes`, v),
    done: () => "Note saved.",
  });
  const deleteNote = (note) => open({
    title: "Delete note", description: note.text, confirmLabel: "Delete", danger: true,
    submit: () => adminSend("DELETE", `/users/${id}/notes/${note.id}`),
    done: () => "Note deleted.",
  });

  return (
    <div className="grid gap-5">
      <Loaded query={query}>
        {(data) => {
          const { user, notes, recentActivity } = data;
          const actions = userActions(user, can, roles).map((a) =>
            // After erasing, there is no page to stay on.
            (a.key === "purge" ? { ...a, action: { ...a.action, after: () => navigate("/admin/users", { replace: true }) } } : a));
          return (
            <>
              <PageHeader
                back={{ to: "/admin/users", label: "All users" }}
                title={user.name}
                subtitle={<><span className="break-all">{user.email}</span><Badge value={user.role} label={user.roleLabel} /><Badge value={user.status} /></>}
              />

              {isSelf ? (
                <p className="rounded-xl border border-soft-line bg-soft px-4 py-3 text-sm">This is your own account, so account actions are turned off here.</p>
              ) : actions.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {actions.map((a) => <Btn key={a.key} size="sm" icon={a.icon} variant={a.danger ? "danger" : "outline"} onClick={() => open(a.action)}>{a.label}</Btn>)}
                </div>
              )}

              {user.status !== "active" && (
                <div role="status" className="rounded-xl border border-warn-line bg-warn-soft px-4 py-3 text-sm text-warn">
                  <b>{humanize(user.status)}{user.suspendedUntil ? ` until ${formatDateTime(user.suspendedUntil)}` : ""}.</b>
                  {user.statusReason && <> Reason: {user.statusReason}</>}
                  {user.statusChangedBy && <> (by {user.statusChangedBy.name}, {formatDateTime(user.statusChangedAt)})</>}
                </div>
              )}

              <div className="grid items-start gap-5 xl:grid-cols-2">
                <Section title="Profile">
                  <Details items={[
                    ["Full name", user.name],
                    ["Email", user.email],
                    ["Mobile", user.mobile ? `${user.countryCode} ${user.mobile}` : ""],
                    ["Role", user.roleLabel],
                    ["Status", humanize(user.status)],
                    ["Signed up with", humanize(user.signupMethod === "cli" ? "command line" : user.signupMethod)],
                    ["Joined", formatDateTime(user.createdAt)],
                    ["Last login", user.lastLoginAt ? formatDateTime(user.lastLoginAt) : "Never"],
                    ["Last updated", formatDateTime(user.updatedAt)],
                    ["Accepted terms", formatDateTime(user.termsAcceptedAt)],
                    ["Permissions", user.permissions.join("\n") || "None", true],
                    ["User ID", user.id, true],
                  ]} />
                </Section>

                {can.sessions && <HostingPanel key={version} userId={id} isSelf={isSelf} onChanged={query.reload} />}
                {can.manage && <SecurityPanel data={data} isSelf={isSelf} version={version} onChanged={refresh} />}

                <Section title="Private notes" actions={can.manage && !isSelf && <Btn size="sm" icon={Plus} onClick={addNote}>Add note</Btn>}>
                  {notes.length ? (
                    <ul className="grid gap-2.5">
                      {notes.map((n) => (
                        <li key={n.id} className="flex items-start justify-between gap-2 rounded-xl border border-line p-3">
                          <div className="min-w-0">
                            <p className="whitespace-pre-line break-words text-sm text-ink">{n.text}</p>
                            <p className="mt-1 text-xs text-muted">{n.byName} · {formatDateTime(n.at)}</p>
                          </div>
                          {can.manage && !isSelf && <Btn size="sm" variant="ghost" icon={Trash} aria-label="Delete note" onClick={() => deleteNote(n)} />}
                        </li>
                      ))}
                    </ul>
                  ) : <Empty title="No notes" />}
                </Section>

                {recentActivity && (
                  <Section title="Recent admin activity" actions={<Link className="link text-sm" to={`/admin/activity?targetId=${id}`}>See all</Link>}>
                    {recentActivity.length ? (
                      <ol className="grid gap-2.5">
                        {recentActivity.map((log) => (
                          <li key={log.id} className="border-l-2 border-soft-line pl-3 text-sm">
                            <p className="font-bold text-ink">{humanize(log.action)}{log.changes?.title ? `: ${log.changes.title}` : ""}</p>
                            {log.reason && <p className="break-words">{log.reason}</p>}
                            <p className="break-all text-xs text-muted">{log.actorEmail} · {formatDateTime(log.createdAt)}</p>
                          </li>
                        ))}
                      </ol>
                    ) : <Empty title="No admin activity yet" />}
                  </Section>
                )}
              </div>
            </>
          );
        }}
      </Loaded>
      {dialog}
    </div>
  );
}
