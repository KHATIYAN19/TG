/* Every parcel across every order, with the ones waiting for staff first. */
import { useEffect } from "react";
import { Link } from "react-router-dom";
import { ArrowClockwise, Package, Truck } from "@phosphor-icons/react";

import { PRODUCT } from "../../config/product.js";
import { ErrorNote } from "../components/dialogs.jsx";
import { Select } from "../components/fields.jsx";
import { SOURCE, sourceName, STATUS, TODO_TITLE } from "../fulfilment/meta.js";
import { adminApi } from "../lib/api.js";
import Button from "../ui/Button.jsx";
import { Badge, date, Empty, PageHeader, Pagination, SearchInput, TableSkeleton, Tabs, useRowLink } from "../ui/index.jsx";
import { useList } from "../ui/useList.js";

const fetcher = (query) => adminApi.fulfilment(query);
const VIEWS = [["attention", "Needs action"], ["to_order", "To order or book"], ["preparing", "Preparing"], ["moving", "On the way"], ["delivered", "Delivered"], ["closed", "Closed"], ["all", "All parcels"]];
const EMPTY_TEXT = { attention: "Nothing needs you right now", to_order: "Every paid order is in a parcel" };

export default function FulfilmentPage() {
  const list = useList(fetcher, { view: "attention", source: "", search: "", page: 1 });
  const { query, data, loading, failure } = list;
  const row = useRowLink();
  useEffect(() => { document.title = `Fulfilment | ${PRODUCT.name} admin`; }, []);
  const rows = data?.rows || [];

  return (
    <div className="space-y-5">
      <PageHeader title="Fulfilment" text="Supplier orders, courier bookings and deliveries. Open an order to act on its parcels."
        actions={<Button type="button" variant="outline" size="sm" busy={loading && Boolean(data)} onClick={list.load}><ArrowClockwise size={14} aria-hidden="true" /> Refresh</Button>} />
      {failure && <div className="space-y-2"><ErrorNote error={failure} /><Button type="button" variant="outline" size="sm" onClick={list.load}>Try again</Button></div>}

      <section className="card overflow-hidden">
        <Tabs label="Parcel views" value={query.view} onChange={(view) => list.filter({ view })} items={VIEWS.map(([id, text]) => [id, text, data?.counts?.[id] || undefined])} />
        <div className="flex flex-wrap items-center gap-2 p-4">
          <SearchInput className="min-w-60 flex-1" label="Search parcels" placeholder="Order, buyer, PIN, supplier order number or tracking number" value={list.search} onChange={list.setSearch} />
          {query.view !== "to_order" && <Select hideLabel label="Sent by" className="w-full sm:w-44" value={query.source} onChange={(v) => list.filter({ source: v })} options={[["", "Any way of sending"], ...Object.entries(SOURCE).map(([id, [name]]) => [id, name])]} />}
        </div>
        {loading && !data && <TableSkeleton rows={5} />}
        {!loading && !failure && rows.length === 0 && <Empty icon={Package} title={EMPTY_TEXT[query.view] || "No parcels here"} />}
        <ul className={`divide-y divide-line border-t border-line ${loading ? "opacity-60" : ""}`}>
          {rows.map((r) => {
            const p = r.parcel;
            const to = `/admin/orders/${r.orderId}`;
            return (
              <li key={`${r.orderId}-${p?.id || "new"}`} {...row(to)} className="grid cursor-pointer gap-2 px-5 py-4 hover:bg-surface-2 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1.4fr)_minmax(0,1.2fr)] md:gap-4">
                <div className="min-w-0">
                  <Link to={to} className="break-all font-semibold hover:text-primary">{r.orderId}</Link>{p && <span className="text-muted"> · {p.id}</span>}
                  <p className="break-words text-[13px] text-muted">{r.customer} · {r.city} {r.pincode}</p>
                  <p className="text-[13px] text-muted">Paid {date(r.paidAt)}</p>
                </div>
                <p className="min-w-0 break-words text-[13px]">{r.items.map((i) => `${i.title} × ${i.quantity}`).join(", ")}</p>
                <div className="min-w-0 space-y-1.5">
                  {p ? (
                    <>
                      <p className="flex flex-wrap gap-1.5">
                        <Badge plain tone={SOURCE[p.source][1]}>{sourceName(p)}</Badge>
                        <Badge tone={STATUS[p.status][1]}>{STATUS[p.status][0]}</Badge>
                        {p.hasCode && <Badge tone="purple">Has code</Badge>}
                      </p>
                      <p className="break-all text-[13px] text-muted">{[p.supplier?.orderRef && `Supplier order ${p.supplier.orderRef}`, p.partner, p.trackingNumber].filter(Boolean).join(" · ")}</p>
                      {p.todo && <p className="text-[13px] font-semibold text-danger">{TODO_TITLE[p.todo.type]}: <span className="font-normal">{p.todo.message}</span></p>}
                    </>
                  ) : <Button to={to} size="sm"><Truck size={14} weight="bold" aria-hidden="true" /> Add parcel</Button>}
                </div>
              </li>
            );
          })}
        </ul>
        <Pagination page={data?.page} pages={data?.pages} total={data?.total} onPage={list.setPage} />
      </section>
    </div>
  );
}
