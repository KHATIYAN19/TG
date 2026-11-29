import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowClockwise, ArrowUUpLeft, CreditCard, CurrencyInr, HourglassMedium, Trash, Wallet } from "@phosphor-icons/react";

import { PRODUCT } from "../../config/product.js";
import { rupees } from "../../lib/money.js";
import { humanize } from "../../lib/text.js";
import { ErrorNote } from "../components/dialogs.jsx";
import { Select } from "../components/fields.jsx";
import { adminApi } from "../lib/api.js";
import DeleteOrders from "../orders/DeleteOrders.jsx";
import { amount, KindBadge, ModeBadge, PaymentBadge, RefundBadge } from "../orders/status.jsx";
import Alert from "../ui/Alert.jsx";
import Button from "../ui/Button.jsx";
import { Avatar, ClearFilters, dateTime, Empty, PageHeader, Pagination, SearchInput, SelectionBar, Stat, TableSkeleton, Tabs, Toast, useRowLink } from "../ui/index.jsx";
import { useList } from "../ui/useList.js";

const fetchPayments = (query) => adminApi.payments({ ...query, limit: 25 });
const STATES = [["", "All"], ["paid", "Paid"], ["pending", "Unpaid"], ["failed", "Failed"], ["refund_due", "Refund due"], ["refunded", "Refunded"]];

const Totals = ({ title, t }) => (
  <section aria-label={title}>
    <h2 className="mb-3 text-[15px] font-semibold">{title}</h2>
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <Stat icon={CurrencyInr} iconTone="green" label="Collected" value={rupees(t.collectedPaise)} hint={`${t.paidCount} paid · ${t.pendingCount} unpaid · ${t.failedCount} failed`} />
      <Stat icon={ArrowUUpLeft} iconTone="gray" label="Refunded" value={rupees(t.refundedPaise)} hint="Sent back to buyers" />
      <Stat icon={Wallet} label="Net" value={rupees(t.netPaise)} hint="Collected − refunded" />
      <Stat icon={HourglassMedium} iconTone={t.owedPaise ? "red" : "gray"} label="Still to refund" value={rupees(t.owedPaise)} tone={t.owedPaise ? "text-danger" : ""} hint="Cancelled, not yet sent back" />
    </div>
  </section>
);

export default function PaymentsPage() {
  const list = useList(fetchPayments, { search: "", state: "", gateway: "", mode: "", from: "", to: "", page: 1 });
  const { query, data } = list;
  const [selected, setSelected] = useState([]);
  const [deleting, setDeleting] = useState(null);
  const [notice, setNotice] = useState("");
  const [problems, setProblems] = useState([]);
  const row = useRowLink();

  useEffect(() => { document.title = `Payments | ${PRODUCT.name} admin`; }, []);
  useEffect(() => { setSelected([]); }, [query]);

  const rows = data?.payments || [];
  const all = rows.length > 0 && selected.length === rows.length;
  const toggle = (id) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const test = data?.totals.test;
  const showTest = test && (test.paidCount || test.pendingCount || test.failedCount);

  return (
    <div className="space-y-5">
      <PageHeader title="Payments" text="The payment record of every order: paid, unpaid, failed and refunded."
        actions={<Button type="button" variant="outline" size="sm" busy={list.loading && Boolean(data)} onClick={list.load}><ArrowClockwise size={14} aria-hidden="true" /> Refresh</Button>} />

      {data && <Totals title="Live money" t={data.totals.live} />}
      {showTest ? <Totals title="Test payments (not real money)" t={test} /> : null}
      {data?.deletedCount > 0 && <p className="text-[13px] text-muted">{data.deletedCount} order{data.deletedCount > 1 ? "s have" : " has"} been permanently deleted and {data.deletedCount > 1 ? "are" : "is"} not in these totals.</p>}

      <Toast message={notice} onClose={() => setNotice("")} />
      {problems.length > 0 && <Alert>Not deleted:<ul className="list-disc pl-4">{problems.map((p) => <li key={p.orderId}>{p.orderId}: {p.message}</li>)}</ul></Alert>}
      {list.failure && <ErrorNote error={list.failure} />}

      <section className="card overflow-hidden">
        <Tabs label="Payment status" value={query.state} onChange={(state) => list.filter({ state })} items={STATES} />
        <div className="flex flex-wrap items-center gap-2 p-4">
          <SearchInput className="min-w-60 flex-1" label="Search payments" placeholder="Order, buyer, payment or refund ID" value={list.search} onChange={list.setSearch} />
          <Select className="w-full sm:w-40" hideLabel label="Gateway" value={query.gateway} onChange={(v) => list.filter({ gateway: v })} options={[["", "Any gateway"], ["razorpay", "Razorpay"], ["cashfree", "Cashfree"], ["free", "Free"]]} />
          <Select className="w-full sm:w-40" hideLabel label="Mode" value={query.mode} onChange={(v) => list.filter({ mode: v })} options={[["", "Live and test"], ["live", "Live"], ["test", "Test"]]} />
          <input type="date" aria-label="From date" title="From date" className="field sm:!w-40" value={query.from} max={query.to || undefined} onChange={(e) => list.filter({ from: e.target.value })} />
          <input type="date" aria-label="To date" title="To date" className="field sm:!w-40" value={query.to} min={query.from || undefined} onChange={(e) => list.filter({ to: e.target.value })} />
          <ClearFilters count={["search", "gateway", "mode", "from", "to"].filter((k) => query[k]).length} onClear={() => { list.setSearch(""); list.filter({ search: "", gateway: "", mode: "", from: "", to: "" }); }} />
        </div>

        {!data && list.loading && <div className="border-t border-line"><TableSkeleton /></div>}
        {rows.length > 0 && (
          <div className={`overflow-x-auto border-t border-line ${list.loading ? "opacity-60" : ""}`}>
            <table className="table">
              <thead>
                <tr>
                  <th className="w-8"><input type="checkbox" aria-label="Select all on this page" checked={all} onChange={() => setSelected(all ? [] : rows.map((o) => o.orderId))} /></th>
                  <th>Date</th><th>Order</th><th>Payment reference</th><th className="!text-right">Amount</th><th>Status</th><th className="w-10"><span className="sr-only">Delete</span></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((o) => (
                  <tr key={o.orderId} data-selected={selected.includes(o.orderId)} {...row(`/admin/orders/${o.orderId}`)}>
                    <td data-label="Select"><input type="checkbox" aria-label={`Select ${o.orderId}`} checked={selected.includes(o.orderId)} onChange={() => toggle(o.orderId)} /></td>
                    <td data-label="Date" className="whitespace-nowrap">{dateTime(o.payment.paidAt || o.createdAt)}</td>
                    <td data-label="Order"><span><Link to={`/admin/orders/${o.orderId}`} className="link break-all">{o.orderId}</Link><span className="mt-1 flex items-center gap-2 text-left"><Avatar name={o.customer.name} size="sm" /><span className="min-w-0"><span className="block text-[13px] font-medium">{o.customer.name}</span><span className="block max-w-52 truncate text-xs text-muted">{o.customer.email}</span></span><KindBadge kind={o.kind} /></span></span></td>
                    <td data-label="Reference">
                      <span>
                        <span className="font-medium">{o.payment.gateway ? humanize(o.payment.gateway) : "—"}{o.payment.method ? ` · ${o.payment.method}` : ""}</span>
                        <span className="block break-all text-xs text-muted">{o.payment.paymentId || o.payment.gatewayOrderId || "No gateway reference"}</span>
                        {o.refund?.gatewayRefundId && <span className="block break-all text-xs text-muted">Refund {o.refund.gatewayRefundId}</span>}
                      </span>
                    </td>
                    <td data-label="Amount" className="num text-right"><span><strong className="text-[15px]">{amount(o.amountPaise)}</strong>{o.refund?.amountPaise > 0 && <span className="block text-xs text-danger">Refund {rupees(o.refund.amountPaise)}</span>}</span></td>
                    <td data-label="Status"><span className="flex flex-wrap justify-end gap-1 md:justify-start"><PaymentBadge order={o} /><ModeBadge mode={o.payment.mode} /><RefundBadge refund={o.refund} /></span></td>
                    <td data-label="Delete"><button type="button" aria-label={`Delete ${o.orderId} permanently`} title="Delete permanently" onClick={() => setDeleting([o])} className="grid h-8 w-8 place-items-center rounded-lg text-danger hover:bg-danger-soft"><Trash size={16} aria-hidden="true" /></button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && !list.loading && rows.length === 0 && <div className="border-t border-line"><Empty icon={CreditCard} title="No payments here" text="Try another tab or clear the filters." /></div>}
        <Pagination page={data?.page} pages={data?.pages} total={data?.total} onPage={list.setPage} />
      </section>
      <p className="text-[13px] text-muted">A payment belongs to its order, so deleting a payment removes the whole order. Deleting never refunds money.</p>

      <SelectionBar count={selected.length} onClear={() => setSelected([])}>
        <Button type="button" size="sm" variant="danger" onClick={() => setDeleting(rows.filter((o) => selected.includes(o.orderId)))}><Trash size={14} aria-hidden="true" /> Delete permanently</Button>
      </SelectionBar>

      {deleting && (
        <DeleteOrders orders={deleting} onClose={() => setDeleting(null)}
          onDone={(message, failures) => { setNotice(message); setProblems(failures); setSelected([]); list.load(); }} />
      )}
    </div>
  );
}
