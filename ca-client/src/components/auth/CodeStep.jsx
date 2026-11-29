/* "Enter the code we emailed you": used after sign-up and for login codes. */
import { useState } from "react";

import { api } from "../../api/client.js";
import Button from "../ui/Button.jsx";
import OtpInput from "../ui/OtpInput.jsx";
import { FailureAlert } from "../ui/Alert.jsx";
import BackButton from "./BackButton.jsx";
import Heading from "./Heading.jsx";
import ResendCode from "./ResendCode.jsx";

export default function CodeStep({
  challenge, verifyPath, resendPath, extraBody, children, onChallenge, onVerified, onBack, onExpired,
}) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState(null);

  const verify = async (event) => {
    event.preventDefault();
    if (busy) return;
    if (code.length !== 6) return setFailure({ message: "Enter the 6-digit code." });
    setBusy(true);
    setFailure(null);
    try {
      const data = await api(verifyPath, { body: { challengeId: challenge.challengeId, otp: code, ...extraBody } });
      onVerified(data);
    } catch (error) {
      setBusy(false);
      // Expired, used up, or the account now exists: this step is over.
      if (["CHALLENGE_EXPIRED", "EMAIL_TAKEN"].includes(error.code) || error.attemptsLeft === 0) return onExpired(error);
      if (error.code === "INVALID_OTP") setCode("");
      setFailure(error);
    }
  };

  return (
    <form onSubmit={verify} noValidate className="grid gap-4">
      <BackButton onClick={onBack} />
      <Heading title="Check your email">
        Enter the 6-digit code we sent to <b>{challenge.email}</b>.
      </Heading>
      <FailureAlert failure={failure} />
      <OtpInput value={code} onChange={(v) => { setCode(v); setFailure(null); }} disabled={busy} invalid={Boolean(failure)} />
      {children}
      <Button type="submit" busy={busy}>Verify and continue</Button>
      <ResendCode path={resendPath} challenge={challenge} onResent={onChallenge} onExpired={onExpired} />
    </form>
  );
}
