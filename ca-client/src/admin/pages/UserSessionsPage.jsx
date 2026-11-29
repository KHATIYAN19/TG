/* One user's guidance sessions, with the controls over what they may do. */
import { useState } from "react";
import { useParams } from "react-router-dom";
import { EyeSlash, Plus, SlidersHorizontal } from "@phosphor-icons/react";

import { adminGet } from "../../api/client.js";
import { useFetch } from "../../hooks/useFetch.js";
import { humanize } from "../../lib/format.js";
import { usePermissions } from "../usePermissions.js";
import SessionList from "../sessions/SessionList.jsx";
import { hostAccessAction, takeDownAction } from "../sessions/sessionActions.jsx";
import { Badge, Btn, LinkBtn, Loaded, PageHeader } from "../ui/kit.jsx";
import { useAction } from "../ui/useAction.jsx";

export default function UserSessionsPage() {
  const { id } = useParams();
  return <UserSessions key={id} id={id} />;
}

function UserSessions({ id }) {
  const can = usePermissions();
  const [version, setVersion] = useState(0);
  const host = useFetch(() => adminGet(`/hosts/${id}`), `host-${id}-${version}`);
  const [listVersion, setListVersion] = useState(0);
  const { open, dialog } = useAction(() => { setVersion((v) => v + 1); setListVersion((v) => v + 1); });
  const isSelf = id === can.me.id;

  return (
    <div className="grid gap-5">
      <Loaded query={host}>
        {({ user, effective, overrides, sessionCounts }) => {
          // What the HOST needs to receive new sessions (an admin may create past their switches and limits).
          const canHost = user.status === "active" && !effective.blockers.some((b) => b.code === "NO_PERMISSION");
          return (
            <>
              <PageHeader
                back={can.read ? { to: `/admin/users/${id}`, label: user.name } : { to: "/admin/sessions", label: "All sessions" }}
                title={`Sessions of ${user.name}`}
                subtitle={<><span className="break-all">{user.email}</span><Badge value={user.role} label={user.roleLabel} /><Badge value={user.status} /></>}
              >
                {!isSelf && <Btn icon={SlidersHorizontal} onClick={() => open(hostAccessAction(user, overrides))}>Hosting access</Btn>}
                <Btn variant="danger" icon={EyeSlash} onClick={() => open(takeDownAction(user))}>Remove all from public</Btn>
                {canHost && <LinkBtn to={`/admin/sessions/new?hostId=${id}`} variant="primary" icon={Plus}>New sessions</LinkBtn>}
              </PageHeader>

              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={effective.canCreate ? "success" : "warn"} label={effective.canCreate ? "Can create sessions" : "Cannot create sessions"} />
                <Badge label={effective.requiresReview ? "Needs review" : "Publishes without review"} />
                <Badge label={effective.allowPaid ? "Paid allowed" : "Free only"} />
                {Object.entries(sessionCounts).map(([status, n]) => <Badge key={status} value={status} label={`${humanize(status)}: ${n}`} />)}
              </div>
              {effective.blockers.length > 0 && (
                <div className="rounded-xl border border-warn-line bg-warn-soft px-4 py-3 text-sm text-warn">
                  {effective.blockers.map((b) => <p key={b.code}>{b.message}</p>)}
                  {!canHost && <p className="mt-1">New sessions cannot be added until the account is active and its role allows hosting.</p>}
                </div>
              )}
            </>
          );
        }}
      </Loaded>
      <SessionList key={listVersion} hostId={id} onChanged={() => setVersion((v) => v + 1)} />
      {dialog}
    </div>
  );
}
