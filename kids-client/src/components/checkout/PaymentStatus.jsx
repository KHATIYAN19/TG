/*
  "Has my payment arrived?" One panel, wherever it is asked. The button never leaves the screen: it
  turns while the question is out, and every answer says what was found and when.
*/
import { useState } from "react";
import { ArrowsClockwise, CircleNotch } from "@phosphor-icons/react";

import { checkoutApi } from "../../api/checkout.js";
import { ordersApi } from "../../api/orders.js";
import Alert from "../ui/Alert.jsx";
import Button from "../ui/Button.jsx";

const clockTime = (at) => new Date(at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", second: "2-digit" });

/* What the last answer means, in plain words. */
export const paymentAnswer = (state, progress) =>
  state === "failed" ? "The payment company says this payment didn't go through."
    : progress === "processing" ? "Your bank is still working on this payment."
      : "We haven't received a payment for this order yet.";

export default function PaymentStatus({ state, progress, checking, checkedAt, auto, error, onCheck }) {
  return (
    <div className="space-y-2.5 rounded-2xl border border-line bg-surface p-3 text-left shadow-card sm:p-4">
      <div role="status" aria-live="polite" className="min-h-11">
        {checking ? <p className="flex items-center gap-2 font-extrabold"><CircleNotch size={18} weight="bold" className="shrink-0 animate-spin text-primary" aria-hidden="true" /> Asking your bank…</p> : (
          <>
            {checkedAt && <p className="font-extrabold">{paymentAnswer(state, progress)}</p>}
            {checkedAt && <p className="text-sm text-muted">Checked at {clockTime(checkedAt)}{auto ? " · we'll keep checking" : ""}</p>}
          </>
        )}
      </div>
      {error && !checking && <Alert retryAfter={error.retryAfter}>{error.message}</Alert>}
      <Button type="button" block className="!min-h-12" busy={checking} onClick={onCheck}>
        {!checking && <ArrowsClockwise size={20} weight="bold" aria-hidden="true" />} Check payment status
      </Button>
    </div>
  );
}

/* On a saved order that still shows "unpaid": for someone who has already paid. */
export function AlreadyPaid({ orderId, orderKey, onResult }) {
  const [view, setView] = useState(null); // { state, progress, checkedAt } | { error }
  const [checking, setChecking] = useState(false);

  const check = async () => {
    setChecking(true);
    try {
      const r = await (orderKey ? checkoutApi.verify(orderId, orderKey) : ordersApi.verify(orderId));
      setView({ state: r.state, progress: r.progress, checkedAt: Date.now() });
      if (r.state === "paid") onResult(r.order);
    } catch (error) {
      setView({ error });
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="space-y-2">
      <Button type="button" variant="outline" size="sm" block className="!min-h-11" busy={checking} onClick={check}>
        {!checking && <ArrowsClockwise size={18} weight="bold" aria-hidden="true" />} {checking ? "Asking your bank…" : "Already paid? Check status"}
      </Button>
      {!checking && view?.checkedAt && view.state !== "paid" && (
        <p role="status" className="rounded-xl bg-sun-soft p-2.5 text-sm"><strong>{paymentAnswer(view.state, view.progress)}</strong> If money left your account, don't pay again. Checked at {clockTime(view.checkedAt)}.</p>
      )}
      {!checking && view?.error && <Alert retryAfter={view.error.retryAfter}>{view.error.message}</Alert>}
    </div>
  );
}
