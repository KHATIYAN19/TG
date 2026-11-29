import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowSquareOut, Copy, PencilSimple } from "@phosphor-icons/react";

import { adminGet } from "../../api/client.js";
import { useFetch } from "../../hooks/useFetch.js";
import { formatDateTime, formatDuration, formatPrice, humanize } from "../../lib/format.js";
import { usePermissions } from "../usePermissions.js";
import GuideRecord from "../../components/guide/GuideRecord.jsx";
import { canEditSession, sessionActions } from "../sessions/sessionActions.jsx";
import { Badge, Btn, Details, Loaded, LinkBtn, PageHeader, Section, buttonClass } from "../ui/kit.jsx";
import { useToast } from "../ui/Toast.jsx";
import { useAction } from "../ui/useAction.jsx";

export default function SessionDetailPage() {
  const { id } = useParams();
  return <SessionDetail key={id} id={id} />;
}

function SessionDetail({ id }) {
  const can = usePermissions();
  const navigate = useNavigate();
  const toast = useToast();
  const query = useFetch(() => adminGet(`/guidance-sessions/${id}`), `session-${id}`);
  const { open, dialog } = useAction(query.reload);
  const [showPasscode, setShowPasscode] = useState(false);

  const copy = async (text) => {
    try {
      await navigator.clipboard.writeText(text);
      toast("Copied.");
    } catch {
      toast("Couldn't copy. Select the text and copy it yourself.", "error");
    }
  };

  return (
    <div className="grid gap-5">
      <Loaded query={query}>
        {({ session: s, history }) => {
          const actions = sessionActions(s, {
            onDuplicated: (next) => navigate(`/admin/sessions/${next.id}`),
            onPurged: () => navigate(`/admin/users/${s.host.id}/sessions`, { replace: true }),
          });
          // Only ever link out to an https address.
          const safeLink = s.meeting.url.startsWith("https://") ? s.meeting.url : null;
          return (
            <>
              <PageHeader
                back={{ to: `/admin/users/${s.host.id}/sessions`, label: `Sessions of ${s.host.name || "host"}` }}
                title={s.title}
                subtitle={<><Badge value={s.state} /><span>{s.categoryLabel}</span><span>· {formatDateTime(s.startsAt)}</span></>}
              >
                {canEditSession(s) && <LinkBtn to={`/admin/sessions/${s.id}/edit`} icon={PencilSimple}>Edit</LinkBtn>}
              </PageHeader>

              <div className="flex flex-wrap gap-2">
                {actions.map((a) => (
                  <Btn key={a.key} size="sm" icon={a.icon} variant={a.danger ? "danger" : a.key === "approve" ? "primary" : "outline"} onClick={() => open(a.action)}>{a.label}</Btn>
                ))}
              </div>

              {s.statusNote && (
                <div role="status" className="rounded-xl border border-warn-line bg-warn-soft px-4 py-3 text-sm text-warn">
                  <b>Note shown to the host:</b> {s.statusNote}
                </div>
              )}

              <div className="grid items-start gap-5 xl:grid-cols-3">
                <div className="grid min-w-0 gap-5 xl:col-span-2">
                  <Section title="Details">
                    <Details items={[
                      ["What the student can get help with", s.description, true],
                      ["CA levels", s.caLevelLabels.join(", ")],
                      ["Topic", s.categoryLabel],
                      ["Price", formatPrice(s.priceInr)],
                      ["Booking", s.booked ? "Booked by a student" : "Open"],
                    ]} />
                  </Section>

                  <Section title="Guide's CA record (what students see)" actions={<Link className="link text-sm" to={`/admin/users/${s.host.id}/guide-record`}>Open record</Link>}>
                    <GuideRecord guide={s.guide} />
                  </Section>

                  <Section title="Meeting (private)">
                    <div className="grid gap-3">
                      {s.meeting.url ? (
                        <>
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge tone="primary" label={s.meeting.providerLabel} />
                            <Badge tone={s.meeting.verified ? "success" : "warn"} label={s.meeting.verified ? `Verified ${formatDateTime(s.meeting.verifiedAt)}` : "Not verified"} />
                          </div>
                          <p className="break-all rounded-lg bg-surface-2 px-3 py-2 text-sm text-ink">{s.meeting.url}</p>
                          <div className="flex flex-wrap gap-2">
                            {safeLink && <a href={safeLink} target="_blank" rel="noopener noreferrer" className={buttonClass("outline", "sm")}><ArrowSquareOut size={16} weight="bold" aria-hidden="true" />Open to check</a>}
                            <Btn size="sm" icon={Copy} onClick={() => copy(s.meeting.url)}>Copy link</Btn>
                          </div>
                        </>
                      ) : <p className="text-sm text-muted">No meeting link yet. It is needed before publishing.</p>}
                      <Details items={[
                        ["Passcode", s.meeting.passcode && (showPasscode ? s.meeting.passcode : "••••••")],
                        ["Joining instructions", s.meeting.instructions, true],
                      ]} />
                      {s.meeting.passcode && <Btn size="sm" variant="ghost" className="justify-self-start" onClick={() => setShowPasscode((v) => !v)}>{showPasscode ? "Hide passcode" : "Show passcode"}</Btn>}
                    </div>
                  </Section>
                </div>

                <div className="grid min-w-0 gap-5">
                  {can.bookings && (
                    <Section title="Bookings">
                      <div className="grid gap-2 text-sm">
                        <p><b className="text-ink">{s.booked ? "Booked" : "Open"}</b> · one student per slot</p>
                        <LinkBtn to={`/admin/bookings?sessionId=${s.id}`} size="sm" className="justify-self-start">See bookings</LinkBtn>
                        <p className="text-xs text-muted">Cancelling or removing this slot cancels its booking with a full refund.</p>
                      </div>
                    </Section>
                  )}
                  <Section title="Host">
                    <div className="grid gap-2 text-sm">
                      <p className="font-bold text-ink">{s.host.name || "Unknown"}</p>
                      <p className="break-all text-muted">{s.host.email}</p>
                      {s.host.status && <div className="flex gap-2"><Badge value={s.host.role} /><Badge value={s.host.status} /></div>}
                      <div className="flex flex-wrap gap-2 pt-1">
                        {can.read && <LinkBtn to={`/admin/users/${s.host.id}`} size="sm">View user</LinkBtn>}
                        <LinkBtn to={`/admin/users/${s.host.id}/sessions`} size="sm">All their sessions</LinkBtn>
                      </div>
                    </div>
                  </Section>
                  <Section title="Schedule">
                    <Details items={[
                      ["Starts", formatDateTime(s.startsAt), true],
                      ["Ends", formatDateTime(s.endsAt), true],
                      ["Length", formatDuration(s.durationMinutes)],
                      ["Created", formatDateTime(s.createdAt)],
                      ["Updated", formatDateTime(s.updatedAt)],
                      ["Submitted", formatDateTime(s.submittedAt)],
                      ["Published", formatDateTime(s.publishedAt)],
                    ]} />
                  </Section>
                  <Section title="History" actions={can.audit && <Link className="link text-sm" to={`/admin/activity?sessionId=${s.id}`}>Admin log</Link>}>
                    {history.length === 0 && <p className="text-sm text-muted">No history recorded.</p>}
                    <ol className="grid gap-2.5">
                      {history.map((h, i) => (
                        <li key={`${h.at}-${i}`} className="border-l-2 border-soft-line pl-3 text-sm">
                          <p className="font-bold text-ink">{humanize(h.action)}{h.byAdmin ? " (admin)" : ""}</p>
                          {h.note && <p className="break-words">{h.note}</p>}
                          <p className="text-xs text-muted">{h.byName} · {formatDateTime(h.at)}</p>
                        </li>
                      ))}
                    </ol>
                  </Section>
                </div>
              </div>
            </>
          );
        }}
      </Loaded>
      {dialog}
    </div>
  );
}
