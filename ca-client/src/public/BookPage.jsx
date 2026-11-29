/* The booking form, then payment. The booking is confirmed only when the server hears it from the gateway. */
import { useRef } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Lock } from "@phosphor-icons/react";

import { api } from "../api/client.js";
import { useAuth } from "../auth/AuthProvider.jsx";
import { DEFAULT_DIAL } from "../config/countries.js";
import { useApiForm } from "../hooks/useApiForm.js";
import { useFetch } from "../hooks/useFetch.js";
import { formatDateTime, formatDuration, formatPrice } from "../lib/format.js";
import { bookingSchema } from "../lib/schemas.js";
import { runCheckout } from "../lib/checkoutRunner.js";
import { FailureAlert } from "../components/ui/Alert.jsx";
import Button from "../components/ui/Button.jsx";
import Field, { describedBy } from "../components/ui/Field.jsx";
import PhoneField from "../components/ui/PhoneField.jsx";
import TermsField from "../components/ui/TermsField.jsx";
import TextField from "../components/ui/TextField.jsx";
import { Details, LinkBtn, Loaded, PageHeader, Section } from "../admin/ui/kit.jsx";
import GuideRecord from "../components/guide/GuideRecord.jsx";
import { policyText, saveBookingKey, useBookingOptions } from "./shared.jsx";

export default function BookPage() {
  const { slug } = useParams();
  const session = useFetch(() => api(`/guidance-sessions/${encodeURIComponent(slug)}`, { method: "GET" }), `book-${slug}`);
  const options = useBookingOptions();

  return (
    <div className="mx-auto grid w-full max-w-5xl gap-5 pb-6">
      <PageHeader back={{ to: `/sessions/${slug}`, label: "Back to the session" }} title="Book your slot" subtitle="No account or login needed. Check the details, fill the form and you are done." />
      <Loaded query={session}>
        {({ session: s }) => (
          <Loaded query={options}>
            {(choices) => (s.bookable
              ? <BookingForm session={s} options={choices} reload={session.reload} />
              : (
                <Section>
                  <div className="grid justify-items-start gap-3">
                    <p className="font-bold text-ink">{s.bookingClosedReason}</p>
                    <LinkBtn to="/sessions" variant="primary">Find another slot</LinkBtn>
                  </div>
                </Section>
              ))}
          </Loaded>
        )}
      </Loaded>
    </div>
  );
}

function Choice({ id, label, error, options, ...select }) {
  return (
    <Field id={id} label={label} error={error}>
      <select id={id} className="field !px-2.5" aria-invalid={error ? "true" : undefined} aria-describedby={describedBy(id, error)} {...select}>
        <option value="">Choose one</option>
        {options.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
      </select>
    </Field>
  );
}

function BookingForm({ session: s, options, reload }) {
  const { status, user } = useAuth();
  const navigate = useNavigate();
  const signedIn = status === "authed";
  const done = useRef(false);
  const { register, watch, errors, busy, failure, submit } = useApiForm(bookingSchema, {
    name: user?.name || "", email: user?.email || "", countryCode: user?.countryCode || DEFAULT_DIAL, mobile: user?.mobile || "",
    preparingFor: "", stage: "", questions: "", acceptTerms: false,
  });

  const onSubmit = submit(async (values) => {
    if (done.current) return;
    let data;
    try {
      data = await api("/bookings", { body: { ...values, sessionId: s.id, priceInr: s.priceInr }, auth: signedIn });
    } catch (error) {
      if (["PRICE_CHANGED", "SLOT_TAKEN", "BOOKING_CLOSED", "SESSION_NOT_FOUND"].includes(error.code)) reload();
      throw error;
    }
    // From here a booking exists: whatever happens in the payment window, its status page takes over.
    done.current = true;
    const { reference } = data.booking;
    saveBookingKey(reference, data.key);
    const toStatus = (message) => navigate(`/booking/status?ref=${reference}`, { replace: true, state: message ? { message } : undefined });
    if (!data.checkout) return toStatus();

    try {
      const result = await runCheckout({
        checkout: data.checkout,
        onPaid: async (proof) => {
          await api(`/bookings/${reference}/status`, { body: { key: data.key, proof } }).catch(() => { /* the status page checks again */ });
          return { status: "paid" };
        },
      });
      if (result.status !== "redirect") toStatus(result.status === "failed" ? result.message : "");
    } catch (error) {
      toStatus(error.message);
    }
  });

  const questions = watch("questions") || "";
  const price = formatPrice(s.priceInr);

  return (
    <div className="grid items-start gap-5 lg:grid-cols-3">
      <form onSubmit={onSubmit} noValidate className="order-2 grid min-w-0 gap-5 lg:order-1 lg:col-span-2">
        <Section title="Your details">
          <div className="grid gap-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField id="name" label="Full name" autoComplete="name" error={errors.name?.message} {...register("name")} />
              <TextField id="email" label="Email" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" hint="Your meeting details are sent here." error={errors.email?.message} {...register("email")} />
            </div>
            <PhoneField label="Phone number" error={errors.mobile?.message} dial={watch("countryCode")} countryProps={register("countryCode")} mobileProps={register("mobile")} />
          </div>
        </Section>
        <Section title="About your preparation">
          <div className="grid gap-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Choice id="preparingFor" label="What are you preparing for?" options={options.preparingFor} error={errors.preparingFor?.message} {...register("preparingFor")} />
              <Choice id="stage" label="Where are you right now?" options={options.stages} error={errors.stage?.message} {...register("stage")} />
            </div>
            <Field id="questions" label="Your questions (optional)" error={errors.questions?.message}
              hint={`What would you like to ask? Your guide reads this before you meet. ${questions.length}/${options.maxQuestionsLength}`}>
              <textarea id="questions" rows={5} maxLength={options.maxQuestionsLength} className="field !h-auto py-2.5"
                placeholder={"For example:\n1. How should I divide time between the two groups?\n2. I find audit hard to remember. What helps?"} {...register("questions")} />
            </Field>
          </div>
        </Section>
        <Section>
          <div className="grid gap-4">
            <TermsField error={errors.acceptTerms?.message} {...register("acceptTerms")} />
            <FailureAlert failure={failure} />
            <Button type="submit" busy={busy}>
              {s.priceInr ? <><Lock size={17} weight="bold" aria-hidden="true" />Pay {price} and book</> : "Book for free"}
            </Button>
            {s.priceInr > 0 && <p className="text-center text-xs text-muted">The slot is held for you for {options.holdMinutes} minutes while you pay.</p>}
          </div>
        </Section>
      </form>

      {/* Everything about the booking, on the same page as the form. */}
      <aside className="order-1 grid min-w-0 gap-5 lg:order-2">
        <Section title="Your booking">
          <div className="grid gap-3">
            <p className="break-words font-bold text-ink">{s.title}</p>
            <Details items={[
              ["When", formatDateTime(s.startsAt), true],
              ["Length", formatDuration(s.durationMinutes)],
              ["Format", "One to one"],
              ["Topic", s.categoryLabel],
              ["CA level", s.caLevelLabels.join(", ")],
              ["Where", s.meetingPlatform ? `Online (${s.meetingPlatform})` : "Online"],
              ["Meeting link", "Sent by email"],
            ]} />
            <p className="flex items-baseline justify-between gap-3 border-t border-line pt-3"><span className="text-sm font-bold">To pay</span><span className="text-2xl font-extrabold text-ink">{price}</span></p>
            <p className="text-xs leading-relaxed text-muted">{policyText(options.cancellation, s.priceInr * 100)}</p>
          </div>
        </Section>
        {s.guide && (
          <details className="rounded-2xl border border-line bg-surface p-4 sm:p-5">
            <summary className="cursor-pointer text-base font-extrabold text-ink">Your guide's CA record</summary>
            <div className="mt-3"><GuideRecord guide={s.guide} showAbout={false} /></div>
          </details>
        )}
      </aside>
    </div>
  );
}
