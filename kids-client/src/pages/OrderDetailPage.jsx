/* One of the buyer's orders, with everything about it: the same layout as the page shown after paying. */
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { ArrowClockwise, ArrowLeft } from "@phosphor-icons/react";

import { ordersApi } from "../api/orders.js";
import OrderResult from "../components/result/OrderResult.jsx";
import Alert from "../components/ui/Alert.jsx";
import Button from "../components/ui/Button.jsx";
import Spinner from "../components/ui/Spinner.jsx";
import { PRODUCT } from "../config/product.js";

export default function OrderDetailPage() {
  const { orderId } = useParams();
  return <Detail key={orderId} orderId={orderId} />;
}

function Detail({ orderId }) {
  const { hash } = useLocation();
  const navigate = useNavigate();
  const [state, setState] = useState({ loading: true });
  const jumped = useRef(false);

  const load = useCallback(() => {
    setState((s) => ({ ...s, loading: true, error: null }));
    ordersApi.one(orderId).then(
      (r) => setState({ order: r.order }),
      (error) => setState((s) => ({ ...s, loading: false, error }))
    );
  }, [orderId]);
  useEffect(() => { document.title = `Order | ${PRODUCT.name}`; load(); }, [load]);

  // "Add address" in the list lands on the form.
  const ready = Boolean(state.order);
  useEffect(() => {
    if (!ready || jumped.current || !hash) return;
    jumped.current = true;
    requestAnimationFrame(() => document.getElementById(hash.slice(1))?.scrollIntoView({ block: "start" }));
  }, [ready, hash]);

  const changed = (order, moved) => {
    setState({ order });
    if (moved) requestAnimationFrame(() => requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: "instant" })));
  };

  return (
    <div className="mx-auto w-full max-w-2xl space-y-3 px-3 pb-6 pt-2 sm:space-y-4 sm:px-6 sm:pt-5">
      <div className="flex items-center justify-between gap-3">
        <Link to="/library" className="inline-flex min-h-11 items-center gap-1.5 font-extrabold text-primary"><ArrowLeft size={18} weight="bold" aria-hidden="true" /> My orders</Link>
        <button type="button" aria-label="Refresh this order" disabled={state.loading} onClick={load} className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-line bg-surface text-primary disabled:opacity-60">
          <ArrowClockwise size={20} weight="bold" className={state.loading ? "animate-spin" : ""} aria-hidden="true" />
        </button>
      </div>
      {state.error && (
        <div className="space-y-2">
          <Alert retryAfter={state.error.retryAfter}>{state.error.message}</Alert>
          <Button type="button" variant="outline" size="sm" onClick={load}>Try again</Button>
        </div>
      )}
      {!state.order && state.loading && <div className="py-16"><Spinner label="Loading your order" /></div>}
      {state.order && (
        <OrderResult key={state.order.status} order={state.order} mine onChange={changed}
          onPaid={(next) => navigate(`/payment/result?order=${encodeURIComponent(next)}`)} />
      )}
    </div>
  );
}
