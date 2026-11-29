/* A guide's CA record, shown to students INSTEAD OF a name. `guide` comes from the API ready to show. */
import { Briefcase, CheckCircle, CircleDashed, SealCheck, Translate } from "@phosphor-icons/react";

import { Badge } from "../../admin/ui/kit.jsx";

export function VerifiedBadge({ guide }) {
  return guide.verified ? (
    <span className="inline-flex items-center gap-1 rounded-md bg-success-soft px-2 py-0.5 text-xs font-bold text-success">
      <SealCheck size={14} weight="fill" aria-hidden="true" />Record checked by our team
    </span>
  ) : <Badge label="Shared by the guide" />;
}

/* A few lines for cards and summaries. */
export function GuideHighlights({ guide }) {
  if (!guide) return null;
  return (
    <div className="grid gap-1.5 rounded-xl bg-surface-2 px-3 py-2.5">
      <p className="flex flex-wrap items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-muted">
        Your guide · {guide.currentStatus}
        {guide.verified && <SealCheck size={14} weight="fill" className="text-success" role="img" aria-label="Record checked by our team" />}
      </p>
      <ul className="grid gap-1 text-[13px] leading-snug text-ink">
        {guide.highlights.map((line) => (
          <li key={line} className="flex gap-1.5"><CheckCircle size={14} weight="fill" className="mt-0.5 shrink-0 text-primary" aria-hidden="true" /><span>{line}</span></li>
        ))}
      </ul>
    </div>
  );
}

/* The full record. */
export default function GuideRecord({ guide, showAbout = true }) {
  if (!guide) return <p className="text-sm text-muted">This guide's record is not available.</p>;
  return (
    <div className="grid gap-4">
      <div className="grid gap-1.5">
        <p className="break-words text-base font-extrabold text-ink">{guide.headline}</p>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="primary" label={guide.currentStatus} />
          <VerifiedBadge guide={guide} />
        </div>
      </div>
      {showAbout && <p className="whitespace-pre-line break-words text-sm leading-relaxed">{guide.about}</p>}

      <div>
        <h3 className="label">Exam record</h3>
        <ul className="overflow-hidden rounded-xl border border-line">
          {guide.record.map((r) => (
            <li key={r.label} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-line px-3 py-2.5 last:border-0">
              <span className="flex min-w-0 items-center gap-2 text-sm font-bold text-ink">
                {r.cleared ? <CheckCircle size={17} weight="fill" className="shrink-0 text-success" aria-hidden="true" /> : <CircleDashed size={17} className="shrink-0 text-muted" aria-hidden="true" />}
                {r.label}
              </span>
              <span className="text-sm">
                {r.attemptsText ? <><b className="text-ink">{r.attemptsText}</b>{r.when ? <span className="text-muted"> · {r.when}</span> : null}</> : <span className="text-muted">{r.result}</span>}
              </span>
            </li>
          ))}
        </ul>
      </div>

      <dl className="grid gap-2.5 text-sm">
        <div className="flex gap-2"><dt className="sr-only">Articleship</dt><Briefcase size={17} className="mt-0.5 shrink-0 text-primary" aria-hidden="true" />
          <dd>Articleship: <b className="text-ink">{guide.articleship.status}</b>{guide.articleship.firmType ? ` · ${guide.articleship.firmType}` : ""}</dd></div>
        <div className="flex gap-2"><dt className="sr-only">Speaks</dt><Translate size={17} className="mt-0.5 shrink-0 text-primary" aria-hidden="true" /><dd>Speaks {guide.languages.join(", ")}</dd></div>
      </dl>

      {guide.achievements.length > 0 && (
        <div>
          <h3 className="label">Also</h3>
          <ul className="flex flex-wrap gap-2">{guide.achievements.map((a) => <li key={a}><Badge tone="warn" label={a} /></li>)}</ul>
        </div>
      )}
    </div>
  );
}
