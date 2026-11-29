/* What this user is allowed to do with guidance sessions, and the controls for it. */
import { Link } from "react-router-dom";
import { CalendarCheck, EyeSlash, IdentificationCard, SlidersHorizontal } from "@phosphor-icons/react";

import { adminGet } from "../../api/client.js";
import { useFetch } from "../../hooks/useFetch.js";
import { humanize } from "../../lib/format.js";
import { Badge, Btn, Details, LinkBtn, Loaded, Section } from "../ui/kit.jsx";
import { useAction } from "../ui/useAction.jsx";
import { hostAccessAction, takeDownAction } from "../sessions/sessionActions.jsx";

const yesNo = (v) => (v ? "Yes" : "No");

export default function HostingPanel({ userId, isSelf, onChanged }) {
  const query = useFetch(() => adminGet(`/hosts/${userId}`), `host-${userId}`);
  const { open, dialog } = useAction(() => { query.reload(); onChanged?.(); });

  return (
    <Section title="Guidance sessions">
      <Loaded query={query}>
        {(data) => {
          const { effective, overrides, sessionCounts, user } = data;
          const total = Object.values(sessionCounts).reduce((a, b) => a + b, 0);
          return (
            <div className="grid gap-4">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={effective.canCreate ? "success" : "warn"} label={effective.canCreate ? "Can create sessions" : "Cannot create sessions"} />
                {Object.entries(sessionCounts).map(([status, n]) => <Badge key={status} value={status} label={`${humanize(status)}: ${n}`} />)}
              </div>
              {effective.blockers.length > 0 && (
                <ul className="grid gap-1 text-sm text-warn">{effective.blockers.map((b) => <li key={b.code}>• {b.message}</li>)}</ul>
              )}
              <Details items={[
                ["Needs review before publishing", yesNo(effective.requiresReview)],
                ["May offer paid sessions", effective.allowPaid ? `Yes, up to ₹${effective.maxPriceInr}` : "No"],
                ["Open sessions", effective.maxOpenSessions === null ? `${effective.openSessions} (no limit)` : `${effective.openSessions} of ${effective.maxOpenSessions}`],
                ["Rules set for this user", Object.entries(overrides).filter(([, v]) => v !== null).map(([k, v]) => `${humanize(k.replace(/([A-Z])/g, " $1").toLowerCase())}: ${typeof v === "boolean" ? yesNo(v) : v}`).join("\n") || "None (follows platform settings)"],
              ]} />
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <Badge tone={data.guideComplete ? "success" : "warn"} label={data.guideComplete ? "CA record added" : "No CA record yet"} />
                <LinkBtn to={`/admin/users/${userId}/guide-record`} size="sm" icon={IdentificationCard}>CA record</LinkBtn>
              </div>
              <div className="flex flex-wrap gap-2">
                <LinkBtn to={`/admin/users/${userId}/sessions`} variant="primary" size="sm" icon={CalendarCheck}>View all sessions ({total})</LinkBtn>
                {!isSelf && <Btn size="sm" icon={SlidersHorizontal} onClick={() => open(hostAccessAction(user, overrides))}>Hosting access</Btn>}
                <Btn size="sm" variant="danger" icon={EyeSlash} onClick={() => open(takeDownAction(user))}>Remove all from public</Btn>
              </div>
              <p className="text-xs text-muted">Whether someone can host at all depends on their role. Change the role above, or adjust <Link className="link" to="/admin/settings">platform settings</Link>.</p>
            </div>
          );
        }}
      </Loaded>
      {dialog}
    </Section>
  );
}
