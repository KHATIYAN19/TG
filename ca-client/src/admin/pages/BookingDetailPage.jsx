import { Link, useParams } from "react-router-dom";
import { ArrowsClockwise, CurrencyInr, EnvelopeSimple, NotePencil, XCircle } from "@phosphor-icons/react";

import { adminGet } from "../../api/client.js";
import { useFetch } from "../../hooks/useFetch.js";
import { formatDateTime, formatMoney, humanize } from "../../lib/format.js";
import { usePermissions } from "../usePermissions.js";
import {
  BookingBadge, RefundBadge, cancelBookingAction, manualRefundAction, markRefundAction, refundAction, simpleBookingAction,
} from "../bookings.jsx";
import { Badge, Btn, Details, Empty, Loaded, PageHeader, Section } from "../ui/kit.jsx";
import { useAction } from "../ui/useAction.jsx";

export default function BookingDetailPage() {
  const { id } = useParams();
  return <BookingDetail key={id} id={id} />;
}

const REFUND_STATUS = { initiating: ["primary", "Sending"], pending: ["primary", "Processing at gateway"], processed: ["success", "Refunded"], failed: ["danger", "Failed"], unknown: ["warn", "Outcome unknown"] };

function BookingDetail({ id }) {
  const can = usePermissions();
  const query = useFetch(() => adminGet(`/bookings/${id}`), `booking-${id}`);
  const { open, dialog } = useAction(query.reload);

  return (
    <div className="grid gap-5">
      <Loaded query={query}>
        {({ booking: b, cancelOptions, autoRefund, activity }) => {
          const active = ["confirmed", "pending_payment"].includes(b.status);
          const owed = b.cancellation ? Math.max(0, b.cancellation.refundablePaise - (b.paidPaise - b.refundablePaise)) : 0;
          return (
            <>
              <PageHeader back={{ to: "/admin/bookings", label: "All bookings" }} title={`Booking ${b.reference}`}
                subtitle={<><BookingBadge value={b.status} />{b.refundState !== "none" && <RefundBadge value={b.refundState} />}<span>{b.name}</span></>} />

              {owed > 0 && (
                <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warn-line bg-warn-soft px-4 py-3 text-sm text-warn">
                  <b>{formatMoney(owed)} is due to this student.</b>
                  {can.refund && <Btn variant="primary" size="sm" icon={CurrencyInr} onClick={() => open(refundAction(b, { maxPaise: b.refundablePaise, suggestedPaise: owed }))}>Initiate refund</Btn>}
                </div>
              )}

              <div className="flex flex-wrap gap-2">
                {active && can.bookings && <Btn size="sm" variant="danger" icon={XCircle} onClick={() => open(cancelBookingAction(b, cancelOptions, autoRefund, can.refund))}>Cancel booking</Btn>}
                {can.refund && b.refundablePaise > 0 && <Btn size="sm" icon={CurrencyInr} onClick={() => open(refundAction(b, { maxPaise: b.refundablePaise, suggestedPaise: owed || b.refundablePaise }))}>Initiate refund</Btn>}
                {can.refund && b.refundablePaise > 0 && <Btn size="sm" icon={NotePencil} onClick={() => open(manualRefundAction(b, b.refundablePaise))}>Record manual refund</Btn>}
                {b.status === "confirmed" && <Btn size="sm" icon={EnvelopeSimple} onClick={() => open(simpleBookingAction(b, { title: "Resend email", description: `Send the confirmation with the meeting details to ${b.email} again.`, path: "resend-email", done: () => "Email sent." }))}>Resend email</Btn>}
                {b.payment.attempts > 0 && <Btn size="sm" icon={ArrowsClockwise} onClick={() => open(simpleBookingAction(b, { title: "Check payment", description: "Ask the gateway about this payment now.", path: "check-payment", done: (r) => (r.booking.paidAt ? "The gateway shows it is paid." : "The gateway shows no payment.") }))}>Check payment</Btn>}
              </div>

              <div className="grid items-start gap-5 xl:grid-cols-2">
                <Section title="Student">
                  <Details items={[
                    ["Name", b.name],
                    ["Email", b.email],
                    ["Phone", b.phone],
                    ["Account", b.userId && can.read ? <Link className="link" to={`/admin/users/${b.userId}`}>View user</Link> : "Booked without signing in"],
                    ["Preparing for", b.preparingForLabel],
                    ["Where they are", b.stageLabel],
                    ["Their questions", b.questions || "None yet", true],
                  ]} />
                </Section>

                <Section title="Session">
                  <Details items={[
                    ["Title", b.session.id && can.sessions ? <Link className="link" to={`/admin/sessions/${b.session.id}`}>{b.session.title}</Link> : b.session.title, true],
                    ["Guide", b.hostId && can.sessions ? <Link className="link" to={`/admin/users/${b.hostId}/sessions`}>{b.guideName}</Link> : b.guideName],
                    ["When", formatDateTime(b.session.startsAt)],
                    b.rescheduledAt && ["Time changed", formatDateTime(b.rescheduledAt)],
                    ["Confirmation email", b.status === "confirmed" ? (b.meetingSentAt ? `Sent ${formatDateTime(b.meetingSentAt)}` : "Not sent yet") : "—"],
                  ]} />
                </Section>

                <Section title="Payment">
                  <Details items={[
                    ["Amount", b.amountPaise ? formatMoney(b.amountPaise) : "Free"],
                    ["Paid", b.paidPaise ? `${formatMoney(b.paidPaise)} on ${formatDateTime(b.paidAt)}` : "Nothing"],
                    ["Gateway", b.payment.gateway ? `${humanize(b.payment.gateway)}${b.payment.mode ? ` (${b.payment.mode})` : ""}` : "—"],
                    ["Method", b.payment.method],
                    ["Confirmed by", b.payment.confirmedBy],
                    ["Attempts", b.payment.attempts],
                    ["Gateway order ID", b.payment.gatewayOrderId, true],
                    ["Gateway payment ID", b.payment.paymentId, true],
                    b.payment.failureReason && ["Problem", humanize(b.payment.failureReason), true],
                  ]} />
                  {b.duplicatePayments.map((d) => (
                    <div key={d.gatewayOrderId} className="mt-3 grid gap-2 rounded-xl border border-danger-line bg-danger-soft p-3 text-sm text-danger">
                      <p><b>Paid twice:</b> an extra {formatMoney(d.amountPaise)} ({d.gatewayOrderId}). Refunded so far: {formatMoney(d.refundedPaise)}.</p>
                      {can.refund && d.refundedPaise < d.amountPaise && (
                        <Btn size="sm" className="justify-self-start" onClick={() => open(refundAction(b, { maxPaise: d.amountPaise - d.refundedPaise, gatewayOrderId: d.gatewayOrderId, title: "Refund the extra payment" }))}>Refund the extra payment</Btn>
                      )}
                    </div>
                  ))}
                </Section>

                <Section title="Cancellation">
                  {b.cancellation ? (
                    <Details items={[
                      ["Cancelled by", humanize(b.cancellation.by)],
                      ["On", formatDateTime(b.cancellation.at)],
                      ["Paid", formatMoney(b.cancellation.paidPaise)],
                      ["Fee kept", formatMoney(b.cancellation.feePaise)],
                      ["To refund", formatMoney(b.cancellation.refundablePaise)],
                      ["Reason", b.cancellation.reason, true],
                    ]} />
                  ) : (
                    <p className="text-sm text-muted">
                      Not cancelled. Terms at booking: {b.terms?.cancellationEnabled ? `cancel up to ${b.terms.cancelCutoffHours} h before, fee ${b.terms.cancelFeeType === "flat" ? `₹${b.terms.cancelFeeValue}` : `${b.terms.cancelFeeValue}%`}` : "cancellation was off"}.
                    </p>
                  )}
                </Section>

                <Section title="Refunds" className="xl:col-span-2">
                  {b.refunds.length ? (
                    <ul className="grid gap-3">
                      {b.refunds.map((r) => {
                        const [tone, label] = REFUND_STATUS[r.status];
                        const open_ = ["pending", "unknown", "initiating"].includes(r.status);
                        return (
                          <li key={r.refundId} className="grid gap-2 rounded-xl border border-line p-3.5 text-sm">
                            <div className="flex flex-wrap items-center gap-2">
                              <b className="text-base text-ink">{formatMoney(r.amountPaise)}</b>
                              <Badge tone={tone} label={label} />
                              {r.auto && <Badge label="Automatic" />}
                              {r.manual && <Badge label="Recorded manually" />}
                            </div>
                            <p className="break-all text-xs text-muted">{r.refundId}{r.gatewayRefundId ? ` · gateway ${r.gatewayRefundId}` : ""} · {formatDateTime(r.createdAt)}</p>
                            {r.reason && <p className="break-words">{r.reason}</p>}
                            {r.error && <p className="break-words text-danger">{r.error}</p>}
                            {open_ && can.refund && (
                              <div className="flex flex-wrap gap-2">
                                <Btn size="sm" icon={ArrowsClockwise} onClick={() => open(simpleBookingAction(b, { title: "Check status", description: "Ask the gateway how this refund is doing.", path: `refunds/${r.refundId}/check`, done: (x) => `Gateway answer: ${humanize(x.gatewayAnswer)}` }))}>Check status</Btn>
                                {r.status === "unknown" && <Btn size="sm" onClick={() => open(simpleBookingAction(b, { title: "Send again", description: "The gateway is checked first, and the same refund ID is reused, so it cannot be paid twice.", path: `refunds/${r.refundId}/retry`, done: (x) => `Refund is now: ${humanize(x.refund.status)}` }))}>Send again</Btn>}
                                <Btn size="sm" onClick={() => open(markRefundAction(b, r))}>Set result manually</Btn>
                              </div>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  ) : <Empty title="No refunds yet" />}
                </Section>

                {activity?.length > 0 && (
                  <Section title="Admin activity" className="xl:col-span-2">
                    <ol className="grid gap-2.5">
                      {activity.map((log) => (
                        <li key={log.id} className="border-l-2 border-soft-line pl-3 text-sm">
                          <p className="font-bold text-ink">{humanize(log.action)}</p>
                          {log.reason && <p className="break-words">{log.reason}</p>}
                          <p className="break-all text-xs text-muted">{log.actorEmail} · {formatDateTime(log.createdAt)}</p>
                        </li>
                      ))}
                    </ol>
                  </Section>
                )}
              </div>
            </>
          );
        }}
      </Loaded>
      {dialog}
    </div>
  );
}
