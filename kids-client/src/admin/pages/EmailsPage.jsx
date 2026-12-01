/* Every email the store sent or tried to send: what failed, why, and one place to send it again. */
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowClockwise, CheckCircle, EnvelopeSimple, HourglassMedium, PaperPlaneTilt, WarningCircle } from "@phosphor-icons/react";

import { PRODUCT } from "../../config/product.js";
import { ErrorNote } from "../components/dialogs.jsx";
import { Select } from "../components/fields.jsx";
import { isMoving, MailBadge, nextText, triesText } from "../emails/status.jsx";
import { adminApi } from "../lib/api.js";
import Alert from "../ui/Alert.jsx";
import Button from "../ui/Button.jsx";
import { ClearFilters, dateTime, Empty, PageHeader, Pagination, SearchInput, SelectionBar, Stat, TableSkeleton, Tabs, useRowLink } from "../ui/index.jsx";
import { useList } from "../ui/useList.js";

const fetchEmails = (query) => adminApi.emails({ ...query, limit: 25 });

const VIEWS = [["all", "All"], ["attention", "Needs attention"], ["retrying", "Waiting & retrying"], ["trouble", "Sent after trouble"], ["sent", "Sent"]];
const EMPTY_TEXT = {
  all: ["No emails yet", "Every email the store sends will be listed here."],
  attention: ["Nothing needs you", "No failed email is waiting for you."],
  retrying: ["Nothing is waiting", "No email is queued or being retried."],
  trouble: ["No trouble", "No email needed a second try or had to leave out its files."],
  sent: ["Nothing sent yet", ""],
};
const NONE = { search: "", category: "", kind: "", from: "", to: "", page: 1 };

export default function EmailsPage() {
  const [params, setParams] = useSearchParams();
  const view = VIEWS.some(([id]) => id === params.get("view")) ? params.get("view") : "all";
  const list = useList(fetchEmails, { ...NONE, view });
  const row = useRowLink();
  const { query, data } = list;
  const [selected, setSelected] = useState([]);
  const [working, setWorking] = useState("");
  const [problems, setProblems] = useState([]);

  useEffect(() => { document.title = `Emails | ${PRODUCT.name} admin`; }, []);
  useEffect(() => { setSelected([]); }, [query]);
  // While something is on its way the list keeps itself up to date.
  const moving = data?.emails.some(isMoving);
  const { load, filter } = list;
  useEffect(() => {
    if (!moving) return undefined;
    const timer = setTimeout(load, 5000);
    return () => clearTimeout(timer);
  }, [moving, data, load]);

  const choose = (id) => { setParams(id === "all" ? {} : { view: id }, { replace: true }); filter({ view: id }); };
  const emails = data?.emails || [];
  const overview = data?.overview;
  const service = overview?.service;
  const all = emails.length > 0 && selected.length === emails.length;
  const toggle = (id) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const filtersOn = ["search", "category", "kind", "from", "to"].filter((k) => query[k]).length;

  const bulk = async (action) => {
    setWorking(action);
    setProblems([]);
    try {
      const r = await adminApi.bulkEmails({ ids: selected, action });
      setProblems(r.failures);
      setSelected([]);
      await load();
    } catch (error) {
      list.setFailure(error);
    } finally {
      setWorking("");
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader title="Emails" text="Every email the store sent or tried to send. Open one to see each try, its order, and to send it again."
        actions={<Button type="button" variant="outline" size="sm" busy={list.loading && Boolean(data)} onClick={load}><ArrowClockwise size={14} aria-hidden="true" /> Refresh</Button>} />

      {service && !service.ready && <Alert><strong>The mail service ({service.provider}) isn't set up on this server.</strong> Missing: {service.missing.join(", ") || "its settings"}. Emails will fail until this is fixed.</Alert>}

      {overview && (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
          <Stat icon={WarningCircle} iconTone={overview.counts.attention ? "red" : "green"} label="Needs attention" value={overview.counts.attention} hint="Failed or stopped, not yet handled" />
          <Stat icon={HourglassMedium} iconTone="amber" label="Waiting & retrying" value={overview.counts.retrying} hint="Will go by themselves" />
          <Stat icon={PaperPlaneTilt} iconTone="green" label="Sent, last 24 hours" value={overview.day.sent} hint={`${overview.day.failed} tr${overview.day.failed === 1 ? "y" : "ies"} failed`} />
          {/* Full width on a phone: the addresses need the room. */}
          <div className="col-span-2 grid xl:col-span-1">
            <Stat icon={EnvelopeSimple} iconTone="blue" label="Sending through" value={service.provider === "ses" ? "Amazon SES" : service.provider} hint={<span className="break-all">Orders: {service.from.orders}<br />Account: {service.from.account}</span>} />
          </div>
        </div>
      )}

      {overview?.problems.length > 0 && (
        <section aria-label="Why emails are failing" className="card divide-y divide-line">
          <h2 className="px-5 py-3 text-[15px] font-semibold">Why emails are failing</h2>
          {overview.problems.map((p) => (
            <div key={p.type} className="flex flex-wrap items-start justify-between gap-3 px-5 py-3">
              <div className="min-w-0 flex-1">
                <p className="font-semibold">{p.title} <span className="num text-muted">· {p.count} email{p.count === 1 ? "" : "s"}</span></p>
                <p className="text-muted">{p.fix}</p>
                <p className="mt-1 break-words text-xs text-muted">Latest message: {p.example}</p>
              </div>
              {view !== "attention" && <Button type="button" size="sm" variant="outline" onClick={() => choose("attention")}>Show them</Button>}
            </div>
          ))}
        </section>
      )}

      {problems.length > 0 && <Alert>Not sent again:<ul className="list-disc pl-4">{problems.map((p) => <li key={p.id}><Link to={`/admin/emails/${p.id}`} className="link">{p.to}</Link>: {p.message}</li>)}</ul></Alert>}
      {list.failure && <div className="space-y-2"><ErrorNote error={list.failure} /><Button type="button" variant="outline" size="sm" onClick={load}>Try again</Button></div>}

      <section className="card overflow-hidden">
        <Tabs label="Email views" value={view} onChange={choose} items={VIEWS.map(([id, text]) => [id, text, id === "attention" || id === "retrying" ? overview?.counts[id] || undefined : undefined])} />
        <div className="flex flex-wrap items-center gap-2 p-4">
          <SearchInput className="min-w-60 flex-1" label="Search emails" placeholder="Email address, name, order ID, subject or error" value={list.search} onChange={list.setSearch} />
          <Select hideLabel label="Type" className="w-full sm:w-40" value={query.category} onChange={(v) => filter({ category: v, kind: "" })} options={[["", "Any type"], ["order", "Order emails"], ["account", "Account emails"]]} />
          <Select hideLabel label="Email" className="w-full sm:w-52" value={query.kind} onChange={(v) => filter({ kind: v })} options={[["", "Any email"], ...Object.entries(data?.kinds || {})]} />
          <div className="flex w-full items-center gap-1.5 sm:w-auto">
            <input type="date" aria-label="From date" title="From date" className="field sm:!w-40" value={query.from} max={query.to || undefined} onChange={(e) => filter({ from: e.target.value })} />
            <span className="text-muted">to</span>
            <input type="date" aria-label="To date" title="To date" className="field sm:!w-40" value={query.to} min={query.from || undefined} onChange={(e) => filter({ to: e.target.value })} />
          </div>
          <ClearFilters count={filtersOn} onClear={() => { list.setSearch(""); filter(NONE); }} />
        </div>

        {!data && list.loading && <div className="border-t border-line"><TableSkeleton /></div>}
        {emails.length > 0 && (
          <div className={`overflow-x-auto border-t border-line ${list.loading ? "opacity-60" : ""}`}>
            <table className="table">
              <thead>
                <tr>
                  <th className="w-10"><input type="checkbox" aria-label="Select all on this page" checked={all} onChange={() => setSelected(all ? [] : emails.map((e) => e.id))} /></th>
                  <th>Email</th><th>To</th><th>Status</th><th>What happened</th><th>Created</th>
                </tr>
              </thead>
              <tbody>
                {emails.map((e) => (
                  <tr key={e.id} data-selected={selected.includes(e.id)} {...row(`/admin/emails/${e.id}`)}>
                    <td data-label="Select"><input type="checkbox" aria-label={`Select ${e.subject} to ${e.to}`} checked={selected.includes(e.id)} onChange={() => toggle(e.id)} /></td>
                    <td data-label="Email">
                      <span className="block min-w-0 text-left">
                        <Link to={`/admin/emails/${e.id}`} className="block font-semibold hover:text-primary">{e.label}</Link>
                        <span className="block max-w-64 truncate text-[13px] text-muted">{e.subject || "Written when it is sent"}</span>
                        {e.orderId && <Link to={`/admin/orders/${e.orderId}`} className="block break-all text-[13px] font-medium text-primary hover:underline">{e.orderId}</Link>}
                      </span>
                    </td>
                    <td data-label="To"><span className="block min-w-0"><span className="block font-semibold">{e.name}</span><span className="block max-w-56 break-all text-[13px] text-muted">{e.to}</span></span></td>
                    <td data-label="Status"><span className="block"><MailBadge email={e} /><span className="mt-1 block text-xs text-muted">{triesText(e)}</span></span></td>
                    <td data-label="What happened">
                      <span className="block max-w-72">
                        {e.problem ? <span className="block font-medium text-danger">{e.problem.title}</span>
                          : e.status === "sent" ? <span className="inline-flex items-center gap-1 text-muted"><CheckCircle size={14} weight="fill" className="text-success" aria-hidden="true" /> Accepted {dateTime(e.sentAt)}</span> : <span className="text-muted">—</span>}
                        {e.note && <span className="block text-[13px] text-muted">{e.note}</span>}
                        {nextText(e) && <span className="block text-[13px] text-muted">{nextText(e)}</span>}
                      </span>
                    </td>
                    <td data-label="Created" className="num whitespace-nowrap text-muted">{dateTime(e.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && !list.loading && emails.length === 0 && <div className="border-t border-line"><Empty icon={EnvelopeSimple} title={filtersOn ? "No emails match" : EMPTY_TEXT[view][0]} text={filtersOn ? "Try fewer filters." : EMPTY_TEXT[view][1]} /></div>}
        <Pagination page={data?.page} pages={data?.pages} total={data?.total} onPage={list.setPage} />
      </section>

      <p className="text-[13px] text-muted">“Sent” means the mail service accepted the email. Bounces and spam complaints after that aren't tracked here: see them in the Amazon SES console.</p>

      <SelectionBar count={selected.length} onClear={() => setSelected([])}>
        <Button type="button" size="sm" variant="outline" busy={working === "handled"} disabled={Boolean(working)} onClick={() => bulk("handled")}>Mark handled</Button>
        <Button type="button" size="sm" busy={working === "retry"} disabled={Boolean(working)} onClick={() => bulk("retry")}><PaperPlaneTilt size={14} aria-hidden="true" /> Send again</Button>
      </SelectionBar>
    </div>
  );
}
