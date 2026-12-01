/* Profit and loss for a period, and the balance sheet as of today. */
import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowsClockwise, Bank, CalendarBlank, ChartLineUp, DownloadSimple, Plus, Receipt, Scales, TrendDown, TrendUp, Wallet } from "@phosphor-icons/react";

import { PRODUCT } from "../../config/product.js";
import { ErrorNote } from "../components/dialogs.jsx";
import { dayText, downloadCsv, money, monthText, periodRange, periodText, profitTone } from "../finance/meta.js";
import PeriodFilter from "../finance/PeriodFilter.jsx";
import { adminApi } from "../lib/api.js";
import Alert from "../ui/Alert.jsx";
import Button from "../ui/Button.jsx";
import { Empty, PageHeader, Panel, Spinner, Stat, Tabs } from "../ui/index.jsx";

/*
  Both statements are lists of rows: [kind, label, paise, key]. They are drawn on screen and written to the
  spreadsheet from the same list, so the two can't differ. kind: head, line, total, grand.
*/
const lines = (items) => items.filter((i) => i.paise !== 0).map((i) => ["line", i.label, i.paise, i.id]);

const pnlRows = (p) => [
  ["head", "Store sales"],
  ["line", `Paid by buyers (${p.orders} ${p.orders === 1 ? "order" : "orders"})`, p.collectedPaise],
  ...lines([
    { id: "refunded", label: "Less: refunds sent", paise: -p.refundedPaise },
    { id: "owed", label: "Less: refunds still to send", paise: -p.owedBackPaise },
    { id: "fees", label: "Replacement fees", paise: p.replacementFeesPaise },
  ]),
  ["total", "Sales", p.salesPaise],
  ["head", "Spend on orders"],
  ...lines(p.orderSpend),
  ["total", "Total order spend", p.orderSpendPaise],
  ["total", "Profit from orders", p.grossProfitPaise],
  ["head", "Other income"],
  ...lines(p.otherIncome),
  ["total", "Total other income", p.otherIncomePaise],
  ["head", "Business costs"],
  ...lines(p.expenses),
  ["total", "Total business costs", p.expensesPaise],
  ["grand", p.netProfitPaise < 0 ? "Net loss" : "Net profit", p.netProfitPaise],
];

const sheetRows = (b) => [
  ["head", "What the business has"],
  ["line", "Cash and bank", b.assets.cashPaise],
  ["line", "Money to receive", b.assets.receivablePaise],
  ["line", "Equipment and other assets (at cost)", b.assets.fixedPaise],
  ["grand", "Total assets", b.assetsPaise],
  ["head", "What the business owes"],
  ["line", "Bills to pay", b.liabilities.billsPaise],
  ["line", "Refunds owed to buyers", b.liabilities.refundsOwedPaise],
  ["line", "Loans still to repay", b.liabilities.loansPaise],
  ["total", "Total owed", b.liabilitiesPaise],
  ["head", "Owner’s share"],
  ["line", "Money put in, less money taken out", b.equity.ownerPaise],
  ["line", "Profit kept in the business (all time)", b.equity.profitPaise],
  ["total", "Total owner’s share", b.equityPaise],
  ["grand", "Owed + owner’s share", b.liabilitiesPaise + b.equityPaise],
];

const CASH = [
  ["fromOrdersPaise", "Received from store orders, after refunds"], ["orderSpendPaise", "Spent on orders"], ["otherIncomePaise", "Other income received"],
  ["expensesPaise", "Business costs paid"], ["assetsBoughtPaise", "Equipment and assets paid for"], ["ownerInPaise", "Put in by owner"],
  ["ownerOutPaise", "Taken out by owner"], ["loanInPaise", "Loans received"], ["loanRepaidPaise", "Loans repaid"],
];
const cashRows = (b) => [...CASH.map(([key, label]) => ["line", label, b.cashMoves[key], key]), ["grand", "Cash and bank now", b.assets.cashPaise]];

const ROW = {
  head: "pt-4 pb-1 text-xs font-semibold uppercase tracking-wide text-muted",
  line: "py-1.5",
  total: "border-t border-line py-2 font-semibold",
  grand: "border-t-2 border-ink/20 py-2.5 text-[15px] font-bold",
};

const Statement = ({ rows, label }) => (
  <table className="w-full" aria-label={label}>
    <tbody>
      {rows.map(([kind, text, paise, key]) => (
        <tr key={key || text}>
          {kind === "head"
            ? <th scope="colgroup" colSpan={2} className={`text-left ${ROW.head}`}>{text}</th>
            : <>
                <th scope="row" className={`pr-4 text-left ${ROW[kind]} ${kind === "line" ? "font-normal" : ""}`}>{text}</th>
                <td className={`num whitespace-nowrap text-right ${ROW[kind]} ${paise < 0 && kind !== "line" ? "text-danger" : ""}`}>{money(paise)}</td>
              </>}
        </tr>
      ))}
    </tbody>
  </table>
);

/* Where the money goes: every kind of cost, biggest first, as bars. */
function Costs({ p }) {
  const items = [
    ...p.orderSpend.map((i) => ({ ...i, id: `order-${i.id}`, label: `Orders: ${i.label.toLowerCase()}` })),
    ...p.expenses,
  ].filter((i) => i.paise > 0).sort((a, b) => b.paise - a.paise);
  if (!items.length) return <Empty icon={Receipt} title="No costs in this period" text="Add business costs, or the spend on each order." />;
  return (
    <ul className="space-y-3">
      {items.map((i) => (
        <li key={i.id}>
          <div className="flex items-baseline justify-between gap-3">
            <span className="min-w-0 break-words">{i.label}</span>
            <span className="num whitespace-nowrap font-semibold">{money(i.paise)} <span className="text-xs font-normal text-muted">{Math.round((i.paise * 100) / p.totalCostPaise)}%</span></span>
          </div>
          <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-surface-2"><span className="block h-full rounded-full bg-primary" style={{ width: `${Math.max(1, (i.paise / items[0].paise) * 100)}%` }} /></span>
        </li>
      ))}
    </ul>
  );
}

const exportCsv = (data) => {
  const rupee = (paise) => (paise / 100).toFixed(2);
  const rows = (list) => list.map(([kind, text, paise]) => (kind === "head" ? [text] : [text, Number(rupee(paise))]));
  downloadCsv(`${PRODUCT.name}-statements-${data.balanceSheet.asOf}.csv`, [
    [`${PRODUCT.name} statements${data.mode === "test" ? " (TEST payments)" : ""}`, "Amounts in rupees"],
    [], ["PROFIT AND LOSS", periodText({ from: data.from, to: data.to })], ...rows(pnlRows(data.profitAndLoss)),
    [], ["BALANCE SHEET", `As of ${dayText(data.balanceSheet.asOf)}`], ...rows(sheetRows(data.balanceSheet)),
    [], ["CASH, ALL TIME"], ...rows(cashRows(data.balanceSheet)),
    [], ["MONTH BY MONTH"], ["Month", "Sales", "Other income", "Order spend", "Business costs", "Profit"],
    ...data.months.map((m) => [monthText(m.month), ...["salesPaise", "otherIncomePaise", "orderSpendPaise", "expensesPaise", "profitPaise"].map((k) => Number(rupee(m[k])))]),
  ]);
};

export default function FinancePage() {
  const [params, setParams] = useSearchParams();
  const period = params.get("period") || "year";
  const mode = params.get("mode") === "test" ? "test" : "live";
  const { from, to } = periodRange(period, params.get("from") || "", params.get("to") || "");
  const [data, setData] = useState(null);
  const [failure, setFailure] = useState(null);
  const [loading, setLoading] = useState(true);
  const [round, setRound] = useState(0);

  useEffect(() => { document.title = `Profit and balance | ${PRODUCT.name} admin`; }, []);
  useEffect(() => {
    let current = true;
    setLoading(true);
    adminApi.financeReport({ from, to, mode }).then(
      (r) => { if (current) { setData(r); setFailure(null); setLoading(false); } },
      (e) => { if (current) { setFailure(e); setLoading(false); } }
    );
    return () => { current = false; };
  }, [from, to, mode, round]);

  const change = useCallback((next) => {
    setParams((p) => {
      const q = new URLSearchParams(p);
      for (const [key, value] of Object.entries(next)) value ? q.set(key, value) : q.delete(key);
      return q;
    }, { replace: true });
  }, [setParams]);
  const onPeriod = (v) => change({ period: v.period, from: v.period === "custom" ? v.from : "", to: v.period === "custom" ? v.to : "" });

  const p = data?.profitAndLoss;
  const sheet = data?.balanceSheet;
  const ordersLink = (view) => `/admin/finance/orders?${new URLSearchParams({ view, period, mode, ...(period === "custom" && { from, to }) })}`;

  return (
    <div className="space-y-5">
      <PageHeader title="Profit and balance" text="What you earned, what you spent, and what the business has and owes."
        actions={<>
          <Button type="button" variant="outline" disabled={!data || loading} onClick={() => exportCsv(data)}><DownloadSimple size={16} aria-hidden="true" /> Download</Button>
          <Button to="/admin/finance/entries?add=income" variant="outline"><Plus size={16} weight="bold" aria-hidden="true" /> Add income</Button>
          <Button to="/admin/finance/entries?add=expense"><Plus size={16} weight="bold" aria-hidden="true" /> Add cost</Button>
        </>} />

      <div className="flex flex-wrap items-end gap-3">
        <PeriodFilter value={{ period, from, to }} onChange={onPeriod} />
        {(data?.hasTest || mode === "test") && (
          <div className="card ml-auto"><Tabs label="Which payments" value={mode} onChange={(m) => change({ mode: m === "test" ? "test" : "" })} items={[["live", "Live"], ["test", "Test"]]} /></div>
        )}
      </div>

      {failure && <div className="space-y-3"><ErrorNote error={failure} /><Button type="button" variant="outline" onClick={() => setRound((n) => n + 1)}><ArrowsClockwise size={16} aria-hidden="true" /> Try again</Button></div>}
      {!data && !failure && <Spinner full label="Adding up the books" />}

      {/* After a failed reload the old figures would belong to another period, so they are hidden. */}
      {data && !failure && (
        <div className={`space-y-5 transition-opacity ${loading ? "opacity-50" : ""}`} aria-busy={loading}>
          {mode === "test" && <Alert tone="warning">Test payments only. Entries you typed by hand are not included here.</Alert>}
          {p.missingSpend > 0 && (
            <Alert tone="warning">
              {p.missingSpend} {p.missingSpend === 1 ? "order has" : "orders have"} no spend entered in this period, so profit looks higher than it is.{" "}
              <Link className="font-semibold underline" to={ordersLink("missing")}>Add the spend</Link>
            </Alert>
          )}

          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Stat icon={TrendUp} iconTone="green" label="Total income" value={money(p.totalIncomePaise)} hint={`Sales ${money(p.salesPaise)} · other ${money(p.otherIncomePaise)}`} />
            <Stat icon={TrendDown} iconTone="amber" label="Total costs" value={money(p.totalCostPaise)} hint={`Orders ${money(p.orderSpendPaise)} · business ${money(p.expensesPaise)}`} />
            <Stat icon={ChartLineUp} iconTone={p.netProfitPaise < 0 ? "red" : "accent"} label={p.netProfitPaise < 0 ? "Net loss" : "Net profit"} value={money(p.netProfitPaise)} tone={profitTone(p.netProfitPaise)}
              hint={p.marginPercent === null ? "No income in this period" : `${p.marginPercent}% of income`} />
            <Stat icon={Wallet} iconTone="blue" label="Cash and bank now" value={money(sheet.assets.cashPaise)} tone={sheet.assets.cashPaise < 0 ? "text-danger" : ""} hint="All time, as these books show it" />
          </div>
          {sheet.assets.cashPaise < 0 && (
            <Alert tone="warning">Cash is below zero. Usually the starting money is missing: <Link className="font-semibold underline" to="/admin/finance/entries?add=owner_in">add the money the business started with</Link>.</Alert>
          )}

          <div className="grid items-start gap-5 lg:grid-cols-2">
            <Panel icon={Receipt} title="Profit and loss" text={periodText({ from, to })}><Statement label="Profit and loss" rows={pnlRows(p)} /></Panel>
            <div className="space-y-5">
              <Panel icon={Scales} title="Balance sheet" text={`As of today, ${dayText(sheet.asOf)}. The period above doesn’t change it.`}>
                <Statement label="Balance sheet" rows={sheetRows(sheet)} />
                {sheet.differencePaise === 0
                  ? <p className="mt-3 text-[13px] font-semibold text-success">Balanced: assets equal what is owed plus the owner’s share.</p>
                  : <div className="mt-3"><Alert>The two sides differ by {money(sheet.differencePaise)}. Please report this.</Alert></div>}
              </Panel>
              <Panel icon={Bank} title="Where the cash came from and went" text="All time"><Statement label="Cash" rows={cashRows(sheet)} /></Panel>
            </div>
          </div>

          <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <Panel icon={CalendarBlank} title="Month by month" flush>
              {data.months.length === 0 ? <Empty icon={CalendarBlank} title="Nothing in this period" /> : (
                <div className="overflow-x-auto border-t border-line">
                  <table className="table">
                    <thead><tr><th>Month</th>{["Sales", "Other income", "Order spend", "Business costs", "Profit"].map((h) => <th key={h} className="!text-right">{h}</th>)}</tr></thead>
                    <tbody>
                      {data.months.map((m) => (
                        <tr key={m.month}>
                          <td data-label="Month"><strong>{monthText(m.month)}</strong></td>
                          {[["Sales", m.salesPaise], ["Other income", m.otherIncomePaise], ["Order spend", m.orderSpendPaise], ["Business costs", m.expensesPaise]].map(([label, paise]) => <td key={label} data-label={label} className="num text-right">{money(paise)}</td>)}
                          <td data-label="Profit" className={`num text-right font-bold ${profitTone(m.profitPaise)}`}>{money(m.profitPaise)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Panel>
            <Panel icon={TrendDown} title="Where the money goes" text={periodText({ from, to })}><Costs p={p} /></Panel>
          </div>

          <Panel title="How these figures are counted">
            <ul className="list-disc space-y-1 pl-5 text-muted">
              <li>An order, its refunds and its spend count on the day the order was paid.</li>
              <li>Order spend is treated as already paid. Costs and income you mark unpaid change profit now, and cash only once paid.</li>
              <li>Equipment is shown at what you paid. Wear and tear (depreciation), unsold stock value and GST are not worked out.</li>
              <li>Deleting an order for good also removes its sale and its spend from these books.</li>
              <li>These are management figures. Ask your accountant before using them for tax filing.</li>
            </ul>
          </Panel>
        </div>
      )}
    </div>
  );
}
