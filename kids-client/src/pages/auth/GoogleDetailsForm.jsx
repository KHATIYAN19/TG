import { useState } from "react";

import { api } from "../../api/client.js";
import MobileField from "../../components/auth/MobileField.jsx";
import Alert from "../../components/ui/Alert.jsx";
import Button from "../../components/ui/Button.jsx";
import Checkbox from "../../components/ui/Checkbox.jsx";
import TextField from "../../components/ui/TextField.jsx";
import { nameError, onlyErrors } from "../../config/validation.js";
import { useSubmit } from "../../hooks/useSubmit.js";

export const ADULT_TEXT = "I am a parent or guardian, aged 18 or older.";

/* Last step for someone new who continued with Google. */
export default function GoogleDetailsForm({ pending, onDone, onRestart }) {
  const [name, setName] = useState(pending.name || "");
  const [countryCode, setCountryCode] = useState("+91");
  const [mobile, setMobile] = useState("");
  const [isAdult, setAdult] = useState(false);
  const { busy, errors, failure, run } = useSubmit();

  const submit = (event) => {
    event.preventDefault();
    run(
      async () => {
        const body = { challengeId: pending.challengeId, name, isAdult, countryCode, ...(mobile ? { mobile } : {}) };
        onDone(await api("/auth/google/complete", { body }));
      },
      onlyErrors({ name: nameError(name), isAdult: isAdult ? "" : "Please confirm this to continue" })
    );
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      {failure && <Alert retryAfter={failure.retryAfter}>{failure.message}</Alert>}
      <TextField label="Your name" autoComplete="name" maxLength={80} value={name} onChange={setName} error={errors.name} />
      <MobileField countryCode={countryCode} onCountryCode={setCountryCode} value={mobile} onChange={setMobile} error={errors.mobile} />
      <Checkbox checked={isAdult} onChange={setAdult} error={errors.isAdult}>{ADULT_TEXT}</Checkbox>
      <Button block busy={busy}>Create my account</Button>
      <Button type="button" variant="ghost" size="sm" block onClick={onRestart}>
        {failure?.code === "CHALLENGE_EXPIRED" ? "Start again" : "Use a different account"}
      </Button>
    </form>
  );
}
