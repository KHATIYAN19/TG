/* Browse upcoming guidance sessions. */
import { useEffect } from "react";
import { api, query } from "../api/client.js";
import { useFetch } from "../hooks/useFetch.js";
import { useListParams } from "../hooks/useListParams.js";
import { useMeta } from "../config/MetaProvider.jsx";
import SlotCard from "./SlotCard.jsx";
import { pairs, useOptions } from "../admin/useOptions.js";
import { Btn, Empty, Loaded, Pagination, SearchBox, Select } from "../admin/ui/kit.jsx";

const DEFAULTS = { search: "", level: "", category: "", free: "", sort: "soonest", page: "1" };

export default function SessionsPage() {
  const { productName } = useMeta();
  const options = useOptions().data;
  const [params, setParams] = useListParams(DEFAULTS);
  const list = useFetch(() => api(`/guidance-sessions${query({ ...params, limit: 12 })}`, { method: "GET" }), JSON.stringify(params));
  useEffect(() => { document.title = `Available slots | ${productName}`; }, [productName]);
  const filtered = params.search || params.level || params.category || params.free;

  return (
    <div className="grid gap-5 pb-6">
      <div>
        <h1 className="text-2xl font-extrabold tracking-[-0.01em] sm:text-3xl">Available slots</h1>
        <p className="mt-1 max-w-2xl text-sm text-muted">Not a class. Each slot is one to one: book it and ask your own questions. Choose a guide by their exam record.</p>
      </div>
      <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-6">
        <div className="sm:col-span-2"><SearchBox placeholder="What do you need help with?" value={params.search} onChange={(search) => setParams({ search })} /></div>
        <Select label="CA level" any="All levels" value={params.level} options={pairs(options?.caLevels)} onChange={(level) => setParams({ level })} />
        <Select label="Topic" any="All topics" value={params.category} options={pairs(options?.categories)} onChange={(category) => setParams({ category })} />
        <Select label="Price" any="Any price" value={params.free} options={[["true", "Free"], ["false", "Paid"]]} onChange={(free) => setParams({ free })} />
        <Select label="Sort by" value={params.sort} options={[["soonest", "Soonest first"], ["newest", "Newest"], ["priceLow", "Price: low to high"], ["priceHigh", "Price: high to low"]]} onChange={(sort) => setParams({ sort })} />
      </div>

      <Loaded query={list}>
        {(data) => (data.sessions.length ? (
          <div className="grid gap-5">
            <ul className={`grid gap-4 sm:grid-cols-2 lg:grid-cols-3 ${list.loading ? "opacity-60" : ""}`}>
              {data.sessions.map((s) => <SlotCard key={s.id} slot={s} />)}
            </ul>
            <Pagination page={data.page} pages={data.pages} total={data.total} noun="open slots" onPage={(page) => setParams({ page })} />
          </div>
        ) : (
          <Empty title={filtered ? "No open slots match these filters" : "No open slots right now"}>
            {filtered ? <Btn onClick={() => setParams({ search: "", level: "", category: "", free: "" })}>Clear filters</Btn> : "Please check back soon."}
          </Empty>
        ))}
      </Loaded>
    </div>
  );
}
