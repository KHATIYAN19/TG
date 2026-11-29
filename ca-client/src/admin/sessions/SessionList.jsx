/* The sessions table: every host's, or one host's when `hostId` is given. */
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Eye, PencilSimple, SealCheck } from "@phosphor-icons/react";

import { adminGet } from "../../api/client.js";
import { useFetch } from "../../hooks/useFetch.js";
import { useListParams } from "../../hooks/useListParams.js";
import { formatDateTime, formatDuration, formatPrice } from "../../lib/format.js";
import { pairs, useOptions } from "../useOptions.js";
import { Badge, Btn, DataTable, Empty, LinkBtn, Loaded, Pagination, SearchBox, Section, Select } from "../ui/kit.jsx";
import { useAction } from "../ui/useAction.jsx";
import { bulkSessionAction, canEditSession } from "./sessionActions.jsx";

const DEFAULTS = { search: "", state: "", category: "", level: "", sort: "updated", page: "1" };
const STATES = [
  ["draft", "Draft"], ["pending_review", "Waiting for review"], ["published", "Published (upcoming)"], ["completed", "Completed"],
  ["expired", "Expired in review"], ["rejected", "Rejected"], ["cancelled", "Cancelled"], ["removed", "Removed"], ["deleted", "Deleted"],
];
const SORTS = [["updated", "Recently updated"], ["startsSoon", "Date: earliest first"], ["startsLate", "Date: latest first"], ["submitted", "Waiting longest"]];

export default function SessionList({ hostId, onChanged }) {
  const options = useOptions().data;
  const [params, setParams] = useListParams(DEFAULTS);
  const key = JSON.stringify({ ...params, hostId });
  const list = useFetch(() => adminGet("/guidance-sessions", { ...params, hostId, limit: 20 }), key);
  const [selected, setSelected] = useState(() => new Set());
  const { open, dialog } = useAction(() => { list.reload(); onChanged?.(); });
  useEffect(() => setSelected(new Set()), [key]);

  const columns = [
    {
      key: "title", header: "Session", cell: (s) => (
        <div className="min-w-0 xl:max-w-[280px]">
          <Link to={`/admin/sessions/${s.id}`} className="break-words font-bold text-ink hover:text-primary">{s.title}</Link>
          <p className="text-xs text-muted">{s.categoryLabel} · {s.caLevelLabels.join(", ")}</p>
        </div>
      ),
    },
    !hostId && {
      key: "host", header: "Host", cell: (s) => (
        <Link to={`/admin/users/${s.host.id}`} className="font-semibold text-primary hover:underline">{s.host.name || "Unknown"}</Link>
      ),
    },
    { key: "when", header: "Starts", cell: (s) => <div>{formatDateTime(s.startsAt)}<p className="text-xs text-muted">{formatDuration(s.durationMinutes)}</p></div> },
    { key: "state", header: "State", cell: (s) => <Badge value={s.state} /> },
    { key: "booked", header: "Booking", cell: (s) => <div>{s.booked ? <Badge tone="success" label="Booked" /> : <span className="text-muted">Open</span>}<p className="text-xs text-muted">{formatPrice(s.priceInr)}</p></div> },
    {
      key: "link", header: "Meeting", cell: (s) => (!s.meeting.url ? <span className="text-muted">No link</span> : (
        <span className="inline-flex items-center gap-1">
          {s.meeting.providerLabel}
          {s.meeting.verified && <SealCheck size={15} weight="fill" className="text-success" role="img" aria-label="Verified" />}
        </span>
      )),
    },
  ].filter(Boolean);

  const toggle = (id) => setSelected((current) => {
    const next = new Set(current);
    if (!next.delete(id)) next.add(id);
    return next;
  });
  const bulk = (kind) => open(bulkSessionAction(kind, [...selected], () => { setSelected(new Set()); list.reload(); onChanged?.(); }));
  const showingDeleted = params.state === "deleted";

  return (
    <Section>
      <div className="grid gap-3">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Quick filters">
          <Btn size="sm" variant={!params.state ? "primary" : "outline"} aria-pressed={!params.state} onClick={() => setParams({ state: "", sort: "" })}>All</Btn>
          <Btn size="sm" variant={params.state === "pending_review" ? "primary" : "outline"} aria-pressed={params.state === "pending_review"} onClick={() => setParams({ state: "pending_review", sort: "submitted" })}>Review queue</Btn>
          <Btn size="sm" variant={params.state === "published" ? "primary" : "outline"} aria-pressed={params.state === "published"} onClick={() => setParams({ state: "published", sort: "startsSoon" })}>Upcoming</Btn>
        </div>
        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-6">
          <div className="sm:col-span-2"><SearchBox placeholder="Search title or description" value={params.search} onChange={(search) => setParams({ search })} /></div>
          <Select label="State" any="All states" value={params.state} options={STATES} onChange={(state) => setParams({ state })} />
          <Select label="Category" any="All categories" value={params.category} options={pairs(options?.categories)} onChange={(category) => setParams({ category })} />
          <Select label="CA level" any="All levels" value={params.level} options={pairs(options?.caLevels)} onChange={(level) => setParams({ level })} />
          <Select label="Sort by" value={params.sort} options={SORTS} onChange={(sort) => setParams({ sort })} />
        </div>

        {selected.size > 0 && (
          <div role="region" aria-label="Bulk actions" className="flex flex-wrap items-center gap-2 rounded-xl border border-soft-line bg-soft p-2.5">
            <b className="px-1 text-sm text-ink">{selected.size} selected</b>
            {showingDeleted ? <Btn size="sm" onClick={() => bulk("restore")}>Restore</Btn> : (
              <>
                <Btn size="sm" onClick={() => bulk("unpublish")}>Unpublish</Btn>
                <Btn size="sm" variant="danger" onClick={() => bulk("remove")}>Remove</Btn>
                <Btn size="sm" variant="danger" onClick={() => bulk("delete")}>Delete</Btn>
              </>
            )}
            <Btn size="sm" variant="ghost" onClick={() => setSelected(new Set())}>Clear</Btn>
          </div>
        )}

        <Loaded query={list}>
          {(data) => (
            <div className={`grid gap-4 ${list.loading ? "opacity-60" : ""}`} aria-busy={list.loading}>
              {data.sessions.length ? (
                <DataTable
                  caption="Guidance sessions" columns={columns} rows={data.sessions}
                  selection={{ ids: selected, toggle, setAll: (ids) => setSelected(new Set(ids)), can: () => true, label: (s) => s.title }}
                  actions={(s) => (
                    <>
                      <LinkBtn to={`/admin/sessions/${s.id}`} size="sm" icon={Eye}>{s.state === "pending_review" ? "Review" : "View"}</LinkBtn>
                      {canEditSession(s) && <LinkBtn to={`/admin/sessions/${s.id}/edit`} size="sm" icon={PencilSimple}>Edit</LinkBtn>}
                    </>
                  )}
                />
              ) : <Empty title="No sessions match these filters">{params.state === "pending_review" ? "Nothing is waiting for review." : null}</Empty>}
              <Pagination page={data.page} pages={data.pages} total={data.total} noun="sessions" onPage={(page) => setParams({ page })} />
            </div>
          )}
        </Loaded>
      </div>
      {dialog}
    </Section>
  );
}
