/* Every cost, other income, asset, loan and owner money: add, edit, mark paid, trash, restore, delete. */
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ArrowCounterClockwise, CheckCircle, PencilSimple, Plus, Trash, Wallet } from "@phosphor-icons/react";

import { PRODUCT } from "../../config/product.js";
import { ConfirmDialog, ErrorNote } from "../components/dialogs.jsx";
import { Select } from "../components/fields.jsx";
import EntryDrawer from "../finance/EntryDrawer.jsx";
import { dayText, money, todayDay } from "../finance/meta.js";
import PeriodFilter from "../finance/PeriodFilter.jsx";
import { adminApi } from "../lib/api.js";
import Button from "../ui/Button.jsx";
import { Badge, ClearFilters, Empty, Menu, MenuDivider, MenuItem, PageHeader, Pagination, SearchInput, TableSkeleton, Tabs } from "../ui/index.jsx";
import { useList } from "../ui/useList.js";

const MONEY_IN = ["income", "owner_in", "loan_in"];
const TONE = { expense: "amber", income: "green", asset: "blue", owner_in: "purple", owner_out: "purple", loan_in: "gray", loan_repaid: "gray" };
const EVERY_DATE = { period: "all", from: "", to: "" };

const FIRST = { type: "", category: "", payment: "", trash: "", from: "", to: "", search: "", page: 1 };

export default function FinanceEntriesPage() {
  const list = useList(adminApi.financeEntries, FIRST);
  const { query, data, filter } = list;
  const [options, setOptions] = useState(null);
  const [optionsError, setOptionsError] = useState(null);
  const [dates, setDates] = useState(EVERY_DATE);
  const [editing, setEditing] = useState(null);
  const [removing, setRemoving] = useState(null); // { entry, forever }
  const [params, setParams] = useSearchParams();

  useEffect(() => { document.title = `Costs and income | ${PRODUCT.name} admin`; }, []);
  useEffect(() => { adminApi.financeOptions().then(setOptions, setOptionsError); }, []);
  // "Add cost" and the like on other screens open the form straight away.
  useEffect(() => {
    const add = params.get("add");
    if (!add || !options) return;
    if (options.types.some((t) => t.id === add)) setEditing({ type: add });
    setParams({}, { replace: true });
  }, [params, options, setParams]);

  const trash = Boolean(query.trash);
  const types = options?.types || [];
  const category = types.find((t) => t.id === query.type)?.categories;
  const onDates = (v) => { setDates(v); filter({ from: v.from, to: v.to }); };
  const filtersOn = [query.type, query.category, query.payment, query.from || query.to].filter(Boolean).length;
  const clear = () => { setDates(EVERY_DATE); list.setSearch(""); filter({ type: "", category: "", payment: "", from: "", to: "", search: "" }); };

  const act = async (work) => {
    try { await work(); } catch (error) { list.setFailure(error); return; }
    await list.load();
  };
  const markPaid = (e) => act(() => adminApi.updateEntry(e.id, { paidOn: todayDay() }));
  const methodName = (id) => (id ? options?.methods.find(([m]) => m === id)?.[1] : "");

  return (
    <div className="space-y-5">
      <PageHeader title="Costs and income" back="/admin/finance" backLabel="Profit and balance" text="Everything the business spends and earns outside single orders."
        actions={options && <>
          <Menu label="Other kinds of entry" text="Money moves">
            {types.filter((t) => !["expense", "income"].includes(t.id)).map((t) => <MenuItem key={t.id} Icon={Plus} onClick={() => setEditing({ type: t.id })}>{t.label}</MenuItem>)}
          </Menu>
          <Button type="button" variant="outline" onClick={() => setEditing({ type: "income" })}><Plus size={16} weight="bold" aria-hidden="true" /> Add income</Button>
          <Button type="button" onClick={() => setEditing({ type: "expense" })}><Plus size={16} weight="bold" aria-hidden="true" /> Add cost</Button>
        </>} />

      {optionsError && <ErrorNote error={optionsError} />}
      {list.failure && <ErrorNote error={list.failure} />}

      <section className="card overflow-hidden">
        <Tabs label="Which entries" value={trash ? "trash" : "kept"} onChange={(tab) => {
          if ((tab === "trash") === trash) return;
          list.setData(null); // the other tab's rows must not show with this tab's buttons
          filter({ trash: tab === "trash" ? "1" : "" });
        }}
          items={[["kept", "Entries"], ["trash", "Trash", data?.trashed]]} />
        <div className="flex flex-wrap items-end gap-3 border-b border-line p-4">
          <SearchInput label="Search entries" placeholder="Name, paid to, bill number, note…" value={list.search} onChange={list.setSearch} className="min-w-52 flex-1" />
          <Select label="Kind" hideLabel value={query.type} onChange={(type) => filter({ type, category: "" })} options={[["", "Every kind"], ...types.map((t) => [t.id, t.label])]} className="w-full sm:w-52" />
          {category && <Select label="Category" hideLabel value={query.category} onChange={(c) => filter({ category: c })} options={[["", "Every category"], ...category]} className="w-full sm:w-48" />}
          <Select label="Paid or not" hideLabel value={query.payment} onChange={(payment) => filter({ payment })} options={[["", "Paid and unpaid"], ["paid", "Paid"], ["unpaid", "Not paid yet"]]} className="w-full sm:w-44" />
          <PeriodFilter value={dates} onChange={onDates} />
          <ClearFilters count={filtersOn} onClear={clear} />
        </div>

        {data && Object.keys(data.totals).length > 0 && (
          <p className="flex flex-wrap gap-x-5 gap-y-1 border-b border-line bg-surface-2 px-5 py-2.5 text-[13px]">
            <span className="text-muted">Totals for what is shown, all pages:</span>
            {types.filter((t) => data.totals[t.id]).map((t) => <span key={t.id}>{t.label}: <strong className="num">{money(data.totals[t.id])}</strong></span>)}
          </p>
        )}

        {!data && list.loading && <TableSkeleton />}
        {!data && !list.loading && <div className="p-5"><Button type="button" variant="outline" onClick={list.load}>Try again</Button></div>}
        {data?.entries.length === 0 && (
          <Empty icon={trash ? Trash : Wallet} title={trash ? "The trash is empty" : filtersOn || query.search ? "Nothing matches" : "No entries yet"}
            text={trash ? "Deleted entries wait here, and don’t count in any total." : filtersOn || query.search ? "Try other filters." : "Add your first cost or income. To start the balance sheet, add your opening balance from “Money moves”."} />
        )}
        {data?.entries.length > 0 && (
          <div className={`overflow-x-auto transition-opacity ${list.loading ? "opacity-50" : ""}`}>
            <table className="table">
              <thead><tr><th>Date</th><th>Entry</th><th>Kind</th><th>Payment</th><th className="!text-right">Amount</th><th className="!text-right">Action</th></tr></thead>
              <tbody>
                {data.entries.map((e) => (
                  <tr key={e.id}>
                    <td data-label="Date" className="num whitespace-nowrap">{dayText(e.day)}</td>
                    <td data-label="Entry"><span className="min-w-0">
                      <strong className="block break-words">{e.title}</strong>
                      <span className="block break-words text-xs text-muted">{[e.categoryLabel, e.party, e.reference && `Ref ${e.reference}`, e.note].filter(Boolean).join(" · ")}</span>
                      <span className="block text-xs text-muted">{trash ? `Deleted by ${e.deletedByName || "an admin"}` : e.updatedByName ? `Changed by ${e.updatedByName}` : `Added by ${e.createdByName || "an admin"}`}</span>
                    </span></td>
                    <td data-label="Kind"><Badge tone={TONE[e.type]}>{e.typeLabel}</Badge></td>
                    <td data-label="Payment"><span>
                      {e.paidOn
                        ? <><Badge tone="green">{MONEY_IN.includes(e.type) ? "Received" : "Paid"}</Badge><span className="block text-xs text-muted">{[methodName(e.method), e.paidOn !== e.day && dayText(e.paidOn)].filter(Boolean).join(" · ")}</span></>
                        : <Badge tone="red">{e.type === "income" ? "To receive" : "To pay"}</Badge>}
                    </span></td>
                    <td data-label="Amount" className={`num whitespace-nowrap text-right text-[15px] font-bold ${MONEY_IN.includes(e.type) ? "text-success" : ""}`}>{MONEY_IN.includes(e.type) ? "+" : "−"}{money(e.amountPaise)}</td>
                    <td data-label="Action">
                      <span className="flex items-center justify-end gap-2">
                        {trash ? (
                          <>
                            <Button type="button" size="sm" variant="outline" onClick={() => act(() => adminApi.restoreEntry(e.id))}><ArrowCounterClockwise size={14} aria-hidden="true" /> Restore</Button>
                            <Button type="button" size="sm" variant="dangerOutline" onClick={() => setRemoving({ entry: e, forever: true })}>Delete for good</Button>
                          </>
                        ) : (
                          <>
                            <Button type="button" size="sm" variant="outline" disabled={!options} aria-label={`Edit ${e.title}`} onClick={() => setEditing(e)}><PencilSimple size={14} aria-hidden="true" /> Edit</Button>
                            <Menu label={`More actions for ${e.title}`}>
                              {!e.paidOn && <><MenuItem Icon={CheckCircle} onClick={() => markPaid(e)}>{e.type === "income" ? "Mark received today" : "Mark paid today"}</MenuItem><MenuDivider /></>}
                              <MenuItem Icon={Trash} danger onClick={() => setRemoving({ entry: e })}>Delete</MenuItem>
                            </Menu>
                          </>
                        )}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && <Pagination page={data.page} pages={data.pages} total={data.total} onPage={list.setPage} />}
      </section>

      {editing && options && <EntryDrawer entry={editing} types={types} methods={options.methods} onSaved={list.load} onClose={() => setEditing(null)} />}
      {removing && (
        <ConfirmDialog
          title={removing.forever ? `Delete “${removing.entry.title}” for good?` : `Delete “${removing.entry.title}”?`}
          confirmLabel={removing.forever ? "Delete for good" : "Move to trash"}
          text={removing.forever ? "This cannot be undone." : `${money(removing.entry.amountPaise)} leaves every total and the balance sheet. You can restore it from the trash.`}
          onConfirm={async () => { await (removing.forever ? adminApi.deleteEntry : adminApi.trashEntry)(removing.entry.id); await list.load(); }}
          onClose={() => setRemoving(null)}
        />
      )}
    </div>
  );
}
