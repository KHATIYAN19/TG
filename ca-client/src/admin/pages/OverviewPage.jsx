import { Link } from "react-router-dom";

import { adminGet } from "../../api/client.js";
import { useFetch } from "../../hooks/useFetch.js";
import { formatDate, formatDateTime, humanize } from "../../lib/format.js";
import { usePermissions } from "../usePermissions.js";
import { Badge, Empty, LinkBtn, Loaded, PageHeader, Section } from "../ui/kit.jsx";

function Stat({ label, value, to, tone }) {
  const body = (
    <>
      <span className="text-xs font-bold uppercase tracking-wide text-muted">{label}</span>
      <span className={`text-2xl font-extrabold tabular-nums sm:text-3xl ${tone === "warn" && value > 0 ? "text-warn" : "text-ink"}`}>{value.toLocaleString("en-IN")}</span>
    </>
  );
  const box = "grid content-between gap-1 rounded-2xl border border-line bg-surface p-4";
  return to ? <Link to={to} className={`${box} transition hover:border-primary`}>{body}</Link> : <div className={box}>{body}</div>;
}
const Grid = ({ children }) => <div className="grid grid-cols-2 gap-3 md:grid-cols-4">{children}</div>;

function UserStats() {
  const stats = useFetch(() => adminGet("/stats"), "stats");
  const newest = useFetch(() => adminGet("/users", { limit: 5, sort: "newest" }), "newest");
  return (
    <div className="grid gap-3">
      <h2 className="text-lg font-extrabold">Users</h2>
      <Loaded query={stats}>
        {({ stats: s }) => (
          <>
            <Grid>
              <Stat label="All users" value={s.total} to="/admin/users" />
              <Stat label="Active" value={s.byStatus.active} to="/admin/users?status=active" />
              <Stat label="Suspended" value={s.byStatus.suspended} to="/admin/users?status=suspended" tone="warn" />
              <Stat label="Blocked" value={s.byStatus.blocked} to="/admin/users?status=blocked" tone="warn" />
              <Stat label="New in 7 days" value={s.newLast7Days} />
              <Stat label="Logged in, 30 days" value={s.loggedInLast30Days} />
              <Stat label="Signed-in devices" value={s.activeSessions} />
              <Stat label="Deleted" value={s.byStatus.deleted} to="/admin/users?status=deleted" />
            </Grid>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="font-bold text-muted">By role:</span>
              {Object.entries(s.byRole).map(([role, n]) => <Link key={role} to={`/admin/users?role=${role}`}><Badge value={role} label={`${humanize(role === "user" ? "member" : role)}: ${n}`} /></Link>)}
            </div>
          </>
        )}
      </Loaded>
      <Section title="Newest users" actions={<LinkBtn to="/admin/users" size="sm">All users</LinkBtn>}>
        <Loaded query={newest}>
          {({ users }) => (users.length ? (
            <ul className="divide-y divide-line">
              {users.map((u) => (
                <li key={u.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <div className="min-w-0">
                    <Link to={`/admin/users/${u.id}`} className="font-bold text-ink hover:text-primary">{u.name}</Link>
                    <p className="break-all text-xs text-muted">{u.email} · joined {formatDate(u.createdAt)}</p>
                  </div>
                  <div className="flex gap-2"><Badge value={u.role} label={u.roleLabel} /><Badge value={u.status} /></div>
                </li>
              ))}
            </ul>
          ) : <Empty />)}
        </Loaded>
      </Section>
    </div>
  );
}

function SessionStats() {
  const stats = useFetch(() => adminGet("/guidance-sessions/stats"), "session-stats");
  const queue = useFetch(() => adminGet("/guidance-sessions", { state: "pending_review", sort: "submitted", limit: 5 }), "queue");
  return (
    <div className="grid gap-3">
      <h2 className="text-lg font-extrabold">Guidance sessions</h2>
      <Loaded query={stats}>
        {({ stats: s }) => (
          <Grid>
            <Stat label="Waiting for review" value={s.waitingForReview} to="/admin/sessions?state=pending_review&sort=submitted" tone="warn" />
            <Stat label="Visible to public" value={s.visibleToPublic} to="/admin/sessions?state=published" />
            <Stat label="Drafts" value={s.byState.draft} to="/admin/sessions?state=draft" />
            <Stat label="Completed" value={s.byState.completed} to="/admin/sessions?state=completed" />
            <Stat label="Rejected" value={s.byState.rejected} to="/admin/sessions?state=rejected" />
            <Stat label="Cancelled" value={s.byState.cancelled} to="/admin/sessions?state=cancelled" />
            <Stat label="Removed" value={s.byState.removed} to="/admin/sessions?state=removed" />
            <Stat label="Expired in review" value={s.byState.expired} to="/admin/sessions?state=expired" tone="warn" />
          </Grid>
        )}
      </Loaded>
      <Section title="Review queue" actions={<LinkBtn to="/admin/sessions?state=pending_review&sort=submitted" size="sm">Open queue</LinkBtn>}>
        <Loaded query={queue}>
          {({ sessions }) => (sessions.length ? (
            <ul className="divide-y divide-line">
              {sessions.map((s) => (
                <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <div className="min-w-0">
                    <p className="break-words font-bold text-ink">{s.title}</p>
                    <p className="text-xs text-muted">{s.host.name} · starts {formatDateTime(s.startsAt)}</p>
                  </div>
                  <LinkBtn to={`/admin/sessions/${s.id}`} size="sm" variant="primary">Review</LinkBtn>
                </li>
              ))}
            </ul>
          ) : <Empty title="Nothing waiting for review" />)}
        </Loaded>
      </Section>
    </div>
  );
}

function BookingStats() {
  const stats = useFetch(() => adminGet("/bookings/stats"), "booking-stats");
  return (
    <div className="grid gap-3">
      <h2 className="text-lg font-extrabold">Bookings</h2>
      <Loaded query={stats}>
        {({ stats: s }) => (
          <Grid>
            <Stat label="Confirmed" value={s.byStatus.confirmed} to="/admin/bookings?status=confirmed" />
            <Stat label="Cancelled" value={s.byStatus.cancelled} to="/admin/bookings?status=cancelled" />
            <Stat label="Refunds due" value={s.byRefundState.due} to="/admin/bookings?refundState=due" tone="warn" />
            <Stat label="Refunds failed" value={s.byRefundState.failed} to="/admin/bookings?refundState=failed" tone="warn" />
          </Grid>
        )}
      </Loaded>
    </div>
  );
}

export default function OverviewPage() {
  const can = usePermissions();
  return (
    <div className="grid gap-6">
      <PageHeader title={`Hello, ${can.me.name.split(" ")[0]}`} subtitle="Here is what is happening." />
      {can.read && <UserStats />}
      {can.bookings && <BookingStats />}
      {can.sessions && <SessionStats />}
    </div>
  );
}
