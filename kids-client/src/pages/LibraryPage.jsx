import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowClockwise, DeviceMobile, House, ListBullets, Package, Truck, WarningCircle, XCircle } from "@phosphor-icons/react";

import { ordersApi } from "../api/orders.js";
import { stageOf } from "../components/delivery/orderStatus.js";
import PrintedOrder from "../components/delivery/PrintedOrder.jsx";
import Purchase from "../components/library/Purchase.jsx";
import Alert from "../components/ui/Alert.jsx";
import Button from "../components/ui/Button.jsx";
import { Crumbs, EmptyState } from "../components/ui/PageHero.jsx";
import Spinner from "../components/ui/Spinner.jsx";
import { PRODUCT } from "../config/product.js";

const groupOf = (p) => {
  if (p.kind !== "physical") return "digital";
  const stage = stageOf(p);
  if (stage === "unpaid" || (stage === "awaiting_address" && p.access !== "removed")) return "action";
  if (stage === "delivered") return "delivered";
  return stage === "cancelled" ? "cancelled" : "moving";
};

const TABS = [
  { id: "all", label: "All", Icon: ListBullets },
  { id: "action", label: "Needs you", Icon: WarningCircle },
  { id: "moving", label: "On the way", Icon: Truck },
  { id: "delivered", label: "Delivered", Icon: House },
  { id: "digital", label: "Downloads", Icon: DeviceMobile },
  { id: "cancelled", label: "Cancelled", Icon: XCircle },
];

/* One line of filters that stays under the header while the orders scroll. */
function Filters({ value, count, onChange }) {
  return (
    <div className="sticky top-[4.5rem] z-20 -mx-2 border-b border-line bg-bg/95 px-2 py-2 backdrop-blur sm:mx-0 sm:rounded-b-2xl sm:px-0">
      <div role="group" aria-label="Show orders" className="no-scrollbar flex gap-1.5 overflow-x-auto sm:flex-wrap sm:gap-2">
        {TABS.filter((t) => t.id === "all" || t.id === value || count(t.id) > 0).map(({ id, label, Icon }) => {
          const on = value === id;
          return (
            <button key={id} type="button" aria-pressed={on}
              onClick={(e) => { onChange(id); e.currentTarget.scrollIntoView({ block: "nearest", inline: "nearest" }); }}
              className={`flex h-11 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-sm font-extrabold transition ${on ? "border-primary bg-primary text-on-primary shadow-card" : "border-line bg-surface hover:border-primary"}`}>
              <Icon size={18} weight={on ? "fill" : "duotone"} aria-hidden="true" />
              {label}
              <span className={`grid h-5 min-w-5 place-items-center rounded-full px-1 text-xs ${on ? "bg-surface text-primary" : id === "action" ? "bg-sale text-on-cta" : "bg-surface-2"}`}>{count(id)}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export default function LibraryPage() {
  const [state, setState] = useState({ loading: true });
  const [tab, setTab] = useState("all");
  const navigate = useNavigate();

  const load = useCallback(() => {
    setState((s) => ({ ...s, loading: true, error: null }));
    ordersApi.library().then(
      (r) => setState({ purchases: r.purchases, unpaid: r.unpaid || [], unconfirmed: r.unconfirmed }),
      (error) => setState({ error })
    );
  }, []);

  useEffect(() => { document.title = `My orders | ${PRODUCT.name}`; load(); }, [load]);

  const all = [...(state.unpaid || []), ...(state.purchases || [])];
  // What needs the buyer comes first, then the newest.
  const sorted = [...all].sort((a, b) => (groupOf(b) === "action") - (groupOf(a) === "action") || new Date(b.paidAt || b.createdAt) - new Date(a.paidAt || a.createdAt));
  const count = (id) => (id === "all" ? all.length : all.filter((p) => groupOf(p) === id).length);
  const shown = tab === "all" ? sorted : sorted.filter((p) => groupOf(p) === tab);
  const paid = (orderId) => navigate(`/payment/result?order=${encodeURIComponent(orderId)}`);

  return (
    // Phones keep only a thin edge at the sides, so the orders get the width.
    <div className="mx-auto w-full max-w-3xl px-2 pb-6 pt-3 sm:px-6 sm:pt-5">
      <div className="hidden sm:block"><Crumbs items={[["My orders"]]} /></div>
      <header className="flex items-center justify-between gap-3 px-1 pb-1">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold leading-tight sm:text-3xl">My orders</h1>
          <p className="text-sm text-muted">Track, download, return or rate.</p>
        </div>
        <button type="button" aria-label="Refresh orders" disabled={state.loading} onClick={load} className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-line bg-surface text-primary hover:border-primary disabled:opacity-60">
          <ArrowClockwise size={20} weight="bold" className={state.loading ? "animate-spin" : ""} aria-hidden="true" />
        </button>
      </header>

      {all.length > 0 && <Filters value={tab} count={count} onChange={setTab} />}

      <div className="space-y-2.5 pt-2.5 sm:space-y-4 sm:pt-4">
        {state.error && (
          <div className="space-y-2">
            <Alert retryAfter={state.error.retryAfter}>{state.error.message}</Alert>
            <Button type="button" variant="outline" size="sm" onClick={load}>Try again</Button>
          </div>
        )}
        {state.unconfirmed > 0 && (
          <div className="flex items-start gap-2.5 rounded-2xl bg-sun-soft p-3 text-sm">
            <WarningCircle size={20} weight="fill" className="mt-0.5 shrink-0 text-primary" aria-hidden="true" />
            <p className="min-w-0 flex-1">A recent payment isn't confirmed yet. If you paid, tap refresh in a few minutes. If you didn't finish paying, ignore this.</p>
          </div>
        )}

        {state.loading && !state.purchases && <Spinner full label="Loading your orders" />}

        {shown.map((p) => (p.kind === "physical"
          // Keyed by status too, so a refreshed order is shown afresh.
          ? <PrintedOrder key={`${p.orderId}-${p.status}`} order={p} onPaid={paid} />
          : <Purchase key={p.orderId} purchase={p} />))}

        {!state.loading && state.purchases && shown.length === 0 && (
          all.length === 0 ? (
            <EmptyState Icon={Package} title="No orders yet" text="Your toys and books will appear here.">
              <Button to="/shop" variant="buy">Shop toys & games</Button><Button to="/books" variant="outline">Browse books</Button>
            </EmptyState>
          ) : <EmptyState Icon={Package} title="Nothing here"><Button type="button" onClick={() => setTab("all")}>Show all orders</Button></EmptyState>
        )}
      </div>
    </div>
  );
}
