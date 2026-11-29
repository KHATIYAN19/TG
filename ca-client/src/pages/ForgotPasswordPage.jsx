import { useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import { api } from "../api/client.js";
import { useApiForm } from "../hooks/useApiForm.js";
import { saveStep, toChallenge, useStoredStep } from "../hooks/useStoredStep.js";
import { forgotSchema, resetSchema } from "../lib/schemas.js";
import AuthLayout from "../components/auth/AuthLayout.jsx";
import BackButton from "../components/auth/BackButton.jsx";
import Heading from "../components/auth/Heading.jsx";
import ResendCode from "../components/auth/ResendCode.jsx";
import Alert, { FailureAlert } from "../components/ui/Alert.jsx";
import Button from "../components/ui/Button.jsx";
import OtpInput from "../components/ui/OtpInput.jsx";
import PasswordField from "../components/ui/PasswordField.jsx";
import PasswordRules from "../components/ui/PasswordRules.jsx";
import TextField from "../components/ui/TextField.jsx";

/* Step 1: email. Step 2: the emailed code and a new password. */
export default function ForgotPasswordPage() {
  const [challenge, setChallenge] = useStoredStep("reset");
  const [notice, setNotice] = useState("");

  return (
    <AuthLayout pageTitle="Reset your password">
      {challenge ? (
        <NewPasswordForm
          challenge={challenge}
          onChallenge={setChallenge}
          onRestart={(message = "") => { setChallenge(null); setNotice(message); }}
        />
      ) : (
        <EmailForm notice={notice} onSent={(next) => { setNotice(""); setChallenge(next); }} />
      )}
    </AuthLayout>
  );
}

function EmailForm({ notice, onSent }) {
  const { state } = useLocation();
  const navigate = useNavigate();
  const { register, errors, busy, failure, submit } = useApiForm(forgotSchema, { email: state?.email || "" });

  const onSubmit = submit(async (values) => {
    const data = await api("/auth/password/forgot", { body: values });
    onSent(toChallenge(data, values.email));
  });

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-4">
      <BackButton onClick={() => navigate("/login")}>Back to log in</BackButton>
      <Heading title="Reset your password">Enter your account email. We'll send a 6-digit code to choose a new password.</Heading>
      {notice && <Alert>{notice}</Alert>}
      <FailureAlert failure={failure} />
      <TextField id="email" label="Email" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" error={errors.email?.message} {...register("email")} />
      <Button type="submit" busy={busy}>Send me a code</Button>
    </form>
  );
}

function NewPasswordForm({ challenge, onChallenge, onRestart }) {
  const navigate = useNavigate();
  const [code, setCode] = useState("");
  const [codeError, setCodeError] = useState(false);
  const { register, watch, errors, busy, failure, setFailure, submit } = useApiForm(resetSchema, {
    password: "", confirmPassword: "",
  });

  const onSubmit = submit(async ({ password, confirmPassword }) => {
    if (code.length !== 6) {
      setCodeError(true);
      setFailure({ message: "Enter the 6-digit code from your email." });
      return;
    }
    try {
      const data = await api("/auth/password/reset", {
        body: { challengeId: challenge.challengeId, otp: code, password, confirmPassword },
      });
      saveStep("reset", null);
      saveStep("login", null);
      navigate("/login", { replace: true, state: { email: challenge.email, notice: { tone: "success", text: data.message } } });
    } catch (error) {
      if (error.code === "CHALLENGE_EXPIRED" || error.attemptsLeft === 0) return onRestart(error.message);
      if (error.code === "INVALID_OTP") { setCode(""); setCodeError(true); }
      throw error;
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-4">
      <BackButton onClick={() => onRestart()} />
      <Heading title="Choose a new password">
        If an account exists for <b>{challenge.email}</b>, we sent it a 6-digit code.
      </Heading>
      <FailureAlert failure={failure} />
      <OtpInput value={code} onChange={(v) => { setCode(v); setCodeError(false); setFailure(null); }} disabled={busy} invalid={codeError} />
      <PasswordField id="password" label="New password" autoComplete="new-password" error={errors.password?.message} {...register("password")}>
        <PasswordRules value={watch("password")} />
      </PasswordField>
      <PasswordField id="confirmPassword" label="Confirm new password" autoComplete="new-password" error={errors.confirmPassword?.message} {...register("confirmPassword")} />
      <Button type="submit" busy={busy}>Change password</Button>
      <ResendCode path="/auth/password/resend" challenge={challenge} onResent={onChallenge} onExpired={(error) => onRestart(error.message)} />
    </form>
  );
}
