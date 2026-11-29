/* Every refund and replacement request. The ones waiting for an answer come first, oldest at the top. */
import { useEffect, useState } from "react";
import { ArrowsClockwise } from "@phosphor-icons/react";

import { PRODUCT } from "../../config/product.js";
import { ErrorNote } from "../components/dialogs.jsx";
import { adminApi } from "../lib/api.js";
import RequestCard from "../returns/RequestCard.jsx";
import { Empty, PageHeader, Pagination, SearchInput, TableSkeleton, Tabs, Toast } from "../ui/index.jsx";
import { useList } from "../ui/useList.js";

const fetcher = ({ view, search, page }) => adminApi.returns({ view, search, page });

export default function ReturnsPage() {
  const list = useList(fetcher, { view: "review", search: "", page: 1 });
  const { query, data, loading, failure } = list;
  const [notice, setNotice] = useState("");
  useEffect(() => { document.title = `Returns | ${PRODUCT.name} admin`; }, []);
  const counts = data?.counts;

  return (
    <div className="space-y-5">
      <PageHeader title="Returns" text="Refund and replacement requests from buyers. Set what each item offers on its edit page, and the store rules in Settings." />
      <Toast message={notice} onClose={() => setNotice("")} />
      {failure && <ErrorNote error={failure} />}
      <section className="card overflow-hidden">
        <Tabs label="Requests" value={query.view} onChange={(view) => list.filter({ view })}
          items={[["review", "Needs your answer", counts?.review], ["open", "In progress", counts?.open], ["done", "Closed"], ["all", "All"]]} />
        <div className="border-b border-line p-3"><SearchInput label="Search requests" placeholder="Search order, buyer or item" value={list.search} onChange={list.setSearch} /></div>
        {loading && !data && <TableSkeleton rows={4} />}
        {!loading && !failure && data?.returns.length === 0 && <Empty icon={ArrowsClockwise} title={query.view === "review" ? "Nothing waiting" : "No requests here"} />}
        <div className={`space-y-3 p-3 ${loading ? "opacity-60" : ""}`}>
          {data?.returns.map((row) => (
            <RequestCard key={`${row.orderId}-${row.request.id}`} orderId={row.orderId} customer={row.customer} request={row.request}
              onDone={(r) => { setNotice(r.message); list.load(); }} />
          ))}
        </div>
        <Pagination page={data?.page} pages={data?.pages} total={data?.total} onPage={list.setPage} />
      </section>
    </div>
  );
}
