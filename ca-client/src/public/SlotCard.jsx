/* One open slot: the topic, the time, and the guide's exam record (never a name). */
import { Link } from "react-router-dom";
import { CalendarBlank, Clock, User } from "@phosphor-icons/react";

import { formatDateTime, formatDuration, formatPrice } from "../lib/format.js";
import { Badge } from "../admin/ui/kit.jsx";
import { GuideHighlights } from "../components/guide/GuideRecord.jsx";

export default function SlotCard({ slot: s }) {
  return (
    <li className="flex min-w-0 flex-col gap-3 rounded-2xl border border-line bg-surface p-4 shadow-card transition hover:border-primary">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="primary" label={s.categoryLabel} />
        {s.caLevelLabels.map((level) => <Badge key={level} label={level} />)}
      </div>
      <div className="min-w-0">
        <h3 className="break-words text-lg font-extrabold leading-snug text-ink"><Link to={`/sessions/${s.slug}`} className="hover:text-primary">{s.title}</Link></h3>
        <p className="mt-1.5 line-clamp-3 break-words text-sm">{s.excerpt}</p>
      </div>
      <GuideHighlights guide={s.guide} />
      <ul className="mt-auto grid gap-1.5 text-sm">
        <li className="flex items-center gap-2"><CalendarBlank size={16} className="shrink-0 text-primary" aria-hidden="true" />{formatDateTime(s.startsAt)}</li>
        <li className="flex items-center gap-2"><Clock size={16} className="shrink-0 text-primary" aria-hidden="true" />{formatDuration(s.durationMinutes)}</li>
        <li className="flex items-center gap-2"><User size={16} className="shrink-0 text-primary" aria-hidden="true" />One to one, only you</li>
      </ul>
      <div className="flex items-center justify-between gap-3 border-t border-line pt-3">
        <span className="text-lg font-extrabold text-ink">{formatPrice(s.priceInr)}</span>
        <Link to={`/sessions/${s.slug}`} className="inline-flex min-h-10 items-center rounded-[10px] bg-primary px-4 text-sm font-bold text-on-primary hover:bg-primary-hover">
          {s.bookable ? "View and book" : "View"}
        </Link>
      </div>
    </li>
  );
}
