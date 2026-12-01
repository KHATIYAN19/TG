/* My orders: a clean list. What needs the buyer comes first; each order opens on its own page. */
import { useCallback, useEffect, useState } from "react";
import { ArrowClockwise, Package, WarningCircle } from "@phosphor-icons/react";
import toast from "react-hot-toast";

import { ordersApi } from "../api/orders.js";
import { useAuth } from "../auth/AuthContext.jsx";
import OrderRow, { isOver, needsBuyer, OrderRowSkeleton } from "../components/orders/OrderRow.jsx";
import Alert from "../components/ui/Alert.jsx";
import Button from "../components/ui/Button.jsx";
import { Crumbs, EmptyState } from "../components/ui/PageHero.jsx";
import { PRODUCT } from "../config/product.js";

const PAGE = 10;
const FILTERS = [
  ["all", "All", () => true],
  ["printed", "Printed", (o) => o.printed && !isOver(o)],
  ["downloads", "Downloads", (o) => o.files > 0],
  ["over", "Cancelled", isOver],
];

/* The last list seen, so coming back from an order shows it at once while it is read again. */
let remembered = null;

function Group({ title, orders }) {
  if (!orders.length) return null;
  return (
    <section aria-label={title || "Orders"} className="space-y-2.5">
      {title && <h2 className="px-1 text-sm font-extrabold uppercase tracking-wide text-muted">{title}</h2>}
      <ul className="space-y-2.5">{orders.map((o) => <OrderRow key={o.orderId} order={o} />)}</ul>
    </section>
  );
}

export default function LibraryPage() {
  const { user } = useAuth();
  const [state, setState] = useState(() => (remembered?.user === user?.email ? { ...remembered.data, loading: true } : { loading: true }));
  const [filter, setFilter] = useState("all");
  const [shown, setShown] = useState(PAGE);
  const [checking, setChecking] = useState(false);
  const [checked, setChecked] = useState("");

  const load = useCallback(() => {
    setState((s) => ({ ...s, loading: true, error: null }));
    ordersApi.list().then(
      (r) => {
        const data = { orders: r.orders, unconfirmed: r.unconfirmed };
        remembered = { user: user?.email, data };
        setState(data);
      },
      (error) => setState((s) => ({ ...s, loading: false, error }))
    );
  }, [user?.email]);

  useEffect(() => { document.title = `My orders | ${PRODUCT.name}`; load(); }, [load]);

  const checkNow = async () => {
    setChecking(true);
    setChecked("");
    try {
      const r = await ordersApi.checkPayments();
      if (r.paid) { toast.success("Payment received."); load(); }
      else setChecked(r.unreachable ? "The payment company didn't answer. Please try again in a moment."
        : r.processing ? "Your bank is still working on it. Please check again shortly."
          : "No payment has arrived yet. If money left your account, don't pay again.");
    } catch (error) {
      setChecked(error.message);
    } finally {
      setChecking(false);
    }
  };

  const all = state.orders || [];
  const counts = Object.fromEntries(FILTERS.map(([id, , match]) => [id, all.filter(match).length]));
  const active = counts[filter] ? filter : "all";
  const matching = all.filter(FILTERS.find(([id]) => id === active)[2]);
  // Only the full list is split in two, so nothing that needs the buyer is ever below the fold of "Show more".
  const todo = active === "all" ? matching.filter(needsBuyer) : [];
  const rest = active === "all" ? matching.filter((o) => !needsBuyer(o)) : matching;
  // A filter that shows everything, or nothing, isn't worth a button.
  const chips = FILTERS.filter(([id]) => id === "all" || (counts[id] > 0 && counts[id] < all.length));

  return (
    <div className="mx-auto w-full max-w-2xl space-y-3 px-3 pb-6 pt-3 sm:px-6 sm:pt-5">
      <div className="hidden sm:block"><Crumbs items={[["My orders"]]} /></div>
      <header className="flex items-center justify-between gap-3 px-1">
        <h1 className="text-2xl font-bold leading-tight sm:text-3xl">My orders</h1>
        <button type="button" aria-label="Refresh orders" disabled={state.loading} onClick={load} className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-line bg-surface text-primary hover:border-primary disabled:opacity-60">
          <ArrowClockwise size={20} weight="bold" className={state.loading ? "animate-spin" : ""} aria-hidden="true" />
        </button>
      </header>

      {chips.length > 1 && (
        <div role="group" aria-label="Show orders" className="flex gap-0.5 rounded-full border border-line bg-surface p-1 min-[360px]:gap-1">
          {chips.map(([id, label]) => (
            <button key={id} type="button" aria-pressed={active === id} onClick={() => { setFilter(id); setShown(PAGE); }}
              className={`h-10 flex-auto whitespace-nowrap rounded-full px-1 text-[0.76rem] font-extrabold transition min-[360px]:px-2 min-[360px]:text-sm ${active === id ? "bg-primary text-on-primary" : "text-muted hover:bg-grape-soft"}`}>
              {label}
            </button>
          ))}
        </div>
      )}

      {state.error && (
        <div className="space-y-2">
          <Alert retryAfter={state.error.retryAfter}>{state.error.message}</Alert>
          <Button type="button" variant="outline" size="sm" onClick={load}>Try again</Button>
        </div>
      )}

      {state.unconfirmed > 0 && (
        <div className="rounded-2xl bg-sun-soft p-3 text-sm">
          <div className="flex items-center gap-2.5">
            <WarningCircle size={20} weight="fill" className="shrink-0 text-primary" aria-hidden="true" />
            <p className="min-w-0 flex-1 font-bold">A recent payment isn't confirmed yet.</p>
            <Button type="button" variant="outline" size="sm" className="shrink-0 !bg-surface !px-3" busy={checking} onClick={checkNow} aria-label="Check payment status">Check</Button>
          </div>
          {checked && !checking && <p role="status" className="mt-2">{checked}</p>}
        </div>
      )}

      {!state.orders && state.loading && (
        <div role="status"><span className="sr-only">Loading your orders</span><ul className="space-y-2.5">{[0, 1, 2, 3].map((i) => <OrderRowSkeleton key={i} />)}</ul></div>
      )}

      <Group title={todo.length ? "Needs your action" : ""} orders={todo} />
      <Group title={todo.length && rest.length ? "Other orders" : ""} orders={rest.slice(0, shown)} />

      {rest.length > shown && <Button type="button" variant="outline" size="sm" block className="!min-h-11" onClick={() => setShown((n) => n + PAGE)}>Show more orders ({rest.length - shown})</Button>}

      {state.orders && all.length === 0 && (
        <EmptyState Icon={Package} title="No orders yet" text="Your toys and books will appear here.">
          <Button to="/shop" variant="buy">Shop toys & games</Button><Button to="/books" variant="outline">Browse books</Button>
        </EmptyState>
      )}
    </div>
  );
}
