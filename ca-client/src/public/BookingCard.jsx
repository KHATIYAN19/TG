/* The meeting details block, shared by the status page and My bookings. */
import { useState } from "react";
import { ArrowSquareOut, Copy, VideoCamera } from "@phosphor-icons/react";

import { Btn, buttonClass } from "../admin/ui/kit.jsx";
import { useToast } from "../admin/ui/Toast.jsx";

export default function MeetingBox({ meeting }) {
  const toast = useToast();
  const [shown, setShown] = useState(false);
  if (!meeting?.url) return <p className="rounded-xl bg-surface-2 px-3 py-2.5 text-sm text-muted">The meeting link will be emailed to you before the session.</p>;
  const copy = async () => {
    try { await navigator.clipboard.writeText(meeting.url); toast("Link copied."); } catch { toast("Couldn't copy. Please select the link.", "error"); }
  };
  return (
    <div className="grid gap-2.5 rounded-xl border border-soft-line bg-soft p-3.5">
      <p className="flex items-center gap-2 text-sm font-extrabold text-ink"><VideoCamera size={18} weight="duotone" aria-hidden="true" />Meeting details</p>
      <p className="break-all text-sm text-ink">{meeting.url}</p>
      {meeting.passcode && (
        <p className="text-sm">Passcode: <b className="text-ink">{shown ? meeting.passcode : "••••••"}</b>{" "}
          <button type="button" className="link" onClick={() => setShown((v) => !v)}>{shown ? "Hide" : "Show"}</button>
        </p>
      )}
      {meeting.instructions && <p className="whitespace-pre-line break-words text-sm">{meeting.instructions}</p>}
      <div className="flex flex-wrap gap-2">
        {meeting.url.startsWith("https://") && (
          <a className={buttonClass("primary", "sm")} href={meeting.url} target="_blank" rel="noopener noreferrer"><ArrowSquareOut size={16} weight="bold" aria-hidden="true" />Join meeting</a>
        )}
        <Btn size="sm" icon={Copy} onClick={copy}>Copy link</Btn>
      </div>
    </div>
  );
}
