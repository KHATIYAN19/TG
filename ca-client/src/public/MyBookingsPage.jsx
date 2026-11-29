/* A signed-in person's bookings: details, meeting link, questions, cancel and refund status. */
import { useEffect, useState } from "react";
import { PencilSimple, XCircle } from "@phosphor-icons/react";

import { api } from "../api/client.js";
import { useAuth } from "../auth/AuthProvider.jsx";
import { useMeta } from "../config/MetaProvider.jsx";
import { useFetch } from "../hooks/useFetch.js";
import { formatDateTime, formatDuration, formatMoney } from "../lib/format.js";
import { Badge, Btn, Details, Empty, LinkBtn, Loaded, Section } from "../admin/ui/kit.jsx";
import ActionDialog from "../admin/ui/ActionDialog.jsx";
import { useToast } from "../admin/ui/Toast.jsx";
import MeetingBox from "./BookingCard.jsx";
import { GuideHighlights } from "../components/guide/GuideRecord.jsx";
import CancelDialog from "./CancelDialog.jsx";

const TABS = [
  ["upcoming", "Upcoming", (b) => b.upcoming && b.status !== "cancelled"],
  ["past", "Past", (b) => !b.upcoming && b.status !== "cancelled"],
  ["cancelled", "Cancelled", (b) => b.status === "cancelled"],
];
const STATUS = { confirmed: "Confirmed", pending_payment: "Awaiting payment", cancelled: "Cancelled" };

const refundLine = (b) => {
  const due = b.cancellation?.refundablePaise;
  if (b.refundState === "refunded") return ["success", "Refund completed"];
  if (b.refundState === "processing") return ["warn", "Refund in progress"];
  if (due > 0) return ["warn", "Refund will be processed"];
  return null;
};

export default function MyBookingsPage() {
  const { user } = useAuth();
  const { productName } = useMeta();
  const toast = useToast();
  const query = useFetch(() => api("/me/bookings", { method: "GET", auth: true }), `mine-${user.id}`);
  const [tab, setTab] = useState("upcoming");
  const [cancelling, setCancelling] = useState(null);
  const [editing, setEditing] = useState(null);
  useEffect(() => { document.title = `My bookings | ${productName}`; }, [productName]);

  return (
    <div className="mx-auto grid w-full max-w-4xl gap-5 pb-6">
      <div>
        <h1 className="text-2xl font-extrabold tracking-[-0.01em] sm:text-3xl">My bookings</h1>
        <p className="mt-1 break-words text-sm text-muted">Bookings made with {user.email}, or while signed in to this account.</p>
      </div>

      <Loaded query={query}>
        {({ bookings }) => {
          const shown = bookings.filter(TABS.find(([id]) => id === tab)[2]);
          return (
            <div className="grid gap-4">
              <div role="group" aria-label="Show bookings" className="flex flex-wrap gap-2">
                {TABS.map(([id, label, match]) => (
                  <Btn key={id} size="sm" variant={tab === id ? "primary" : "outline"} aria-pressed={tab === id} onClick={() => setTab(id)}>
                    {label} ({bookings.filter(match).length})
                  </Btn>
                ))}
              </div>
              {shown.length === 0 && (
                <Section>
                  <Empty title={`No ${tab} bookings`}>
                    <LinkBtn to="/sessions" variant="primary">Find a guidance session</LinkBtn>
                  </Empty>
                </Section>
              )}
              {(tab === "upcoming" ? [...shown].reverse() : shown).map((b) => {
                const refund = refundLine(b);
                return (
                  <Section key={b.id}>
                    <article className="grid gap-4" aria-label={`Booking ${b.reference}`}>
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h2 className="break-words text-lg font-extrabold">{b.session.title}</h2>
                          <p className="text-sm text-muted">Booking {b.reference} · one to one</p>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <Badge value={b.status === "confirmed" ? "active" : b.status} label={STATUS[b.status]} />
                          {refund && <Badge tone={refund[0]} label={refund[1]} />}
                        </div>
                      </div>
                      {b.meeting && <MeetingBox meeting={b.meeting} />}
                      <GuideHighlights guide={b.guide} />
                      <Details items={[
                        ["When", formatDateTime(b.session.startsAt)],
                        ["Length", formatDuration(b.session.durationMinutes)],
                        ["Name", b.name],
                        ["Phone", b.phone],
                        ["Preparing for", b.preparingForLabel],
                        ["Where you are", b.stageLabel],
                        ["Paid", b.paidPaise ? formatMoney(b.paidPaise) : b.amountPaise ? "Not paid yet" : "Free"],
                        ["Booked on", formatDateTime(b.createdAt)],
                        ["Your questions", b.questions || "None yet", true],
                      ]} />
                      {b.cancellation && (
                        <div className="rounded-xl border border-line bg-surface-2 p-3.5 text-sm">
                          <p className="font-bold text-ink">
                            Cancelled {b.cancellation.by === "student" ? "by you" : b.cancellation.by === "admin" ? "by our team" : "automatically"} on {formatDateTime(b.cancellation.at)}
                          </p>
                          {b.cancellation.reason && <p className="mt-1 break-words">{b.cancellation.reason}</p>}
                          {b.cancellation.paidPaise > 0 && (
                            <p className="mt-1">Paid {formatMoney(b.cancellation.paidPaise)} · Fee {formatMoney(b.cancellation.feePaise)} · Refund {formatMoney(b.cancellation.refundablePaise)}</p>
                          )}
                          {b.refunds.map((r, i) => <p key={i} className="mt-1">{formatMoney(r.amountPaise)}: {r.status === "completed" ? "refund completed" : "refund in progress"} ({formatDateTime(r.at)})</p>)}
                        </div>
                      )}
                      {(b.canEditQuestions || (b.status === "confirmed" && b.upcoming)) && (
                        <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
                          {b.canEditQuestions && <Btn size="sm" icon={PencilSimple} onClick={() => setEditing(b)}>Edit my questions</Btn>}
                          {b.cancel.canCancel
                            ? <Btn size="sm" variant="danger" icon={XCircle} onClick={() => setCancelling(b)}>Cancel booking</Btn>
                            : <span className="text-xs text-muted">{b.cancel.message}</span>}
                        </div>
                      )}
                    </article>
                  </Section>
                );
              })}
            </div>
          );
        }}
      </Loaded>

      {cancelling && (
        <CancelDialog
          booking={cancelling}
          onClose={() => { setCancelling(null); query.reload(); }}
          onCancelled={() => { setCancelling(null); setTab("cancelled"); toast("Booking cancelled. We've emailed you the details."); query.reload(); }}
        />
      )}
      {editing && (
        <ActionDialog
          action={{
            title: "Your questions",
            description: "Your guide reads these before you meet.",
            confirmLabel: "Save",
            fields: [{ name: "questions", label: "Questions", type: "textarea", maxLength: 2000, initial: editing.questions }],
            submit: (v) => api(`/me/bookings/${editing.id}/questions`, { method: "PATCH", body: v, auth: true }),
          }}
          onClose={() => setEditing(null)}
          onDone={() => { setEditing(null); toast("Questions saved."); query.reload(); }}
        />
      )}
    </div>
  );
}
