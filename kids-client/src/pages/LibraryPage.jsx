import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { DeviceMobile, House, ListBullets, Package, Truck, WarningCircle, XCircle } from "@phosphor-icons/react";

import { ordersApi } from "../api/orders.js";
import { stageOf } from "../components/delivery/orderStatus.js";
import PrintedOrder from "../components/delivery/PrintedOrder.jsx";
import Purchase from "../components/library/Purchase.jsx";
import Alert from "../components/ui/Alert.jsx";
import Button from "../components/ui/Button.jsx";
import PageHero, { EmptyState } from "../components/ui/PageHero.jsx";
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
  { id: "all", label: "All orders", Icon: ListBullets, tone: "bg-grape-soft" },
  { id: "action", label: "Needs you", Icon: WarningCircle, tone: "bg-coral-soft" },
  { id: "moving", label: "On the way", Icon: Truck, tone: "bg-sky-soft" },
  { id: "delivered", label: "Delivered", Icon: House, tone: "bg-mint-soft" },
  { id: "cancelled", label: "Cancelled", Icon: XCircle, tone: "bg-surface-2" },
  { id: "digital", label: "Downloads", Icon: DeviceMobile, tone: "bg-sun-soft" },
];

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
    <>
      <PageHero title="My orders" text="Track parcels, cancel or return items, and rate what you bought." Icon={Package} crumbs={[["My orders"]]} />
      <div className="container-page max-w-5xl space-y-5 py-6">
        {state.error && (
          <div className="space-y-2">
            <Alert retryAfter={state.error.retryAfter}>{state.error.message}</Alert>
            <Button type="button" variant="outline" size="sm" onClick={load}>Try again</Button>
          </div>
        )}
        {state.unconfirmed > 0 && (
          <div className="flex flex-wrap items-center gap-3 rounded-3xl bg-sun-soft p-4 text-sm">
            <p className="min-w-0 flex-1 basis-60">A recent payment isn't confirmed. If you paid, it will show up here shortly. If you didn't finish paying, you can ignore this.</p>
            <Button type="button" variant="outline" size="sm" busy={state.loading} onClick={load}>Refresh</Button>
          </div>
        )}

        {all.length > 0 && (
          <div role="group" aria-label="Show orders" className="no-scrollbar -mx-4 flex gap-3 overflow-x-auto px-4 py-1 sm:mx-0 sm:grid sm:grid-cols-3 sm:px-0 lg:grid-cols-6">
            {TABS.filter((t) => t.id === "all" || count(t.id) > 0).map(({ id, label, Icon, tone }) => (
              <button key={id} type="button" aria-pressed={tab === id} onClick={() => setTab(id)}
                className={`flex w-32 shrink-0 flex-col items-start rounded-2xl border-2 p-3 text-left transition sm:w-auto ${tone} ${tab === id ? "border-primary shadow-card" : "border-transparent hover:border-primary/30"}`}>
                <span className="flex w-full items-center justify-between"><Icon size={22} weight="duotone" className="text-primary" aria-hidden="true" /><span className="font-display text-2xl font-bold">{count(id)}</span></span>
                <span className="mt-1 text-sm font-extrabold">{label}</span>
              </button>
            ))}
          </div>
        )}

        {state.loading && !state.purchases && <Spinner full label="Loading your orders" />}

        <div className="space-y-5">
          {shown.map((p) => (p.kind === "physical"
            // Keyed by status too, so a refreshed order is shown afresh.
            ? <PrintedOrder key={`${p.orderId}-${p.status}`} order={p} onPaid={paid} />
            : <Purchase key={p.orderId} purchase={p} />))}
        </div>

        {!state.loading && state.purchases && shown.length === 0 && (
          all.length === 0 ? (
            <EmptyState Icon={Package} title="No orders yet" text="Your toys and books will appear here.">
              <Button to="/shop" variant="buy">Shop toys & games</Button><Button to="/books" variant="outline">Browse books</Button>
            </EmptyState>
          ) : <EmptyState Icon={Package} title="Nothing here"><Button type="button" onClick={() => setTab("all")}>Show all orders</Button></EmptyState>
        )}
      </div>
    </>
  );
}
