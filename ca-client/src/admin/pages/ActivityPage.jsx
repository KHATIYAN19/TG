/* The audit log: who did what. */
import { Link } from "react-router-dom";

import { adminGet } from "../../api/client.js";
import { useFetch } from "../../hooks/useFetch.js";
import { useListParams } from "../../hooks/useListParams.js";
import { formatDateTime, humanize } from "../../lib/format.js";
import { usePermissions } from "../usePermissions.js";
import { Btn, DataTable, Empty, Loaded, PageHeader, Pagination, Section, Select } from "../ui/kit.jsx";

const DEFAULTS = { action: "", targetId: "", sessionId: "", from: "", to: "", page: "1" };

const describe = (changes) => {
  if (!changes) return "";
  const show = (v) => (v === null || v === undefined ? "default" : Array.isArray(v) ? v.join(", ") || "none" : String(v));
  return Object.entries(changes)
    .map(([k, v]) => (v && typeof v === "object" && "to" in v ? `${k}: ${"from" in v ? `${show(v.from)} → ` : ""}${show(v.to)}` : `${k}: ${show(v)}`))
    .join("; ");
};

export default function ActivityPage() {
  const can = usePermissions();
  const [params, setParams] = useListParams(DEFAULTS);
  const list = useFetch(() => adminGet("/audit-logs", { ...params, limit: 30 }), JSON.stringify(params));
  const actions = useFetch(() => adminGet("/roles"), "roles", { skip: !can.read }).data?.auditActions || [];

  const columns = [
    { key: "what", header: "What", cell: (l) => <div className="min-w-0 xl:max-w-[300px]"><b className="text-ink">{humanize(l.action)}</b>{describe(l.changes) && <p className="break-words text-xs text-muted">{describe(l.changes)}</p>}</div> },
    { key: "who", header: "By", cell: (l) => <span className="break-all">{l.actorEmail || "—"}</span> },
    {
      key: "target", header: "Account", cell: (l) => (l.target
        ? <Link className="break-all font-semibold text-primary hover:underline" to={`/admin/users/${l.target}`}>{l.targetEmail || "View"}</Link> : "—"),
    },
    { key: "session", header: "Session", cell: (l) => (l.session ? <Link className="font-semibold text-primary hover:underline" to={`/admin/sessions/${l.session}`}>Open</Link> : "—") },
    { key: "reason", header: "Reason", cell: (l) => <span className="break-words">{l.reason || "—"}</span> },
    { key: "when", header: "When", cell: (l) => <span className="whitespace-nowrap">{formatDateTime(l.createdAt)}</span> },
  ];

  return (
    <div className="grid gap-5">
      <PageHeader title="Activity log" subtitle="Every admin action. It cannot be edited." />
      <Section>
        <div className="grid gap-3">
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            <Select label="Action" any="All actions" value={params.action} options={actions.map((a) => [a, humanize(a)])} onChange={(action) => setParams({ action })} />
            <label className="flex items-center gap-2 text-sm"><span className="w-10 shrink-0 font-bold">From</span><input type="date" className="field" value={params.from} onChange={(e) => setParams({ from: e.target.value })} /></label>
            <label className="flex items-center gap-2 text-sm"><span className="w-10 shrink-0 font-bold">To</span><input type="date" className="field" value={params.to} onChange={(e) => setParams({ to: e.target.value })} /></label>
            {(params.targetId || params.sessionId || params.action || params.from || params.to) && (
              <Btn onClick={() => setParams({ action: "", targetId: "", sessionId: "", from: "", to: "" })}>Clear filters</Btn>
            )}
          </div>
          {(params.targetId || params.sessionId) && <p className="text-sm text-muted">Showing one {params.sessionId ? "session" : "account"} only.</p>}
          <Loaded query={list}>
            {(data) => (
              <div className={`grid gap-4 ${list.loading ? "opacity-60" : ""}`}>
                {data.logs.length ? <DataTable caption="Activity" columns={columns} rows={data.logs} /> : <Empty title="No activity found" />}
                <Pagination page={data.page} pages={data.pages} total={data.total} noun="entries" onPage={(page) => setParams({ page })} />
              </div>
            )}
          </Loaded>
        </div>
      </Section>
    </div>
  );
}
