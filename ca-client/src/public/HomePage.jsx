/*
  The front page. Every statement here describes how the product actually works: no invented numbers,
  reviews or promises. Words live in this file; prices and cancellation rules come from the API.
*/
import { useEffect } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight, BookOpenText, Briefcase, CalendarCheck, ChatCircleDots, Compass, CreditCard, EnvelopeSimple, Flag, Lightning,
  ListChecks, MagnifyingGlass, SealCheck, ShieldCheck, Smiley, Target, Trophy, UserCircleDashed,
} from "@phosphor-icons/react";

import { api, query } from "../api/client.js";
import { useFetch } from "../hooks/useFetch.js";
import { useMeta } from "../config/MetaProvider.jsx";
import { useOptions } from "../admin/useOptions.js";
import { Empty, Loaded } from "../admin/ui/kit.jsx";
import SlotCard from "./SlotCard.jsx";
import { useBookingOptions } from "./shared.jsx";

const LEVELS = [
  { key: "foundation", title: "Foundation", Icon: Flag, text: "Starting out, choosing how to study, building the habit." },
  { key: "intermediate", title: "Intermediate", Icon: BookOpenText, text: "Planning two groups, handling weak subjects, preparing for a re-attempt." },
  { key: "articleship", title: "Articleship", Icon: Briefcase, text: "Choosing a firm, managing work and study together." },
  { key: "final", title: "Final", Icon: Trophy, text: "Revision, exam strategy and what comes after qualifying." },
];

const TOPIC_ICONS = {
  study_planning: ListChecks, subject_guidance: BookOpenText, exam_strategy: Target, revision: Lightning,
  articleship: Briefcase, career: Compass, motivation: Smiley, other: ChatCircleDots,
};

const STEPS = [
  { Icon: MagnifyingGlass, title: "Pick a slot", text: "Choose by topic, CA level and time. Read how your guide cleared their exams." },
  { Icon: CreditCard, title: "Book without an account", text: "Share your details, where you are in your preparation and your questions. Then pay, if the slot is paid." },
  { Icon: EnvelopeSimple, title: "Get the details by email", text: "The meeting link arrives by email, with a private link to your booking." },
  { Icon: ChatCircleDots, title: "Ask your questions", text: "The time is yours alone. Your guide has seen your questions beforehand." },
];

const faqs = (policy) => [
  ["Is this a class or a course?", "No. Nobody teaches a syllabus. You book one slot, one to one, and ask about your own situation."],
  ["Do I need an account to book?", "No. You only need your name, email and phone number. You need to sign in only if you want to change your questions or cancel."],
  ["Why don't you show the guide's name?", "So that you choose on what matters: which CA levels and groups they cleared, in how many attempts, and what they can help with. You meet them in the session."],
  ["How do I know the exam record is true?", "Guides enter their own record. Where our team has checked it, the record says so. Otherwise it is marked as shared by the guide."],
  ["How do I join?", "The meeting link, and passcode if there is one, are emailed to you once your booking is confirmed."],
  ["Can I cancel?", policy],
  ["What if the guide or your team cancels?", "You get a full refund, with no fee."],
];

const Heading = ({ eyebrow, title, children, action }) => (
  <div className="flex flex-wrap items-end justify-between gap-3 self-start">
    <div className="max-w-2xl">
      {eyebrow && <p className="text-xs font-extrabold uppercase tracking-[0.12em] text-primary">{eyebrow}</p>}
      <h2 className="mt-1 text-2xl font-extrabold tracking-[-0.01em] sm:text-[28px]">{title}</h2>
      {children && <p className="mt-2 text-sm leading-relaxed text-muted sm:text-base">{children}</p>}
    </div>
    {action}
  </div>
);

const cta = "inline-flex min-h-12 items-center justify-center gap-2 rounded-xl px-5 text-[15px] font-bold transition";

export default function HomePage() {
  const { productName } = useMeta();
  const topics = useOptions().data?.categories || [];
  const booking = useBookingOptions().data;
  const slots = useFetch(() => api(`/guidance-sessions${query({ limit: 6 })}`, { method: "GET" }), "home-slots");
  useEffect(() => { document.title = `${productName} | One-to-one guidance for CA students`; }, [productName]);

  // The general rule, without a price: the exact fee is shown on each slot before paying.
  const policy = !booking ? "The cancellation rule is shown on each slot before you pay."
    : booking.cancellation.enabled
      ? `Yes, up to ${booking.cancellation.cutoffHours} hours before your slot${booking.cancellation.feeValue ? `, with a fee of ${booking.cancellation.feeType === "flat" ? `₹${booking.cancellation.feeValue}` : `${booking.cancellation.feeValue}%`}` : " with a full refund"}. Sign in with your booking email and open My bookings.`
      : "Bookings can't be cancelled by students at the moment. The rule for your slot is shown before you pay.";

  return (
    <div className="grid gap-14 pb-10 sm:gap-20">
      <section className="relative overflow-hidden rounded-3xl bg-panel-to bg-gradient-to-br from-panel-from to-panel-to px-5 py-10 text-panel-ink sm:px-10 sm:py-14 lg:py-20">
        <span aria-hidden="true" className="pointer-events-none absolute -right-24 -top-28 h-80 w-80 rounded-full bg-panel-ink/10" />
        <span aria-hidden="true" className="pointer-events-none absolute -bottom-32 -left-20 h-72 w-72 rounded-full bg-panel-ink/[0.07]" />
        <div className="relative max-w-2xl">
          <p className="inline-block rounded-md bg-mark px-2 py-1 text-xs font-extrabold uppercase tracking-[0.14em] text-mark-ink">One to one guidance for CA students</p>
          <h1 className="mt-4 text-[clamp(30px,6vw,52px)] font-extrabold leading-[1.1] tracking-[-0.02em] !text-panel-ink">Stuck somewhere in your CA journey? Ask someone who has been there.</h1>
          <p className="mt-4 max-w-xl text-base leading-relaxed text-panel-muted sm:text-lg">Book a private slot and ask your own questions: study plans, difficult subjects, exam nerves, articleship and career.</p>
          <div className="mt-7 flex flex-col gap-3 xs:flex-row">
            <Link to="/sessions" className={`${cta} bg-surface text-primary hover:bg-surface-2`}>See available slots<ArrowRight size={18} weight="bold" aria-hidden="true" /></Link>
            <a href="#how" className={`${cta} border-2 border-panel-ink/40 text-panel-ink hover:border-panel-ink`}>How it works</a>
          </div>
          <ul className="mt-7 flex flex-wrap gap-x-5 gap-y-2 text-sm text-panel-muted">
            {["One student per slot", "No account needed to book", "See your guide's exam attempts"].map((point) => (
              <li key={point} className="flex items-center gap-1.5"><ShieldCheck size={16} weight="fill" aria-hidden="true" />{point}</li>
            ))}
          </ul>
        </div>
      </section>

      <section id="how" className="grid scroll-mt-24 gap-6">
        <Heading eyebrow="How it works" title="Four simple steps" />
        <ol className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map(({ Icon, title, text }, i) => (
            <li key={title} className="rounded-2xl border border-line bg-surface p-5">
              <div className="flex items-center justify-between">
                <span className="grid h-11 w-11 place-items-center rounded-xl bg-soft text-primary"><Icon size={22} weight="duotone" aria-hidden="true" /></span>
                <span className="font-display text-3xl font-bold text-soft-line" aria-hidden="true">{i + 1}</span>
              </div>
              <h3 className="mt-4 text-base font-extrabold">{title}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-muted">{text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="grid gap-6">
        <Heading eyebrow="Where are you?" title="Guidance for your CA level" />
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {LEVELS.map(({ key, title, Icon, text }) => (
            <li key={key}>
              <Link to={`/sessions?level=${key}`} className="group flex h-full flex-col gap-3 rounded-2xl border border-line bg-surface p-5 transition hover:border-primary hover:shadow-card">
                <Icon size={28} weight="duotone" className="text-primary" aria-hidden="true" />
                <span className="text-lg font-extrabold text-ink">{title}</span>
                <span className="text-sm leading-relaxed text-muted">{text}</span>
                <span className="mt-auto flex items-center gap-1 text-sm font-bold text-primary">See slots<ArrowRight size={14} weight="bold" className="transition group-hover:translate-x-1" aria-hidden="true" /></span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {topics.length > 0 && (
        <section className="grid gap-6">
          <Heading eyebrow="Topics" title="What can you ask about?" />
          <ul className="grid grid-cols-1 gap-3 xs:grid-cols-2 lg:grid-cols-4">
            {topics.map((t) => {
              const Icon = TOPIC_ICONS[t.key] || ChatCircleDots;
              return (
                <li key={t.key}>
                  <Link to={`/sessions?category=${t.key}`} className="flex h-full min-h-16 items-center gap-3 rounded-xl border border-line bg-surface px-4 py-3 text-sm font-bold text-ink transition hover:border-primary hover:text-primary">
                    <Icon size={22} weight="duotone" className="shrink-0 text-primary" aria-hidden="true" />{t.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <section className="grid gap-6">
        <Heading eyebrow="Open now" title="Next available slots" action={<Link to="/sessions" className="link text-sm">See all slots</Link>} />
        <Loaded query={slots}>
          {({ sessions }) => (sessions.length
            ? <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{sessions.map((s) => <SlotCard key={s.id} slot={s} />)}</ul>
            : <div className="rounded-2xl border border-line bg-surface"><Empty title="No open slots right now">New slots are added by our guides. Please check back soon.</Empty></div>)}
        </Loaded>
      </section>

      <section className="grid items-center gap-6 rounded-3xl border border-line bg-surface p-5 sm:p-8 lg:grid-cols-2">
        <Heading eyebrow="Choose with facts" title="Know your guide's exam journey, not their name">
          Before you book, you see how your guide got through CA: each level and group, the number of attempts, when they cleared it, their articleship and the languages they speak.
        </Heading>
        <ul className="grid gap-3">
          {[
            [ListChecks, "Group-wise record", "Foundation, both Intermediate groups and both Final groups, with attempts."],
            [SealCheck, "Checked or self-shared", "A mark shows when our team has checked a record."],
            [UserCircleDashed, "No names, no popularity contest", "Pick the person whose experience matches your problem."],
          ].map(([Icon, title, text]) => (
            <li key={title} className="flex gap-3.5 rounded-xl bg-surface-2 p-4">
              <Icon size={24} weight="duotone" className="shrink-0 text-primary" aria-hidden="true" />
              <span><b className="block text-sm text-ink">{title}</b><span className="mt-0.5 block text-sm text-muted">{text}</span></span>
            </li>
          ))}
        </ul>
      </section>

      <section className="grid gap-6 lg:grid-cols-3">
        <Heading eyebrow="Questions" title="Good to know" />
        <div className="grid gap-2.5 lg:col-span-2">
          {faqs(policy).map(([question, answer]) => (
            <details key={question} className="group rounded-xl border border-line bg-surface px-4 py-1">
              <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 text-sm font-bold text-ink">
                {question}<span aria-hidden="true" className="text-xl text-primary transition group-open:rotate-45">+</span>
              </summary>
              <p className="pb-3.5 text-sm leading-relaxed text-muted">{answer}</p>
            </details>
          ))}
        </div>
      </section>

      <section className="grid gap-4 md:grid-cols-2">
        <div className="grid content-between gap-4 rounded-2xl border border-soft-line bg-soft p-6">
          <div>
            <h2 className="flex items-center gap-2 text-xl font-extrabold"><CalendarCheck size={24} weight="duotone" className="text-primary" aria-hidden="true" />Ready to ask your questions?</h2>
            <p className="mt-2 text-sm">Find a time that suits you. The slot is yours alone, and booking needs no account.</p>
          </div>
          <Link to="/sessions" className={`${cta} justify-self-start bg-primary text-on-primary hover:bg-primary-hover`}>See available slots</Link>
        </div>
        <div className="grid content-between gap-4 rounded-2xl border border-line bg-surface p-6">
          <div>
            <h2 className="text-xl font-extrabold">Want to guide students?</h2>
            <p className="mt-2 text-sm text-muted">Create an account. Once our team enables guiding for you, add your exam record and open your time slots.</p>
          </div>
          <Link to="/signup" className={`${cta} justify-self-start border-[1.5px] border-field-line text-ink hover:border-primary hover:text-primary`}>Create an account</Link>
        </div>
      </section>
    </div>
  );
}
