import { useState } from "react";

import { api } from "../../api/client.js";
import { clock, useCountdown } from "../../hooks/useCountdown.js";

/* "Send a new code", with the server's cooldown shown as a countdown. */
export default function ResendCode({ path, challenge, onResent }) {
  const wait = useCountdown(challenge.resendAt);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState({ text: "", error: false });

  const resend = async () => {
    setBusy(true);
    setMessage({ text: "", error: false });
    try {
      const data = await api(path, { body: { challengeId: challenge.challengeId } });
      onResent({ ...challenge, ...data });
      setMessage({ text: "A new code is on its way.", error: false });
    } catch (error) {
      setMessage({ text: error.message, error: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="text-center text-sm">
      <button type="button" onClick={resend} disabled={busy || wait > 0} className="link min-h-11 disabled:text-muted disabled:no-underline">
        {wait > 0 ? `Resend code in ${clock(wait)}` : "Resend code"}
      </button>
      <p role="status" className={message.error ? "font-bold text-danger" : "text-success"}>{message.text}</p>
    </div>
  );
}
