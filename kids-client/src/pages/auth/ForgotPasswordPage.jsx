import { useState } from "react";
import { Link, useLocation } from "react-router-dom";

import { api } from "../../api/client.js";
import { useAuth } from "../../auth/AuthContext.jsx";
import CodeInput from "../../components/auth/CodeInput.jsx";
import ResendCode from "../../components/auth/ResendCode.jsx";
import AuthLayout from "../../components/layout/AuthLayout.jsx";
import Alert from "../../components/ui/Alert.jsx";
import Button from "../../components/ui/Button.jsx";
import PasswordChecklist from "../../components/ui/PasswordChecklist.jsx";
import PasswordField from "../../components/ui/PasswordField.jsx";
import TextField from "../../components/ui/TextField.jsx";
import { emailError, matchError, onlyErrors, passwordError } from "../../config/validation.js";
import { useChallenge } from "../../hooks/useChallenge.js";
import { useSubmit } from "../../hooks/useSubmit.js";

const backToLogin = <Link to="/login" className="link">Back to log in</Link>;

function EmailStep({ initialEmail, onSent }) {
  const [email, setEmail] = useState(initialEmail);
  const { busy, errors, failure, run } = useSubmit();

  const submit = (event) => {
    event.preventDefault();
    run(
      async () => onSent({ ...(await api("/auth/password/forgot", { body: { email } })), email: email.trim() }),
      onlyErrors({ email: emailError(email) })
    );
  };

  return (
    <AuthLayout title="Forgot password?" subtitle="No worries. We'll email you a code." footer={backToLogin}>
      <form onSubmit={submit} noValidate className="space-y-4">
        {failure && <Alert retryAfter={failure.retryAfter}>{failure.message}</Alert>}
        <TextField label="Email" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" value={email} onChange={setEmail} error={errors.email} />
        <Button block busy={busy}>Send code</Button>
      </form>
    </AuthLayout>
  );
}

function ResetStep({ challenge, onResent, onRestart, onDone }) {
  const [otp, setOtp] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirm] = useState("");
  const { busy, errors, failure, run } = useSubmit();
  const expired = failure?.code === "CHALLENGE_EXPIRED" || failure?.attemptsLeft === 0;

  const submit = (event) => {
    event.preventDefault();
    run(
      async () => {
        await api("/auth/password/reset", { body: { challengeId: challenge.challengeId, otp, password, confirmPassword } });
        onDone();
      },
      onlyErrors({
        otp: /^\d{6}$/.test(otp) ? "" : "Enter the 6-digit code",
        password: passwordError(password),
        confirmPassword: matchError(password, confirmPassword),
      })
    );
  };

  return (
    <AuthLayout title="Set a new password" subtitle={`If ${challenge.email} has an account, we've emailed it a code.`} footer={backToLogin}>
      <form onSubmit={submit} noValidate className="space-y-4">
        {failure && <Alert retryAfter={failure.retryAfter}>{failure.message}</Alert>}
        <CodeInput value={otp} onChange={setOtp} error={errors.otp} />
        <PasswordField label="New password" autoComplete="new-password" value={password} onChange={setPassword} error={errors.password} />
        <PasswordChecklist value={password} />
        <PasswordField label="Confirm new password" autoComplete="new-password" value={confirmPassword} onChange={setConfirm} error={errors.confirmPassword} />
        <Button block busy={busy} disabled={expired}>Reset password</Button>
        {!expired && <ResendCode path="/auth/password/resend" challenge={challenge} onResent={onResent} />}
        <Button type="button" variant="ghost" size="sm" block onClick={onRestart}>Start again</Button>
      </form>
    </AuthLayout>
  );
}

export default function ForgotPasswordPage() {
  const { state } = useLocation();
  const { clear } = useAuth();
  const [challenge, startChallenge, clearChallenge] = useChallenge("reset");
  const [done, setDone] = useState(false);

  if (done) {
    return (
      <AuthLayout title="All set!">
        <div className="space-y-4">
          <Alert tone="success">Your password is updated. All devices have been logged out.</Alert>
          <Button to="/login" block>Log in</Button>
        </div>
      </AuthLayout>
    );
  }

  return challenge ? (
    <ResetStep
      challenge={challenge}
      onResent={startChallenge}
      onRestart={clearChallenge}
      onDone={() => { clearChallenge(); clear(); setDone(true); }}
    />
  ) : (
    <EmailStep initialEmail={state?.email || ""} onSent={startChallenge} />
  );
}
