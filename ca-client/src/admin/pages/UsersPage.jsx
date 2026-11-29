import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { CalendarCheck, DownloadSimple, Eye, UserPlus } from "@phosphor-icons/react";

import { adminGet, downloadFile, query as toQuery } from "../../api/client.js";
import { useFetch } from "../../hooks/useFetch.js";
import { useListParams } from "../../hooks/useListParams.js";
import { formatDate, formatDateTime } from "../../lib/format.js";
import { usePermissions } from "../usePermissions.js";
import { bulkUserAction, createUserAction, userActions } from "../users/userActions.jsx";
import { Badge, Btn, DataTable, Empty, LinkBtn, Loaded, PageHeader, Pagination, SearchBox, Section, Select } from "../ui/kit.jsx";
import { useToast } from "../ui/Toast.jsx";
import { useAction } from "../ui/useAction.jsx";

const DEFAULTS = { search: "", role: "", status: "", signupMethod: "", sort: "newest", page: "1" };
const STATUSES = [["active", "Active"], ["suspended", "Suspended"], ["blocked", "Blocked"], ["deleted", "Deleted"]];
const SIGNUPS = [["email", "Email"], ["google", "Google"], ["invite", "Invited"], ["cli", "Command line"]];
const SORTS = [["newest", "Newest first"], ["oldest", "Oldest first"], ["name", "Name A–Z"], ["-name", "Name Z–A"], ["email", "Email A–Z"], ["recentLogin", "Recent login"]];

export default function UsersPage() {
  const can = usePermissions();
  const navigate = useNavigate();
  const toast = useToast();
  const [params, setParams] = useListParams(DEFAULTS);
  const key = JSON.stringify(params);
  const list = useFetch(() => adminGet("/users", { ...params, limit: 20 }), key);
  const roles = useFetch(() => adminGet("/roles"), "roles").data?.roles || [];
  const [selected, setSelected] = useState(() => new Set());
  const [exporting, setExporting] = useState(false);
  const { open, dialog } = useAction(list.reload);

  // A selection only ever refers to the rows on screen.
  useEffect(() => setSelected(new Set()), [key]);

  const exportCsv = async () => {
    setExporting(true);
    try {
      const { page, ...filters } = params;
      await downloadFile(`/admin/users/export${toQuery(filters)}`, "users.csv");
    } catch (error) {
      toast(error.message, "error");
    } finally {
      setExporting(false);
    }
  };

  const columns = [
    {
      key: "user", header: "User", cell: (u) => (
        <div className="min-w-0">
          <Link to={`/admin/users/${u.id}`} className="font-bold text-ink hover:text-primary">{u.name}</Link>
          {u.id === can.me.id && <span className="ml-1.5 text-xs text-muted">(you)</span>}
          <p className="break-all text-xs text-muted">{u.email}</p>
        </div>
      ),
    },
    { key: "role", header: "Role", cell: (u) => <Badge value={u.role} label={u.roleLabel} /> },
    {
      key: "status", header: "Status", cell: (u) => (
        <div className="grid justify-items-start gap-1">
          <Badge value={u.status} />
          {u.suspendedUntil && <span className="text-xs text-muted">until {formatDate(u.suspendedUntil)}</span>}
        </div>
      ),
    },
    { key: "mobile", header: "Mobile", cell: (u) => <span className="whitespace-nowrap">{u.mobile ? `${u.countryCode} ${u.mobile}` : "—"}</span> },
    { key: "joined", header: "Joined", cell: (u) => <span className="whitespace-nowrap">{formatDate(u.createdAt)}</span> },
    { key: "login", header: "Last login", cell: (u) => (u.lastLoginAt ? formatDateTime(u.lastLoginAt) : "Never") },
    can.sessions && {
      key: "sessions", header: "Sessions", cell: (u) => (
        <LinkBtn to={`/admin/users/${u.id}/sessions`} size="sm" variant="ghost" icon={CalendarCheck} aria-label={`View ${u.sessionCount || 0} sessions of ${u.name}`}>
          {u.sessionCount || 0}
        </LinkBtn>
      ),
    },
  ].filter(Boolean);

  const rowActions = (u) => {
    const actions = userActions(u, can, roles);
    return (
      <>
        <LinkBtn to={`/admin/users/${u.id}`} size="sm" icon={Eye}>View</LinkBtn>
        {actions.length > 0 && (
          <select
            aria-label={`More actions for ${u.name}`}
            className="field !h-9 !w-[7.5rem] !px-2 !text-[13px] font-bold"
            value=""
            onChange={(e) => {
              const chosen = actions.find((a) => a.key === e.target.value);
              if (chosen) open(chosen.action);
            }}
          >
            <option value="">Actions…</option>
            {actions.map((a) => <option key={a.key} value={a.key}>{a.label}</option>)}
          </select>
        )}
      </>
    );
  };

  const toggle = (id) => setSelected((current) => {
    const next = new Set(current);
    if (!next.delete(id)) next.add(id);
    return next;
  });
  const bulk = (kind) => open(bulkUserAction(kind, [...selected], () => { setSelected(new Set()); list.reload(); }));

  return (
    <div className="grid gap-5">
      <PageHeader title="Users" subtitle="Everyone with an account.">
        {can.exportData && <Btn icon={DownloadSimple} onClick={exportCsv} disabled={exporting}>{exporting ? "Preparing…" : "Export CSV"}</Btn>}
        {can.manage && (
          <Btn variant="primary" icon={UserPlus} onClick={() => open(createUserAction({ roles, canAssign: can.assignRole && roles.length > 0, after: (r) => navigate(`/admin/users/${r.user.id}`) }))}>
            Add user
          </Btn>
        )}
      </PageHeader>

      <Section>
        <div className="grid gap-3">
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-6">
            <div className="sm:col-span-2"><SearchBox placeholder="Search name, email or mobile" value={params.search} onChange={(search) => setParams({ search })} /></div>
            <Select label="Role" any="All roles" value={params.role} options={roles.map((r) => [r.key, r.label])} onChange={(role) => setParams({ role })} />
            <Select label="Status" any="All open accounts" value={params.status} options={STATUSES} onChange={(status) => setParams({ status })} />
            <Select label="Signed up with" any="Any signup" value={params.signupMethod} options={SIGNUPS} onChange={(signupMethod) => setParams({ signupMethod })} />
            <Select label="Sort by" value={params.sort} options={SORTS} onChange={(sort) => setParams({ sort })} />
          </div>

          {selected.size > 0 && (
            <div role="region" aria-label="Bulk actions" className="flex flex-wrap items-center gap-2 rounded-xl border border-soft-line bg-soft p-2.5">
              <b className="px-1 text-sm text-ink">{selected.size} selected</b>
              <Btn size="sm" onClick={() => bulk("suspend")}>Suspend</Btn>
              <Btn size="sm" variant="danger" onClick={() => bulk("block")}>Block</Btn>
              <Btn size="sm" onClick={() => bulk("reactivate")}>Reactivate</Btn>
              <Btn size="sm" onClick={() => bulk("logout")}>Log out</Btn>
              <Btn size="sm" variant="ghost" onClick={() => setSelected(new Set())}>Clear</Btn>
            </div>
          )}

          <Loaded query={list}>
            {(data) => (
              <div className={`grid gap-4 ${list.loading ? "opacity-60" : ""}`} aria-busy={list.loading}>
                {data.users.length ? (
                  <DataTable
                    caption="Users" columns={columns} rows={data.users} actions={rowActions}
                    selection={can.manage ? { ids: selected, toggle, setAll: (ids) => setSelected(new Set(ids)), can: (u) => u.id !== can.me.id && u.status !== "deleted", label: (u) => u.name } : null}
                  />
                ) : <Empty title="No users match these filters" />}
                <Pagination page={data.page} pages={data.pages} total={data.total} noun="users" onPage={(page) => setParams({ page })} />
              </div>
            )}
          </Loaded>
        </div>
      </Section>
      {dialog}
    </div>
  );
}
