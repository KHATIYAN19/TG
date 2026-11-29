import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";

import { api } from "../api/client.js";
import { useAuth } from "../auth/AuthProvider.jsx";
import { useApiForm } from "../hooks/useApiForm.js";
import { toChallenge, useStoredStep } from "../hooks/useStoredStep.js";
import { loginSchema } from "../lib/schemas.js";
import AuthLayout from "../components/auth/AuthLayout.jsx";
import AuthTabs from "../components/auth/AuthTabs.jsx";
import CodeStep from "../components/auth/CodeStep.jsx";
import GoogleSection from "../components/auth/GoogleSection.jsx";
import Heading from "../components/auth/Heading.jsx";
import Alert, { FailureAlert } from "../components/ui/Alert.jsx";
import Button from "../components/ui/Button.jsx";
import PasswordField from "../components/ui/PasswordField.jsx";
import TextField from "../components/ui/TextField.jsx";

export default function LoginPage() {
  const { signIn } = useAuth();
  const { state } = useLocation();
  const navigate = useNavigate();
  const [challenge, setChallenge] = useStoredStep("login");
  const [remember, setRemember] = useState(false);
  // A message carried over from another page ("Password updated"), or from an expired code.
  const [notice, setNotice] = useState(() => state?.notice || null);

  const { register, getValues, errors, busy, failure, setFailure, submit } = useApiForm(loginSchema, {
    email: state?.email || "",
    password: "",
  });

  const askForCode = (next) => {
    setFailure(null);
    setNotice(null);
    setChallenge(next);
  };

  const onSubmit = submit(async (values) => {
    setNotice(null);
    const data = await api("/auth/login", { body: values });
    if (data.requiresOtp) askForCode(toChallenge(data, values.email));
    else signIn(data);
  });

  if (challenge) {
    return (
      <AuthLayout pageTitle="Enter your code">
        <CodeStep
          challenge={challenge}
          verifyPath="/auth/login/verify"
          resendPath="/auth/login/resend"
          extraBody={{ rememberDevice: remember }}
          onChallenge={setChallenge}
          onBack={() => setChallenge(null)}
          onExpired={(error) => { setChallenge(null); setNotice({ tone: "error", text: error.message }); }}
          onVerified={(data) => { setChallenge(null); signIn(data); }}
        >
          <label className="flex min-h-10 cursor-pointer items-center gap-2.5 text-sm">
            <input type="checkbox" className="h-5 w-5 shrink-0 accent-primary" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
            Don't ask for a code on this device again
          </label>
        </CodeStep>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout pageTitle="Log in">
      <AuthTabs />
      <form onSubmit={onSubmit} noValidate className="grid gap-4">
        <Heading title="Welcome back">Log in to continue where you left off.</Heading>
        {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}
        <GoogleSection text="signin_with" disabled={busy} onNeedsCode={askForCode} />
        <FailureAlert failure={failure} />
        <TextField id="email" label="Email" type="email" autoComplete="email" inputMode="email" autoCapitalize="none" error={errors.email?.message} {...register("email")} />
        <PasswordField id="password" label="Password" autoComplete="current-password" error={errors.password?.message} {...register("password")} />
        {/* after the password box, so Tab goes email -> password -> button */}
        <div className="-mt-2 text-right">
          <button type="button" className="link text-sm" onClick={() => navigate("/forgot-password", { state: { email: getValues("email") } })}>
            Forgot password?
          </button>
        </div>
        <Button type="submit" busy={busy}>Log in</Button>
        <p className="text-center text-sm text-muted">
          New here? <Link to="/signup" replace className="link">Create an account</Link>
        </p>
      </form>
    </AuthLayout>
  );
}
