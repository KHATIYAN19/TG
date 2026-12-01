/* Every paid order with what it earned, what it cost and what is left. Spend can be typed in from here. */
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ChartLineUp, Coins, PencilSimple, Plus, TrendDown, TrendUp } from "@phosphor-icons/react";

import { PRODUCT } from "../../config/product.js";
import { ErrorNote } from "../components/dialogs.jsx";
import { money, periodRange, profitTone } from "../finance/meta.js";
import PeriodFilter from "../finance/PeriodFilter.jsx";
import SpendDialog from "../finance/SpendDialog.jsx";
import { adminApi } from "../lib/api.js";
import Button from "../ui/Button.jsx";
import { Badge, date, Empty, PageHeader, Pagination, SearchInput, Stat, TableSkeleton, Tabs, useRowLink } from "../ui/index.jsx";
import { useList } from "../ui/useList.js";

const VIEWS = [["all", "All paid orders"], ["missing", "Spend missing"], ["recorded", "Spend entered"], ["loss", "At a loss"]];

export default function OrderProfitPage() {
  const [params] = useSearchParams();
  const [dates, setDates] = useState(() => {
    const period = params.get("period") || "all";
    return { period, ...periodRange(period, params.get("from") || "", params.get("to") || "") };
  });
  const list = useList(adminApi.financeOrders, {
    view: VIEWS.some(([v]) => v === params.get("view")) ? params.get("view") : "all",
    mode: params.get("mode") === "test" ? "test" : "live",
    from: dates.from, to: dates.to, search: "", page: 1,
  });
  const { query, data, filter } = list;
  const [editing, setEditing] = useState(null);
  const rowLink = useRowLink();
  useEffect(() => { document.title = `Order profit | ${PRODUCT.name} admin`; }, []);
  const onDates = (v) => { setDates(v); filter({ from: v.from, to: v.to }); };

  return (
    <div className="space-y-5">
      <PageHeader title="Order profit" back="/admin/finance" backLabel="Profit and balance" text="Add what each order cost you to see its profit." />
      <div className="flex flex-wrap items-end gap-3">
        <PeriodFilter value={dates} onChange={onDates} />
        <div className="card ml-auto"><Tabs label="Which payments" value={query.mode} onChange={(mode) => filter({ mode })} items={[["live", "Live"], ["test", "Test"]]} /></div>
      </div>
      {list.failure && <ErrorNote error={list.failure} />}

      {data && (
        <div className="grid gap-4 sm:grid-cols-3">
          <Stat icon={TrendUp} iconTone="green" label="Sales kept" value={money(data.totals.salesPaise)} hint={`${data.total} ${data.total === 1 ? "order" : "orders"} shown below`} />
          <Stat icon={TrendDown} iconTone="amber" label="Spent on these orders" value={money(data.totals.spendPaise)} />
          <Stat icon={ChartLineUp} iconTone={data.totals.profitPaise < 0 ? "red" : "accent"} label="Profit from these orders" value={money(data.totals.profitPaise)} tone={profitTone(data.totals.profitPaise)} hint="Before business costs" />
        </div>
      )}

      <section className="card overflow-hidden">
        <Tabs label="Show" value={query.view} onChange={(view) => filter({ view })} items={VIEWS} />
        <div className="border-b border-line p-4">
          <SearchInput label="Search orders" placeholder="Order ID, buyer or item…" value={list.search} onChange={list.setSearch} />
        </div>
        {!data && list.loading && <TableSkeleton />}
        {!data && !list.loading && <div className="p-5"><Button type="button" variant="outline" onClick={list.load}>Try again</Button></div>}
        {data?.orders.length === 0 && <Empty icon={Coins} title="No orders here" text={query.view === "missing" ? "Every order in this period has its spend entered." : "Try another period, tab or search."} />}
        {data?.orders.length > 0 && (
          <div className={`overflow-x-auto transition-opacity ${list.loading ? "opacity-50" : ""}`}>
            <table className="table">
              <thead><tr><th>Order</th><th>Paid on</th><th className="!text-right">Sale kept</th><th className="!text-right">Spend</th><th className="!text-right">Profit</th><th className="!text-right">Action</th></tr></thead>
              <tbody>
                {data.orders.map((o) => (
                  <tr key={o.orderId} {...rowLink(`/admin/orders/${o.orderId}`)}>
                    <td data-label="Order"><span className="min-w-0">
                      <Link to={`/admin/orders/${o.orderId}`} className="block break-words font-semibold">{o.title}</Link>
                      <span className="block break-all text-xs text-muted">{o.orderId} · {o.name}</span>
                      {o.cancelled && <Badge tone="red">Cancelled</Badge>}
                    </span></td>
                    <td data-label="Paid on" className="whitespace-nowrap">{date(o.paidAt)}</td>
                    <td data-label="Sale kept" className="num text-right">{money(o.salesPaise)}</td>
                    <td data-label="Spend" className="num text-right">{o.spend ? money(o.spendPaise) : <Badge tone="amber">Not entered</Badge>}</td>
                    <td data-label="Profit" className={`num text-right font-bold ${o.spend ? profitTone(o.profitPaise) : "text-muted"}`}>{o.spend ? money(o.profitPaise) : "—"}</td>
                    <td data-label="Action" className="text-right">
                      <Button type="button" size="sm" variant="outline" aria-label={`${o.spend ? "Edit" : "Add"} spend for ${o.orderId}`} onClick={() => setEditing(o)}>
                        {o.spend ? <><PencilSimple size={14} aria-hidden="true" /> Edit spend</> : <><Plus size={14} weight="bold" aria-hidden="true" /> Add spend</>}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && <Pagination page={data.page} pages={data.pages} total={data.total} onPage={list.setPage} />}
      </section>

      {editing && <SpendDialog order={editing} onSaved={list.load} onClose={() => setEditing(null)} />}
    </div>
  );
}
