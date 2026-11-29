/* A guide's own slots: what is booked, and every action on them. */
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { PaperPlaneTilt, PencilSimple, Plus, Users } from "@phosphor-icons/react";

import { useFetch } from "../hooks/useFetch.js";
import { useListParams } from "../hooks/useListParams.js";
import { fromLocalInput, formatDateTime, formatDuration, formatPrice } from "../lib/format.js";
import { Badge, Btn, DataTable, Empty, LinkBtn, Loaded, PageHeader, Pagination, Section, Select } from "../admin/ui/kit.jsx";
import { Modal } from "../admin/ui/ActionDialog.jsx";
import { useToast } from "../admin/ui/Toast.jsx";
import { useAction } from "../admin/ui/useAction.jsx";
import { useBookingOptions } from "../public/shared.jsx";
import { hostGet, hostSend } from "./hostApi.js";

const STATES = [["draft", "Draft"], ["pending_review", "Waiting for review"], ["published", "Published"], ["completed", "Completed"], ["rejected", "Rejected"], ["cancelled", "Cancelled"], ["removed", "Removed by admin"], ["expired", "Expired"]];

const slotActions = (s) => {
  const title = <>Slot: <b>{s.title}</b>, {formatDateTime(s.startsAt)}</>;
  const path = `/guidance-sessions/${s.id}`;
  const list = [];
  const add = (allowed, key, label, action, danger) => allowed && list.push({ key, label, action: { title: label, description: title, confirmLabel: label, danger, ...action } });
  const reason = (required) => ({ name: "reason", label: "Reason", type: "textarea", required, minLength: required ? 3 : undefined, maxLength: 500 });
  add(s.actions.submit, "submit", "Submit", { submit: () => hostSend("POST", `${path}/submit`), done: (r) => (r.session.state === "published" ? "Slot published." : "Sent for review.") });
  add(s.actions.withdraw, "withdraw", "Withdraw from review", { submit: () => hostSend("POST", `${path}/withdraw`), done: () => "Back to draft." });
  add(s.actions.unpublish && !s.booked, "unpublish", "Unpublish", { submit: () => hostSend("POST", `${path}/unpublish`), done: () => "Slot hidden." });
  add(s.actions.duplicate, "duplicate", "Copy to a new time", {
    fields: [{ name: "startsAt", label: "New start", type: "datetime", required: true }],
    submit: (v) => hostSend("POST", `${path}/duplicate`, { startsAt: fromLocalInput(v.startsAt) }), done: () => "Draft copy created.",
  });
  add(s.actions.cancel, "cancel", "Cancel slot", {
    description: <>{title}.{s.booked && <> <b>A student has booked it.</b> They will be told and refunded in full.</>}</>,
    fields: [reason(true)], submit: (v) => hostSend("POST", `${path}/cancel`, v), done: () => "Slot cancelled.",
  }, true);
  add(s.actions.delete && !(s.booked && s.state !== "completed"), "delete", "Delete", { submit: () => hostSend("DELETE", path), done: () => "Slot deleted." }, true);
  return list;
};

function BookingsDialog({ slot, onClose }) {
  const query = useFetch(() => hostGet(`/guidance-sessions/${slot.id}/bookings`), `slot-bookings-${slot.id}`);
  const options = useBookingOptions().data;
  const label = (list, key) => options?.[list].find((o) => o.key === key)?.label || key;
  return (
    <Modal title="Who booked this slot" onClose={onClose}>
      <p className="text-sm text-muted">{slot.title} · {formatDateTime(slot.startsAt)}</p>
      <Loaded query={query}>
        {({ bookings }) => (bookings.length ? bookings.map((b) => (
          <dl key={b.reference} className="grid gap-2 rounded-xl border border-line p-3 text-sm">
            <div><dt className="label !mb-0">Student</dt><dd className="text-ink">{b.name}</dd></div>
            <div><dt className="label !mb-0">Preparing for</dt><dd>{label("preparingFor", b.preparingFor)} · {label("stages", b.stage)}</dd></div>
            <div><dt className="label !mb-0">Their questions</dt><dd className="whitespace-pre-line break-words">{b.questions || "None yet"}</dd></div>
          </dl>
        )) : <Empty title="No confirmed booking yet" />)}
      </Loaded>
    </Modal>
  );
}

export default function HostSlotsPage() {
  const toast = useToast();
  const eligibility = useFetch(() => hostGet("/eligibility"), "eligibility");
  const [params, setParams] = useListParams({ state: "", sort: "startsSoon", page: "1" });
  const key = JSON.stringify(params);
  const list = useFetch(() => hostGet("/guidance-sessions", { ...params, limit: 20 }), key);
  const { open, dialog } = useAction(() => { list.reload(); eligibility.reload(); });
  const [selected, setSelected] = useState(() => new Set());
  const [viewing, setViewing] = useState(null);
  const [sending, setSending] = useState(false);
  useEffect(() => setSelected(new Set()), [key]);

  const toggle = (id) => setSelected((c) => { const n = new Set(c); if (!n.delete(id)) n.add(id); return n; });

  /* One at a time, because each submit is checked for time clashes. */
  const submitSelected = async () => {
    setSending(true);
    let done = 0;
    let problem = "";
    for (const id of selected) {
      try { await hostSend("POST", `/guidance-sessions/${id}/submit`); done += 1; } catch (error) { problem ||= error.message; }
    }
    setSending(false);
    setSelected(new Set());
    toast(problem ? `${done} submitted, ${selected.size - done} failed: ${problem}` : `${done} slot${done === 1 ? "" : "s"} submitted.`, problem ? "warn" : "success");
    list.reload();
  };

  const columns = [
    { key: "when", header: "Slot", cell: (s) => <div className="min-w-0 xl:max-w-[320px]"><p className="font-bold text-ink">{formatDateTime(s.startsAt)}</p><p className="break-words text-sm">{s.title}</p>{s.statusNote && <p className="break-words text-xs text-warn">Note from our team: {s.statusNote}</p>}</div> },
    { key: "state", header: "State", cell: (s) => <Badge value={s.state} /> },
    { key: "booked", header: "Booking", cell: (s) => (s.booked ? <Badge tone="success" label="Booked" /> : <span className="text-muted">Open</span>) },
    { key: "length", header: "Length", cell: (s) => formatDuration(s.durationMinutes) },
    { key: "price", header: "Price", cell: (s) => formatPrice(s.priceInr) },
  ];

  return (
    <div className="grid gap-5">
      <PageHeader title="My slots" subtitle="Each slot is one student asking you their own questions.">
        {eligibility.data?.canCreate && <LinkBtn to="/host/new" variant="primary" icon={Plus}>Add slots</LinkBtn>}
      </PageHeader>

      {eligibility.data && !eligibility.data.canCreate && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warn-line bg-warn-soft px-4 py-3 text-sm text-warn">
          <span>{eligibility.data.blockers.map((b) => b.message).join(" ")}</span>
          {eligibility.data.blockers.some((b) => b.code === "PROFILE_REQUIRED") && <LinkBtn to="/host/profile" variant="primary" size="sm">Add my CA record</LinkBtn>}
        </div>
      )}
      {eligibility.data?.requiresReview && <p className="text-sm text-muted">New slots are checked by our team before students can see them.</p>}

      <Section>
        <div className="grid gap-3">
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            <Select label="State" any="All states" value={params.state} options={STATES} onChange={(state) => setParams({ state })} />
            <Select label="Sort by" value={params.sort} options={[["startsSoon", "Earliest first"], ["startsLate", "Latest first"], ["updated", "Recently changed"]]} onChange={(sort) => setParams({ sort })} />
          </div>
          {selected.size > 0 && (
            <div role="region" aria-label="Selected slots" className="flex flex-wrap items-center gap-2 rounded-xl border border-soft-line bg-soft p-2.5">
              <b className="px-1 text-sm text-ink">{selected.size} selected</b>
              <Btn size="sm" variant="primary" icon={PaperPlaneTilt} disabled={sending} onClick={submitSelected}>{sending ? "Submitting…" : "Submit selected"}</Btn>
              <Btn size="sm" variant="ghost" onClick={() => setSelected(new Set())}>Clear</Btn>
            </div>
          )}
          <Loaded query={list}>
            {(data) => (
              <div className={`grid gap-4 ${list.loading ? "opacity-60" : ""}`}>
                {data.sessions.length ? (
                  <DataTable
                    caption="My slots" columns={columns} rows={data.sessions}
                    selection={data.sessions.some((s) => s.actions.submit) ? { ids: selected, toggle, setAll: (ids) => setSelected(new Set(ids)), can: (s) => s.actions.submit, label: (s) => formatDateTime(s.startsAt) } : null}
                    actions={(s) => {
                      const actions = slotActions(s);
                      return (
                        <>
                          {s.booked && <Btn size="sm" icon={Users} onClick={() => setViewing(s)}>Student</Btn>}
                          {s.actions.edit && <LinkBtn to={`/host/slots/${s.id}`} size="sm" icon={PencilSimple}>Edit</LinkBtn>}
                          {actions.length > 0 && (
                            <select aria-label={`More actions for ${formatDateTime(s.startsAt)}`} className="field !h-9 !w-[7.5rem] !px-2 !text-[13px] font-bold" value=""
                              onChange={(e) => { const chosen = actions.find((a) => a.key === e.target.value); if (chosen) open(chosen.action); }}>
                              <option value="">Actions…</option>
                              {actions.map((a) => <option key={a.key} value={a.key}>{a.label}</option>)}
                            </select>
                          )}
                        </>
                      );
                    }}
                  />
                ) : (
                  <Empty title={params.state ? "No slots in this state" : "You have no slots yet"}>
                    {!params.state && <Link className="link" to={eligibility.data?.canCreate ? "/host/new" : "/host/profile"}>{eligibility.data?.canCreate ? "Add your first slots" : "Set up your CA record"}</Link>}
                  </Empty>
                )}
                <Pagination page={data.page} pages={data.pages} total={data.total} noun="slots" onPage={(page) => setParams({ page })} />
              </div>
            )}
          </Loaded>
        </div>
      </Section>
      {viewing && <BookingsDialog slot={viewing} onClose={() => setViewing(null)} />}
      {dialog}
    </div>
  );
}
