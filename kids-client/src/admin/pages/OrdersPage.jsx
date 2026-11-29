import { useEffect, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { ArrowClockwise, CurrencyInr, Flask, Gift, Receipt, Trash } from "@phosphor-icons/react";

import { PRODUCT } from "../../config/product.js";
import { rupees } from "../../lib/money.js";
import { ErrorNote } from "../components/dialogs.jsx";
import { Select } from "../components/fields.jsx";
import { adminApi } from "../lib/api.js";
import DeleteOrders from "../orders/DeleteOrders.jsx";
import { amount, Fulfilment, itemSummary, ModeBadge, PaymentBadge, RefundBadge } from "../orders/status.jsx";
import Alert from "../ui/Alert.jsx";
import Button from "../ui/Button.jsx";
import { Avatar, Badge, ClearFilters, dateTime, Empty, PageHeader, Pagination, SearchInput, SelectionBar, Stat, TableSkeleton, Tabs, Thumb, Toast, useRowLink } from "../ui/index.jsx";
import { useList } from "../ui/useList.js";

const fetchOrders = (query) => adminApi.orders({ ...query, limit: 20 });

const EMPTY = { search: "", status: "", email: "", kind: "", delivery: "", refund: "", from: "", to: "", page: 1 };
/* Each tab is a ready-made filter: the work waiting to be done is one tap away. */
const VIEWS = {
  all: ["All orders", {}],
  physical: ["To deliver", { kind: "physical" }],
  digital: ["Digital", { kind: "digital" }],
  pack: ["To pack", { delivery: "placed" }],
  packed: ["To ship", { delivery: "packed" }],
  address: ["Awaiting address", { delivery: "awaiting_address" }],
  shipped: ["Shipped", { delivery: "shipped" }],
  refund: ["Refund due", { refund: "due" }],
  email: ["Email failed", { email: "failed" }],
};
/* Which of the attention figures belongs to which tab. */
const TAB_COUNTS = { pack: "toPack", packed: "toShip", address: "awaitingAddress", refund: "refundsDue", email: "emailFailed" };

export default function OrdersPage() {
  const [params] = useSearchParams();
  const { state } = useLocation();
  const first = VIEWS[params.get("view")] ? params.get("view") : "all";
  const [view, setView] = useState(first);
  const q = params.get("q") || "";
  const list = useList(fetchOrders, { ...EMPTY, ...VIEWS[first][1], search: q });
  const row = useRowLink();
  const [counts, setCounts] = useState(null);
  const { query, data } = list;
  const [selected, setSelected] = useState([]);
  const [deleting, setDeleting] = useState(null);
  const [notice, setNotice] = useState(state?.notice || "");
  const [problems, setProblems] = useState([]);

  useEffect(() => { document.title = `Orders | ${PRODUCT.name} admin`; }, []);
  useEffect(() => { setSelected([]); }, [query]);
  useEffect(() => { adminApi.attention().then((r) => setCounts(r.attention), () => {}); }, [data]);
  // The top-bar search can be used while already on this page.
  const { setSearch, filter } = list;
  useEffect(() => { if (q) { setView("all"); setSearch(q); filter({ ...EMPTY, search: q }); } }, [q, setSearch, filter]);

  const choose = (id) => { setView(id); list.setSearch(""); list.filter({ ...EMPTY, ...VIEWS[id][1] }); };
  const orders = data?.orders || [];
  const all = orders.length > 0 && selected.length === orders.length;
  const toggle = (id) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const totals = data?.totals || {};
  const filtersOn = ["search", "status", "email", "from", "to"].filter((k) => query[k] && query[k] !== VIEWS[view][1][k]).length;

  return (
    <div className="space-y-5">
      <PageHeader title="Orders" text="Every printed and digital order. Open one to see and change everything about it."
        actions={<Button type="button" variant="outline" size="sm" busy={list.loading && Boolean(data)} onClick={list.load}><ArrowClockwise size={14} aria-hidden="true" /> Refresh</Button>} />

      <div className="grid gap-4 sm:grid-cols-3">
        <Stat icon={CurrencyInr} iconTone="green" label="Live sales" value={rupees(totals.live?.paise || 0)} hint={`${totals.live?.count || 0} paid orders, after refunds`} />
        <Stat icon={Flask} iconTone="purple" label="Test payments" value={rupees(totals.test?.paise || 0)} hint={`${totals.test?.count || 0} orders · not real money`} />
        <Stat icon={Gift} iconTone="blue" label="Free orders" value={totals.free?.count || 0} hint="Nothing was charged" />
      </div>

      <Toast message={notice} onClose={() => setNotice("")} />
      {problems.length > 0 && <Alert>Not deleted:<ul className="list-disc pl-4">{problems.map((p) => <li key={p.orderId}>{p.orderId}: {p.message}</li>)}</ul></Alert>}
      {list.failure && <div className="space-y-2"><ErrorNote error={list.failure} /><Button type="button" variant="outline" size="sm" onClick={list.load}>Try again</Button></div>}

      <section className="card overflow-hidden">
        <Tabs label="Order views" value={view} onChange={choose} items={Object.entries(VIEWS).map(([id, [text]]) => [id, text, counts?.[TAB_COUNTS[id]] || undefined])} />
        <div className="flex flex-wrap items-center gap-2 p-4">
          <SearchInput className="min-w-60 flex-1" label="Search orders" placeholder="Order, buyer, mobile, PIN, payment or tracking ID" value={list.search} onChange={list.setSearch} />
          <Select hideLabel label="Payment status" className="w-full sm:w-40" value={query.status} onChange={(v) => list.filter({ status: v })} options={[["", "Any payment"], ["paid", "Paid"], ["created", "Unpaid"], ["failed", "Failed"]]} />
          <Select hideLabel label="Email status" className="w-full sm:w-40" value={query.email} onChange={(v) => list.filter({ email: v })} options={[["", "Any email"], ["sent", "Email sent"], ["failed", "Email failed"], ["pending", "Email pending"], ["queued", "Email queued"], ["off", "Email off"]]} />
          <div className="flex w-full items-center gap-1.5 sm:w-auto">
            <input type="date" aria-label="From date" title="From date" className="field sm:!w-40" value={query.from} max={query.to || undefined} onChange={(e) => list.filter({ from: e.target.value })} />
            <span className="text-muted">to</span>
            <input type="date" aria-label="To date" title="To date" className="field sm:!w-40" value={query.to} min={query.from || undefined} onChange={(e) => list.filter({ to: e.target.value })} />
          </div>
          <ClearFilters count={filtersOn} onClear={() => choose(view)} />
        </div>

        {!data && list.loading && <div className="border-t border-line"><TableSkeleton /></div>}
        {orders.length > 0 && (
          <div className={`overflow-x-auto border-t border-line ${list.loading ? "opacity-60" : ""}`}>
            <table className="table">
              <thead>
                <tr>
                  <th className="w-10"><input type="checkbox" aria-label="Select all on this page" checked={all} onChange={() => setSelected(all ? [] : orders.map((o) => o.orderId))} /></th>
                  <th>Order</th><th>Buyer</th><th>Payment</th><th>Fulfilment</th><th className="!text-right">Total</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((o) => (
                  <tr key={o.orderId} data-selected={selected.includes(o.orderId)} {...row(`/admin/orders/${o.orderId}`)}>
                    <td data-label="Select"><input type="checkbox" aria-label={`Select ${o.orderId}`} checked={selected.includes(o.orderId)} onChange={() => toggle(o.orderId)} /></td>
                    <td data-label="Order">
                      <span className="flex items-center gap-3 text-left">
                        <Thumb cover={o.items[0].cover} />
                        <span className="min-w-0">
                          <span className="block max-w-72 truncate font-semibold">{itemSummary(o)}</span>
                          <Link to={`/admin/orders/${o.orderId}`} className="block break-all text-[13px] font-medium text-primary hover:underline">{o.orderId}</Link>
                          <span className="block text-xs text-muted">{o.isCart ? "Cart" : o.kind === "physical" ? "Printed" : "Digital"} · {dateTime(o.createdAt)}</span>
                        </span>
                      </span>
                    </td>
                    <td data-label="Buyer"><span className="flex items-center gap-2.5 text-left"><Avatar name={o.customer.name} size="sm" /><span className="min-w-0"><span className="block font-semibold">{o.customer.name}</span><span className="block max-w-52 truncate text-[13px] text-muted">{o.customer.email}</span></span></span></td>
                    <td data-label="Payment"><span className="flex flex-wrap justify-end gap-1 md:justify-start"><PaymentBadge order={o} /><ModeBadge mode={o.payment.mode} />{o.duplicateOf && <Badge tone="red">Paid twice</Badge>}</span></td>
                    <td data-label="Fulfilment"><span className="flex flex-wrap justify-end gap-1 md:justify-start"><Fulfilment order={o} /><RefundBadge refund={o.refund} />{o.delivery?.stockShort && o.delivery.status !== "cancelled" && <Badge tone="red">No stock</Badge>}</span></td>
                    <td data-label="Total" className="num text-right text-[15px] font-bold">{amount(o.amountPaise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && !list.loading && orders.length === 0 && <div className="border-t border-line"><Empty icon={Receipt} title="No orders here" text="Try another tab or clear the filters." /></div>}
        <Pagination page={data?.page} pages={data?.pages} total={data?.total} onPage={list.setPage} />
      </section>

      <SelectionBar count={selected.length} onClear={() => setSelected([])}>
        <Button type="button" size="sm" variant="danger" onClick={() => setDeleting(orders.filter((o) => selected.includes(o.orderId)))}><Trash size={14} aria-hidden="true" /> Delete permanently</Button>
      </SelectionBar>

      {deleting && (
        <DeleteOrders orders={deleting} onClose={() => setDeleting(null)}
          onDone={(message, failures) => { setNotice(message); setProblems(failures); setSelected([]); list.load(); }} />
      )}
    </div>
  );
}
