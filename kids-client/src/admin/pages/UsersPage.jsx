import { useEffect } from "react";
import { Link } from "react-router-dom";
import { Prohibit, UserCheck, UsersThree, Pulse } from "@phosphor-icons/react";

import { PRODUCT } from "../../config/product.js";
import { rupees } from "../../lib/money.js";
import { ErrorNote } from "../components/dialogs.jsx";
import { Select } from "../components/fields.jsx";
import { adminApi } from "../lib/api.js";
import { Avatar, ClearFilters, date, Empty, PageHeader, Pagination, SearchInput, Stat, TableSkeleton, Tabs, useRowLink } from "../ui/index.jsx";
import Button from "../ui/Button.jsx";
import { useList } from "../ui/useList.js";
import { UserBadges } from "../users/parts.jsx";

const fetchUsers = (query) => adminApi.users({ ...query, limit: 20 });

export default function UsersPage() {
  // Opens on active accounts.
  const list = useList(fetchUsers, { search: "", status: "active", role: "", active: "", page: 1 });
  const { query, data } = list;
  const users = data?.users || [];
  const s = data?.summary;
  const row = useRowLink();

  useEffect(() => { document.title = `Users | ${PRODUCT.name} admin`; }, []);

  return (
    <div className="space-y-5">
      <PageHeader title="Users" text="Store accounts. Open one to see its orders and edit it. Buyers who never made an account are under Orders." />

      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <Stat icon={UsersThree} label="All accounts" value={s?.all ?? "—"} />
        <Stat icon={UserCheck} iconTone="green" label="Active accounts" value={s?.active ?? "—"} />
        <Stat icon={Pulse} iconTone="blue" label="Signed in, last 30 days" value={s?.recentlyActive ?? "—"} />
        <Stat icon={Prohibit} iconTone={s?.blocked ? "red" : "gray"} label="Blocked" value={s?.blocked ?? "—"} />
      </div>

      {list.failure && <div className="space-y-2"><ErrorNote error={list.failure} /><Button type="button" variant="outline" size="sm" onClick={list.load}>Try again</Button></div>}

      <section className="card overflow-hidden">
        <Tabs label="Account status" value={query.status} onChange={(status) => list.filter({ status })} items={[["active", "Active", s?.active], ["blocked", "Blocked", s?.blocked], ["", "All", s?.all]]} />
        <div className="flex flex-wrap items-center gap-2 p-4">
          <SearchInput className="min-w-60 flex-1" label="Search name, email or mobile" value={list.search} onChange={list.setSearch} />
          <Select className="w-full sm:w-40" hideLabel label="Role" value={query.role} onChange={(role) => list.filter({ role })} options={[["", "Any role"], ["normal", "Parents"], ["admin", "Admins"]]} />
          <Select className="w-full sm:w-52" hideLabel label="Activity" value={query.active} onChange={(active) => list.filter({ active })} options={[["", "Any activity"], ["30d", "Signed in, last 30 days"], ["never", "Never signed in"]]} />
          <ClearFilters count={["search", "role", "active"].filter((k) => query[k]).length} onClear={() => { list.setSearch(""); list.filter({ search: "", role: "", active: "" }); }} />
        </div>

        {!data && list.loading && <div className="border-t border-line"><TableSkeleton /></div>}
        {users.length > 0 && (
          <div className={`overflow-x-auto border-t border-line ${list.loading ? "opacity-60" : ""}`}>
            <table className="table">
              <thead><tr><th>User</th><th>Mobile</th><th>Status</th><th className="!text-right">Orders</th><th className="!text-right">Spent</th><th>Last sign-in</th><th>Joined</th></tr></thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id} {...row(`/admin/users/${u.id}`)}>
                    <td data-label="User">
                      <Link to={`/admin/users/${u.id}`} className="flex items-center gap-3 text-left">
                        <Avatar name={u.name} />
                        <span className="min-w-0"><span className="block break-words font-semibold">{u.name}</span><span className="block break-all text-xs text-muted">{u.email}</span></span>
                      </Link>
                    </td>
                    <td data-label="Mobile" className="whitespace-nowrap">{u.mobile ? `${u.countryCode || ""} ${u.mobile}` : "—"}</td>
                    <td data-label="Status"><span className="flex flex-wrap justify-end gap-1 md:justify-start"><UserBadges user={u} /></span></td>
                    <td data-label="Orders" className="text-right tabular-nums"><span>{u.orders}<span className="block text-xs text-muted">{u.paidOrders} paid</span></span></td>
                    <td data-label="Spent" className="num text-right text-[15px] font-bold">{rupees(u.spentPaise)}</td>
                    <td data-label="Last sign-in" className="whitespace-nowrap">{date(u.lastLoginAt)}</td>
                    <td data-label="Joined" className="whitespace-nowrap">{date(u.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && !list.loading && users.length === 0 && <div className="border-t border-line"><Empty icon={UsersThree} title="No users match" text="Try another tab or clear the filters." /></div>}
        <Pagination page={data?.page} pages={data?.pages} total={data?.total} onPage={list.setPage} />
      </section>
    </div>
  );
}
