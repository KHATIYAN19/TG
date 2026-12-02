import { useCallback, useEffect, useState } from "react";
import { Search, Users } from "lucide-react";

import { caseFilesAdminHttp as api, errMsg } from "../arena/api";
import { Button, Card, EmptyState, Spinner, cx, inputClass } from "../arena/ui";
import { rupees } from "../caseFiles/content";
import { LoadError, MUTED, day, plural } from "./caseAdmin/ui.jsx";

/* Everyone who has paid, one row per email address. */
export default function AdminCaseCustomers({ go }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState({ q: "", page: 1 });
  const [search, setSearch] = useState("");

  const load = useCallback(() => {
    setError("");
    return api.get("/customers", { params: query }).then(({ data: r }) => setData(r.data)).catch((e) => setError(errMsg(e)));
  }, [query]);
  useEffect(() => { load(); }, [load]);

  return (
    <div className="space-y-4">
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); setQuery({ q: search, page: 1 }); }}>
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" aria-hidden />
          <input className={cx(inputClass(false), "pl-9")} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name, email or phone" aria-label="Search buyers" />
        </div>
        <Button type="submit" variant="outline">Search</Button>
      </form>
      {error ? <LoadError message={error} retry={load} /> : !data ? <Spinner /> : !data.customers.length ? (
        <EmptyState icon={Users} title="No buyers yet">People appear here after their first paid order.</EmptyState>
      ) : (
        <>
          <p className={cx("text-sm", MUTED)}>{plural(data.total, "buyer")}</p>
          {data.customers.map((c) => (
            <Card key={c.email} className="flex flex-wrap items-start justify-between gap-3 p-4">
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-stone-900">{c.name} {c.orders > 1 && <span className="ml-1 rounded-full bg-teal-50 px-2 py-0.5 text-xs font-semibold text-teal-800">repeat buyer</span>}</p>
                <p className="break-all text-sm text-stone-700">{c.email}{c.phone ? ` · ${c.phone}` : ""}</p>
                <p className={cx("mt-1 text-xs", MUTED)}>{plural(c.cases.length, "case")}: {c.cases.join(", ")}</p>
                <p className={cx("text-xs", MUTED)}>First order {day(c.first)} · latest {day(c.last)}</p>
              </div>
              <div className="text-right">
                <p className="text-lg font-bold tabular-nums text-stone-900">{rupees(c.spentPaise)}</p>
                <p className={cx("mb-2 text-xs", MUTED)}>{plural(c.orders, "order")}</p>
                <Button size="sm" variant="outline" onClick={() => go("orders", { q: c.email })}>View orders</Button>
              </div>
            </Card>
          ))}
          <div className="flex items-center justify-between text-sm">
            <Button variant="outline" size="sm" disabled={data.page <= 1} onClick={() => setQuery((s) => ({ ...s, page: s.page - 1 }))}>Previous</Button>
            <span className={MUTED}>Page {data.page} of {data.pages}</span>
            <Button variant="outline" size="sm" disabled={data.page >= data.pages} onClick={() => setQuery((s) => ({ ...s, page: s.page + 1 }))}>Next</Button>
          </div>
        </>
      )}
    </div>
  );
}
