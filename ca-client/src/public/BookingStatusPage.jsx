/* Where students land after paying. Keeps asking the server until the payment is settled. */
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { CheckCircle, Clock, XCircle } from "@phosphor-icons/react";

import { api } from "../api/client.js";
import { formatDateTime, formatDuration, formatMoney } from "../lib/format.js";
import { runCheckout } from "../lib/checkoutRunner.js";
import Alert, { FailureAlert } from "../components/ui/Alert.jsx";
import Button from "../components/ui/Button.jsx";
import Spinner from "../components/ui/Spinner.jsx";
import { Details, LinkBtn, Section } from "../admin/ui/kit.jsx";
import MeetingBox from "./BookingCard.jsx";
import { readBookingKey, saveBookingKey } from "./shared.jsx";
import GuideRecord from "../components/guide/GuideRecord.jsx";

const POLL_MS = 5000;
const MAX_POLLS = 24;

const HEAD = {
  confirmed: { Icon: CheckCircle, tone: "text-success", title: "Your slot is booked" },
  pending_payment: { Icon: Clock, tone: "text-warn", title: "Waiting for your payment" },
  expired: { Icon: XCircle, tone: "text-danger", title: "This booking was not paid" },
  cancelled: { Icon: XCircle, tone: "text-danger", title: "This booking is cancelled" },
};

export default function BookingStatusPage() {
  const [search] = useSearchParams();
  const { state, hash } = useLocation();
  const navigate = useNavigate();
  const reference = /^CAB[A-Z0-9]{8}$/.test(search.get("ref") || "") ? search.get("ref") : "";
  // The private link in the email ends in #k=<key>, so the booking opens on any device without a login.
  const linkKey = /^#k=([a-f0-9]{48})$/.exec(hash)?.[1] || null;
  const [openedWith] = useState(() => ({ ref: reference, key: linkKey }));
  const key = (openedWith.ref === reference && openedWith.key) || (reference ? readBookingKey(reference) : null);

  useEffect(() => {
    if (!linkKey || !reference) return;
    saveBookingKey(reference, linkKey);
    // Take the key out of the address bar, so it isn't copied or shared by accident.
    navigate(`/booking/status?ref=${reference}`, { replace: true, state });
  }, [linkKey, reference, navigate, state]);
  const [booking, setBooking] = useState(null);
  const [progress, setProgress] = useState("none");
  const [failure, setFailure] = useState(null);
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState(state?.message || "");
  const polls = useRef(0);
  const timer = useRef(null);

  const refresh = useCallback(async (proof) => {
    clearTimeout(timer.current);
    try {
      const data = await api(`/bookings/${reference}/status`, { body: { key, ...(proof ? { proof } : {}) } });
      setBooking(data.booking);
      setProgress(data.paymentProgress);
      setFailure(null);
      const waiting = data.booking.status === "pending_payment";
      if (waiting && polls.current < MAX_POLLS) {
        polls.current += 1;
        timer.current = setTimeout(() => refresh(), POLL_MS);
      }
    } catch (error) {
      setFailure(error);
    }
  }, [reference, key]);

  useEffect(() => {
    document.title = "Your booking";
    if (key) refresh();
    return () => clearTimeout(timer.current);
  }, [key, refresh]);

  const payAgain = async () => {
    setBusy("pay");
    setFailure(null);
    setNote("");
    try {
      const data = await api(`/bookings/${reference}/pay`, { body: { key } });
      setBooking(data.booking);
      if (data.checkout) {
        const result = await runCheckout({
          checkout: data.checkout,
          onPaid: async (proof) => { await refresh(proof); return { status: "paid" }; },
        });
        if (result.status === "failed") setNote(result.message);
      }
      polls.current = 0;
      if (data.checkout?.type !== "form_post" && data.checkout?.type !== "cashfree") await refresh();
    } catch (error) {
      setFailure(error);
    } finally {
      setBusy("");
    }
  };

  const release = async () => {
    setBusy("release");
    try {
      const data = await api(`/bookings/${reference}/release`, { body: { key } });
      setBooking(data.booking);
      clearTimeout(timer.current);
    } catch (error) {
      setFailure(error);
    } finally {
      setBusy("");
    }
  };

  if (!key) {
    return (
      <div className="mx-auto grid w-full max-w-lg gap-4 pb-6">
        <Section>
          <div className="grid gap-3 text-center">
            <h1 className="text-xl font-extrabold">Find your booking</h1>
            <p className="text-sm text-muted">Open the private link in your confirmation email to see your booking, without logging in. You can also sign in with the email you booked with.{reference && <> Your reference is <b className="text-ink">{reference}</b>.</>}</p>
            <LinkBtn to="/my-bookings" variant="primary">Go to My bookings</LinkBtn>
          </div>
        </Section>
      </div>
    );
  }
  if (!booking) {
    return failure
      ? <div className="mx-auto grid w-full max-w-lg gap-3 pb-6"><FailureAlert failure={failure} /><Button onClick={() => refresh()}>Try again</Button></div>
      : <Spinner label="Checking your booking" />;
  }

  const head = HEAD[booking.status];
  const s = booking.session;

  return (
    <div className="mx-auto grid w-full max-w-2xl gap-4 pb-6">
      <div className="grid justify-items-center gap-2 text-center" role="status">
        <head.Icon size={52} weight="duotone" className={head.tone} aria-hidden="true" />
        <h1 className="text-2xl font-extrabold">{head.title}</h1>
        <p className="text-sm text-muted">Booking reference <b className="text-ink">{booking.reference}</b></p>
      </div>
      {note && booking.status !== "confirmed" && <Alert tone="warn">{note}</Alert>}
      <FailureAlert failure={failure} />

      {booking.status === "confirmed" && (
        <>
          <Alert tone="success">We have emailed these details to {booking.email}.</Alert>
          <MeetingBox meeting={booking.meeting} />
        </>
      )}

      {booking.status === "pending_payment" && (
        <Section>
          <div className="grid gap-3">
            <p className="text-sm">
              {progress === "processing"
                ? "Your bank is still processing the payment. Please don't pay again. This page updates by itself."
                : `If you have paid, wait a moment: this page updates by itself. Your seat is held until ${formatDateTime(booking.holdExpiresAt)}.`}
            </p>
            <div className="grid gap-2 sm:grid-cols-3">
              <Button variant="outline" onClick={() => { polls.current = 0; refresh(); }}>Check again</Button>
              <Button busy={busy === "pay"} disabled={Boolean(busy) || progress === "processing"} onClick={payAgain}>Pay now</Button>
              <Button variant="outline" busy={busy === "release"} disabled={Boolean(busy)} onClick={release}>Give up seat</Button>
            </div>
          </div>
        </Section>
      )}

      {booking.status === "expired" && (
        <Section>
          <div className="grid gap-3">
            <p className="text-sm">No payment was received, so the seat was released. If money left your account, it will be matched automatically and you'll get an email.</p>
            <div className="grid gap-2 sm:grid-cols-2">
              <Button busy={busy === "pay"} onClick={payAgain}>Try paying again</Button>
              <LinkBtn to="/sessions">Browse open slots</LinkBtn>
            </div>
          </div>
        </Section>
      )}

      {booking.status === "cancelled" && booking.cancellation && (
        <Alert tone="warn">
          {booking.cancellation.by === "system" && booking.cancellation.reason ? `${booking.cancellation.reason} ` : ""}
          {booking.cancellation.refundablePaise ? `${formatMoney(booking.cancellation.refundablePaise)} will be refunded to your payment method.` : "No refund is due."}
        </Alert>
      )}

      <Section title="Booking details">
        <Details items={[
          ["Session", s.title, true],
          ["Length", formatDuration(s.durationMinutes)],
          ["When", formatDateTime(s.startsAt)],
          ["Name", booking.name],
          ["Email", booking.email],
          ["Phone", booking.phone],
          ["Preparing for", booking.preparingForLabel],
          ["Where you are", booking.stageLabel],
          ["Amount", booking.amountPaise ? formatMoney(booking.amountPaise) : "Free"],
          ["Your questions", booking.questions, true],
        ]} />
      </Section>
      {booking.guide && (
        <Section title="Your guide's CA record"><GuideRecord guide={booking.guide} showAbout={false} /></Section>
      )}
      <p className="text-center text-sm text-muted">
        To change your questions or cancel, <Link className="link" to="/my-bookings">open My bookings</Link> and sign in with {booking.email}.
      </p>
    </div>
  );
}
