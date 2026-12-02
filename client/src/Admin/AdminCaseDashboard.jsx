import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, ArrowRight, CalendarDays, Download, MailWarning, Receipt, TrendingUp, Users, Wallet } from "lucide-react";

import { caseFilesAdminHttp as api, errMsg } from "../arena/api";
import { Badge, Card, Spinner, cx } from "../arena/ui";
import { rupees } from "../caseFiles/content";
import { LoadError, MUTED, Stat, plural, when } from "./caseAdmin/ui.jsx";

/* 30 days of sales as bars: height = money, with the day and amount on hover. Plain SVG, no chart library. */
function SalesChart({ series }) {
  const max = Math.max(1, ...series.map((d) => d.paise));
  const W = 600;
  const H = 150;
  const gap = 4;
  const bar = (W - gap * (series.length - 1)) / series.length;
  const total = series.reduce((n, d) => n + d.paise, 0);
  if (!total) return <p className={cx("py-10 text-center text-sm", MUTED)}>No live sales in the last 30 days yet.</p>;
  return (
    <svg viewBox={`0 0 ${W} ${H + 22}`} role="img" aria-label={`Sales per day for 30 days, ${rupees(total)} in all`} className="h-auto w-full">
      {[0.5, 1].map((f) => <line key={f} x1="0" x2={W} y1={H - H * f} y2={H - H * f} stroke="#e7e5e4" strokeDasharray="3 4" />)}
      {series.map((d, i) => {
        const h = d.paise ? Math.max(3, (d.paise / max) * H) : 0;
        const x = i * (bar + gap);
        return (
          <g key={d.day}>
            <rect x={x} y={0} width={bar} height={H} fill="transparent"><title>{`${d.day}: ${rupees(d.paise)} · ${plural(d.orders, "order")}`}</title></rect>
            {d.paise > 0 ? <rect x={x} y={H - h} width={bar} height={h} rx="2" fill="#0f766e" pointerEvents="none" /> : <rect x={x} y={H - 2} width={bar} height="2" fill="#d6d3d1" pointerEvents="none" />}
          </g>
        );
      })}
      <text x="0" y={H + 16} fontSize="11" fill="#78716c">{series[0].day.slice(5)}</text>
      <text x={W} y={H + 16} fontSize="11" fill="#78716c" textAnchor="end">{series.at(-1).day.slice(5)}</text>
      <text x={W} y="11" fontSize="11" fill="#78716c" textAnchor="end">{rupees(max)} / day max</text>
    </svg>
  );
}

export default function AdminCaseDashboard({ go }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");

  const load = useCallback(() => {
    setError("");
    return api.get("/overview").then(({ data: r }) => setData(r.data)).catch((e) => setError(errMsg(e)));
  }, []);
  useEffect(() => { load(); }, [load]);

  if (error) return <LoadError message={error} retry={load} />;
  if (!data) return <Spinner />;

  const attention = [
    data.mail.failing > 0 && { tone: "rose", Icon: MailWarning, text: `${plural(data.mail.failing, "buyer")} did not get their email`, to: "mail", label: "Fix mail" },
    data.mail.waiting > 0 && { tone: "amber", Icon: MailWarning, text: `${plural(data.mail.waiting, "email")} waiting to go out`, to: "mail", label: "Open mail" },
    data.status.PENDING > 0 && { tone: "amber", Icon: Receipt, text: `${plural(data.status.PENDING, "payment")} pending`, to: "orders", params: { status: "PENDING" }, label: "Review" },
    data.staleUnpaid > 0 && { tone: "slate", Icon: AlertTriangle, text: `${plural(data.staleUnpaid, "unpaid order")} older than 2 days. They can be deleted to keep the list clean.`, to: "orders", params: { status: "FAILED" }, label: "Clean up" },
  ].filter(Boolean);

  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat icon={CalendarDays} label="Today" value={rupees(data.today.paise)} hint={plural(data.today.orders, "order")} tone="teal" />
        <Stat icon={TrendingUp} label="Last 7 days" value={rupees(data.week.paise)} hint={plural(data.week.orders, "order")} />
        <Stat icon={Wallet} label="Last 30 days" value={rupees(data.month.paise)} hint={plural(data.month.orders, "order")} />
        <Stat icon={Receipt} label="All time" value={rupees(data.all.paise)} hint={`${plural(data.all.orders, "sale")} · avg ${rupees(data.all.average)}`} tone="emerald" />
      </div>
      <p className={cx("-mt-2 text-xs", MUTED)}>Live money only, before gateway fees. Test payments, gifts and orders with downloads switched off are left out.</p>

      <div className="grid gap-5 lg:grid-cols-[1.6fr_1fr]">
        <Card className="p-5">
          <h2 className="text-base font-semibold text-stone-900">Sales, last 30 days</h2>
          <div className="mt-3"><SalesChart series={data.series} /></div>
        </Card>
        <Card className="space-y-3 p-5">
          <h2 className="text-base font-semibold text-stone-900">Needs attention</h2>
          {!attention.length ? <p className="rounded-xl bg-emerald-50 px-3 py-3 text-sm font-medium text-emerald-800">All clear. Every paid order has its email.</p> : attention.map((a, i) => (
            <div key={i} className={cx("flex items-start gap-3 rounded-xl border p-3 text-sm", a.tone === "rose" ? "border-rose-200 bg-rose-50" : a.tone === "amber" ? "border-amber-200 bg-amber-50" : "border-stone-200 bg-stone-50")}>
              <a.Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              <p className="min-w-0 flex-1 text-stone-800">{a.text}</p>
              <button type="button" onClick={() => go(a.to, a.params)} className="inline-flex shrink-0 items-center gap-1 font-semibold text-teal-800">{a.label} <ArrowRight className="h-3.5 w-3.5" aria-hidden /></button>
            </div>
          ))}
          <div className="grid grid-cols-2 gap-2 pt-1 text-sm">
            <p className="rounded-xl bg-stone-50 p-3"><Users className="mb-1 h-4 w-4 text-stone-400" aria-hidden /><b className="block text-lg tabular-nums">{data.all.buyers}</b><span className={MUTED}>buyers · {data.repeatBuyers} came back</span></p>
            <p className="rounded-xl bg-stone-50 p-3"><Download className="mb-1 h-4 w-4 text-stone-400" aria-hidden /><b className="block text-lg tabular-nums">{data.downloads}</b><span className={MUTED}>file downloads</span></p>
          </div>
        </Card>
      </div>

      <Card className="p-5">
        <div className="flex items-center justify-between"><h2 className="text-base font-semibold text-stone-900">Where orders come from</h2><button type="button" className="text-sm font-semibold text-teal-800" onClick={() => go("orders", { source: "meta" })}>See Meta orders</button></div>
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          {[["meta", "Meta ads (?aff=meta)"], ["google", "Google ads"], ["organic", "Organic / direct"]].map(([k, label]) => {
            const x = data.sources?.[k] || { started: 0, sales: 0, paise: 0, sentToMeta: 0 };
            return (
              <div key={k} className="rounded-xl bg-stone-50 p-3 text-sm">
                <p className={cx("text-xs font-medium", MUTED)}>{label}</p>
                <b className="block text-lg tabular-nums">{rupees(x.paise)}</b>
                <span className={MUTED}>{plural(x.sales, "sale")} of {plural(x.started, "checkout")}{x.started ? ` · ${Math.round((x.sales / x.started) * 100)}%` : ""}</span>
                {k === "meta" && <span className={cx("mt-0.5 block text-xs", MUTED)}>{x.sentToMeta} reported to Meta by the server</span>}
              </div>
            );
          })}
        </div>
        <p className={cx("mt-2 text-xs", MUTED)}>Live money only. Add <code>?aff=meta</code> to your Meta ad link to mark a visit as a Meta ad.</p>
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card className="p-5">
          <h2 className="text-base font-semibold text-stone-900">Best sellers</h2>
          {!data.top.length ? <p className={cx("mt-3 text-sm", MUTED)}>Nothing sold yet.</p> : (
            <ol className="mt-3 space-y-2.5">
              {data.top.map((t, i) => {
                const max = data.top[0].sold || 1;
                return (
                  <li key={t.title}>
                    <div className="flex items-baseline justify-between gap-3 text-sm"><span className="min-w-0 truncate font-medium text-stone-900">{i + 1}. {t.title}</span><span className={cx("shrink-0 tabular-nums", MUTED)}>{plural(t.sold, "sale")} · {rupees(t.paise)}</span></div>
                    <div className="mt-1 h-2 rounded-full bg-stone-100"><div className="h-2 rounded-full bg-teal-700" style={{ width: `${Math.max(4, (t.sold / max) * 100)}%` }} /></div>
                  </li>
                );
              })}
            </ol>
          )}
        </Card>
        <Card className="p-5">
          <div className="flex items-center justify-between"><h2 className="text-base font-semibold text-stone-900">Latest paid orders</h2><button type="button" className="text-sm font-semibold text-teal-800" onClick={() => go("orders")}>All orders</button></div>
          {!data.recent.length ? <p className={cx("mt-3 text-sm", MUTED)}>No paid orders yet.</p> : (
            <ul className="mt-3 divide-y divide-stone-100">
              {data.recent.map((o) => (
                <li key={o.orderId} className="flex items-start justify-between gap-3 py-2.5 text-sm">
                  <div className="min-w-0"><p className="truncate font-medium text-stone-900">{o.items.map((i) => i.title).join(" + ")}</p><p className={cx("truncate text-xs", MUTED)}>{o.buyer?.name} · {when(o.createdAt)}</p></div>
                  <div className="shrink-0 text-right"><p className="font-semibold tabular-nums">{o.gateway === "manual" ? "Free" : rupees(o.amountPaise)}</p>{o.gateway === "manual" ? <Badge tone="brand">gift</Badge> : o.mode === "test" && <Badge>test</Badge>}</div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
      {(data.testOrders > 0 || data.gifts > 0) && <p className={cx("text-xs", MUTED)}>Also in the database: {plural(data.testOrders, "paid test order")} and {plural(data.gifts, "gift")}. Clear the test ones in Orders → Type → Test.</p>}
    </div>
  );
}
