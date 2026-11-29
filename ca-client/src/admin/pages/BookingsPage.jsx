import { Link } from "react-router-dom";
import { Eye, Gear } from "@phosphor-icons/react";

import { adminGet } from "../../api/client.js";
import { useFetch } from "../../hooks/useFetch.js";
import { useListParams } from "../../hooks/useListParams.js";
import { formatDateTime, formatMoney } from "../../lib/format.js";
import { BookingBadge, RefundBadge, REFUND_LABELS, STATUS_LABELS } from "../bookings.jsx";
import { Btn, DataTable, Empty, LinkBtn, Loaded, PageHeader, Pagination, SearchBox, Section, Select } from "../ui/kit.jsx";

const DEFAULTS = { search: "", status: "", refundState: "", sessionId: "", page: "1" };

export default function BookingsPage() {
  const [params, setParams] = useListParams(DEFAULTS);
  const key = JSON.stringify(params);
  const list = useFetch(() => adminGet("/bookings", { ...params, limit: 20 }), key);
  const stats = useFetch(() => adminGet("/bookings/stats"), "booking-stats").data?.stats;

  const tiles = stats && [
    ["Confirmed", stats.byStatus.confirmed, { status: "confirmed", refundState: "" }],
    ["Refund due", stats.byRefundState.due, { refundState: "due", status: "" }],
    ["Refund failed", stats.byRefundState.failed, { refundState: "failed", status: "" }],
    ["Refund processing", stats.byRefundState.processing, { refundState: "processing", status: "" }],
    ["Collected", formatMoney(stats.collectedPaise)],
    ["Refunded", formatMoney(stats.refundedPaise)],
  ];

  const columns = [
    {
      key: "who", header: "Student", cell: (b) => (
        <div className="min-w-0 xl:max-w-[220px]">
          <Link to={`/admin/bookings/${b.id}`} className="font-bold text-ink hover:text-primary">{b.name}</Link>
          <p className="break-all text-xs text-muted">{b.email}</p>
          <p className="text-xs text-muted">{b.reference}</p>
        </div>
      ),
    },
    { key: "session", header: "Session", cell: (b) => <div className="min-w-0 xl:max-w-[240px]"><p className="break-words font-semibold">{b.session.title}</p><p className="text-xs text-muted">{formatDateTime(b.session.startsAt)} · {b.guideName}</p></div> },
    { key: "prep", header: "Preparing", cell: (b) => <div>{b.preparingForLabel}<p className="text-xs text-muted">{b.stageLabel}</p></div> },
    { key: "paid", header: "Paid", cell: (b) => <span className="whitespace-nowrap">{b.paidPaise ? formatMoney(b.paidPaise) : b.amountPaise ? "—" : "Free"}</span> },
    { key: "state", header: "Status", cell: (b) => <div className="grid justify-items-start gap-1"><BookingBadge value={b.status} />{b.refundState !== "none" && <RefundBadge value={b.refundState} />}</div> },
    { key: "when", header: "Booked", cell: (b) => formatDateTime(b.createdAt) },
  ];

  return (
    <div className="grid gap-5">
      <PageHeader title="Bookings" subtitle="Every booking, payment and refund.">
        <LinkBtn to="/admin/booking-settings" icon={Gear}>Booking and refund rules</LinkBtn>
      </PageHeader>

      {tiles && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          {tiles.map(([label, value, filter]) => {
            const body = <><span className="text-xs font-bold uppercase tracking-wide text-muted">{label}</span><span className={`break-words text-2xl font-extrabold tabular-nums ${["Refund due", "Refund failed"].includes(label) && value > 0 ? "text-warn" : "text-ink"}`}>{value}</span></>;
            const box = "grid content-between gap-1 rounded-2xl border border-line bg-surface p-3.5 text-left";
            return filter
              ? <button key={label} type="button" className={`${box} hover:border-primary`} onClick={() => setParams(filter)}>{body}</button>
              : <div key={label} className={box}>{body}</div>;
          })}
        </div>
      )}

      <Section>
        <div className="grid gap-3">
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            <div className="sm:col-span-2"><SearchBox placeholder="Reference, name, email, phone or session" value={params.search} onChange={(search) => setParams({ search })} /></div>
            <Select label="Booking status" any="All statuses" value={params.status} options={Object.entries(STATUS_LABELS)} onChange={(status) => setParams({ status })} />
            <Select label="Refund" any="Any refund state" value={params.refundState} options={Object.entries(REFUND_LABELS)} onChange={(refundState) => setParams({ refundState })} />
          </div>
          {params.sessionId && (
            <p className="flex flex-wrap items-center gap-2 text-sm text-muted">Showing one session's bookings. <Btn size="sm" onClick={() => setParams({ sessionId: "" })}>Show all</Btn></p>
          )}
          <Loaded query={list}>
            {(data) => (
              <div className={`grid gap-4 ${list.loading ? "opacity-60" : ""}`}>
                {data.bookings.length
                  ? <DataTable caption="Bookings" columns={columns} rows={data.bookings} actions={(b) => <LinkBtn to={`/admin/bookings/${b.id}`} size="sm" icon={Eye}>View</LinkBtn>} />
                  : <Empty title="No bookings match these filters" />}
                <Pagination page={data.page} pages={data.pages} total={data.total} noun="bookings" onPage={(page) => setParams({ page })} />
              </div>
            )}
          </Loaded>
        </div>
      </Section>
    </div>
  );
}
