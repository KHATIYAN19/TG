/* Shows exactly what will be refunded BEFORE anything is cancelled. */
import { useCallback, useEffect, useState } from "react";

import { api } from "../api/client.js";
import { formatDateTime, formatMoney } from "../lib/format.js";
import Alert, { FailureAlert } from "../components/ui/Alert.jsx";
import Button from "../components/ui/Button.jsx";
import Spinner from "../components/ui/Spinner.jsx";
import { Modal } from "../admin/ui/ActionDialog.jsx";

function Row({ label, value, strong }) {
  return (
    <div className={`flex items-baseline justify-between gap-3 ${strong ? "border-t border-line pt-2.5 text-base font-extrabold text-ink" : "text-sm"}`}>
      <dt>{label}</dt><dd className="whitespace-nowrap tabular-nums">{value}</dd>
    </div>
  );
}

export default function CancelDialog({ booking, onClose, onCancelled }) {
  const [data, setData] = useState(null);
  const [failure, setFailure] = useState(null);
  const [changed, setChanged] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  // Always asked fresh: the rules or the time may have changed since the page loaded.
  const loadQuote = useCallback(async () => {
    try {
      setData(await api(`/me/bookings/${booking.id}/cancel-quote`, { method: "GET", auth: true }));
    } catch (error) {
      setFailure(error);
    }
  }, [booking.id]);
  useEffect(() => { loadQuote(); }, [loadQuote]);

  const confirm = async () => {
    setBusy(true);
    setFailure(null);
    try {
      const result = await api(`/me/bookings/${booking.id}/cancel`, { body: { reason, expectedRefundPaise: data.quote.refundPaise }, auth: true });
      onCancelled(result.booking);
    } catch (error) {
      if (error.code === "QUOTE_CHANGED") {
        setChanged(true);
        await loadQuote();
      } else {
        setFailure(error);
        await loadQuote();
      }
      setBusy(false);
    }
  };

  const quote = data?.quote;

  return (
    <Modal title="Cancel booking" onClose={onClose} busy={busy}>
      <p className="text-sm"><b className="break-words text-ink">{booking.session.title}</b><br />{formatDateTime(booking.session.startsAt)} · {booking.reference}</p>
      <FailureAlert failure={failure} />
      {changed && <Alert tone="warn">The refund amount changed. Please check it again before cancelling.</Alert>}
      {!quote && !failure && <Spinner />}
      {quote && !quote.canCancel && (
        <>
          <Alert tone="warn">{quote.message}</Alert>
          <Button variant="outline" onClick={onClose}>Close</Button>
        </>
      )}
      {quote?.canCancel && (
        <>
          {quote.rescheduled && <Alert tone="success">{quote.message}</Alert>}
          {quote.paidPaise > 0 ? (
            <>
              <dl aria-label="Refund details" className="grid gap-2.5 rounded-xl border border-line p-3.5">
                <Row label="You paid" value={formatMoney(quote.paidPaise)} />
                <Row label={quote.feePaise && quote.feeType === "percent" ? `Cancellation fee (${quote.feeValue}%)` : "Cancellation fee"} value={`− ${formatMoney(quote.feePaise)}`} />
                {quote.alreadyRefundedPaise > 0 && <Row label="Already refunded" value={`− ${formatMoney(quote.alreadyRefundedPaise)}`} />}
                <Row strong label="Refund to you" value={formatMoney(quote.refundPaise)} />
              </dl>
              <p className="text-xs leading-relaxed text-muted">
                {quote.refundPaise === 0 ? "No money will be returned for this cancellation."
                  : data.autoRefund ? "The refund starts as soon as you cancel. It goes back to the payment method you used, usually within 5 to 7 working days."
                    : "Our team will process the refund to the payment method you used and email you when it starts."}
              </p>
            </>
          ) : <p className="text-sm">This was a free booking. Your seat will be given up.</p>}
          {quote.deadline && <p className="text-xs text-muted">You can cancel until {formatDateTime(quote.deadline)}.</p>}
          <div>
            <label htmlFor="cancel-reason" className="label">Reason (optional)</label>
            <textarea id="cancel-reason" rows={2} maxLength={500} className="field !h-auto py-2.5" value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
          <p className="text-sm font-bold text-ink">This can't be undone.</p>
          <div className="grid grid-cols-2 gap-2.5">
            <Button variant="outline" onClick={onClose} disabled={busy}>Keep booking</Button>
            <Button onClick={confirm} busy={busy} className="!bg-danger !text-surface hover:!brightness-90">Cancel booking</Button>
          </div>
        </>
      )}
    </Modal>
  );
}
