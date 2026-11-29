/* One slot, with the guide's full exam record (no name). The meeting link arrives only after booking. */
import { useEffect } from "react";
import { Link, useParams } from "react-router-dom";

import { api } from "../api/client.js";
import { useFetch } from "../hooks/useFetch.js";
import { formatDateTime, formatDuration, formatPrice } from "../lib/format.js";
import { useMeta } from "../config/MetaProvider.jsx";
import GuideRecord from "../components/guide/GuideRecord.jsx";
import { Badge, Details, LinkBtn, Loaded, PageHeader, Section } from "../admin/ui/kit.jsx";
import { policyText, useBookingOptions } from "./shared.jsx";

export default function SessionPage() {
  const { slug } = useParams();
  const { productName } = useMeta();
  const query = useFetch(() => api(`/guidance-sessions/${encodeURIComponent(slug)}`, { method: "GET" }), `session-${slug}`);
  const options = useBookingOptions().data;
  const title = query.data?.session.title;
  useEffect(() => { if (title) document.title = `${title} | ${productName}`; }, [title, productName]);

  return (
    <div className="grid gap-5 pb-6">
      <Loaded query={query}>
        {({ session: s }) => (
          <>
            <PageHeader back={{ to: "/sessions", label: "All open slots" }} title={s.title}
              subtitle={<><Badge tone="primary" label={s.categoryLabel} />{s.caLevelLabels.map((l) => <Badge key={l} label={l} />)}<Badge label="One to one" /></>} />
            <div className="grid items-start gap-5 lg:grid-cols-3">
              <div className="order-2 grid min-w-0 gap-5 lg:order-1 lg:col-span-2">
                <Section title="What you can get help with">
                  <p className="whitespace-pre-line break-words text-sm leading-relaxed">{s.description}</p>
                </Section>
                <Section title="Your guide's CA journey">
                  <GuideRecord guide={s.guide} />
                </Section>
                <Section title="How the slot works">
                  <Details items={[
                    ["Format", "One to one: only you and your guide"],
                    ["Where", s.meetingPlatform ? `Online (${s.meetingPlatform})` : "Online"],
                    ["Before you meet", "Write your questions while booking, so your guide can prepare.", true],
                    ["Meeting link", "Emailed to you once your booking is confirmed.", true],
                  ]} />
                </Section>
              </div>
              <aside className="order-1 min-w-0 lg:sticky lg:top-20 lg:order-2">
                <Section>
                  <div className="grid gap-4">
                    <p className="text-3xl font-extrabold text-ink">{formatPrice(s.priceInr)}</p>
                    <Details items={[
                      ["When", formatDateTime(s.startsAt), true],
                      ["Length", formatDuration(s.durationMinutes)],
                      ["Seats", "Just you"],
                    ]} />
                    {s.bookable
                      ? <LinkBtn to={`/sessions/${s.slug}/book`} variant="primary">Book this slot</LinkBtn>
                      : (
                        <>
                          <p role="status" className="rounded-xl border border-warn-line bg-warn-soft px-3 py-2.5 text-sm font-bold text-warn">{s.bookingClosedReason}</p>
                          <LinkBtn to="/sessions" variant="primary">See other open slots</LinkBtn>
                        </>
                      )}
                    {s.bookable && <p className="text-center text-xs font-bold text-muted">No account needed</p>}
                    {options && <p className="text-xs leading-relaxed text-muted">{policyText(options.cancellation, s.priceInr * 100)}</p>}
                    <Link to="/my-bookings" className="link justify-self-center text-sm">Already booked? See my bookings</Link>
                  </div>
                </Section>
              </aside>
            </div>
          </>
        )}
      </Loaded>
    </div>
  );
}
