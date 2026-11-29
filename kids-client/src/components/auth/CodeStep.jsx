import { useState } from "react";

import { api } from "../../api/client.js";
import { useSubmit } from "../../hooks/useSubmit.js";
import Alert from "../ui/Alert.jsx";
import Button from "../ui/Button.jsx";
import Checkbox from "../ui/Checkbox.jsx";
import CodeInput from "./CodeInput.jsx";
import ResendCode from "./ResendCode.jsx";

/* The emailed-code screen shared by sign-up and admin login. */
export default function CodeStep({ challenge, verifyPath, resendPath, submitLabel, offerRemember, onVerified, onResent, onRestart }) {
  const [otp, setOtp] = useState("");
  const [rememberDevice, setRemember] = useState(false);
  const { busy, errors, failure, run } = useSubmit();

  const submit = (event) => {
    event.preventDefault();
    run(
      async () => {
        const body = { challengeId: challenge.challengeId, otp, ...(offerRemember ? { rememberDevice } : {}) };
        onVerified(await api(verifyPath, { body }));
      },
      /^\d{6}$/.test(otp) ? {} : { otp: "Enter the 6-digit code" }
    );
  };

  const expired = failure?.code === "CHALLENGE_EXPIRED" || failure?.attemptsLeft === 0;

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      {failure && <Alert retryAfter={failure.retryAfter}>{failure.message}</Alert>}
      {failure?.code === "EMAIL_TAKEN" && <Button to="/login" variant="outline" block>Go to log in</Button>}
      <CodeInput value={otp} onChange={setOtp} error={errors.otp} />
      {offerRemember && (
        <Checkbox checked={rememberDevice} onChange={setRemember}>Remember this device. Don't tick this on a shared phone or computer.</Checkbox>
      )}
      <Button block busy={busy} disabled={expired}>{submitLabel}</Button>
      {!expired && <ResendCode path={resendPath} challenge={challenge} onResent={onResent} />}
      <Button type="button" variant="ghost" size="sm" block onClick={onRestart}>Start again</Button>
    </form>
  );
}
