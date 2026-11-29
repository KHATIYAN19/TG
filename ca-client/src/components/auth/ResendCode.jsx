import { useState } from "react";

import { api } from "../../api/client.js";
import { clock, useCountdown } from "../../hooks/useCountdown.js";

/* `path` is the resend endpoint of the current flow. */
export default function ResendCode({ path, challenge, onResent, onExpired }) {
  const wait = useCountdown(challenge.resendAt);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState({ text: "", error: false });

  const resend = async () => {
    setBusy(true);
    setNote({ text: "", error: false });
    try {
      const data = await api(path, { body: { challengeId: challenge.challengeId } });
      onResent({ ...challenge, expiresAt: data.expiresAt, resendAt: Date.now() + data.resendAfter * 1000 });
      setNote({ text: "A new code is on its way.", error: false });
    } catch (error) {
      if (["CHALLENGE_EXPIRED", "RESEND_LIMIT"].includes(error.code)) return onExpired(error);
      if (error.retryAfter) onResent({ ...challenge, resendAt: Date.now() + error.retryAfter * 1000 });
      setNote({ text: error.message, error: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="text-center text-sm">
      <button type="button" onClick={resend} disabled={busy || wait > 0} className="link min-h-10">
        {wait > 0 ? `Resend code in ${clock(wait)}` : "Send a new code"}
      </button>
      <p role="status" className={note.error ? "text-danger" : "text-success"}>{note.text}</p>
    </div>
  );
}
