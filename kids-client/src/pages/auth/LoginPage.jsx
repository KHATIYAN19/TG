import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";

import { api } from "../../api/client.js";
import { useAuth } from "../../auth/AuthContext.jsx";
import CodeStep from "../../components/auth/CodeStep.jsx";
import GoogleSection from "../../components/auth/GoogleSection.jsx";
import AuthLayout from "../../components/layout/AuthLayout.jsx";
import Alert from "../../components/ui/Alert.jsx";
import Button from "../../components/ui/Button.jsx";
import PasswordField from "../../components/ui/PasswordField.jsx";
import TextField from "../../components/ui/TextField.jsx";
import { PRODUCT } from "../../config/product.js";
import { emailError, onlyErrors } from "../../config/validation.js";
import { saveChallenge, useChallenge } from "../../hooks/useChallenge.js";
import { useSubmit } from "../../hooks/useSubmit.js";

export default function LoginPage() {
  const { signIn } = useAuth();
  const navigate = useNavigate();
  const { state } = useLocation();
  const [challenge, startChallenge, clearChallenge] = useChallenge("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const { busy, errors, failure, run } = useSubmit();

  const submit = (event) => {
    event.preventDefault();
    run(
      async () => {
        const data = await api("/auth/login", { body: { email, password } });
        if (data.requiresOtp) {
          setPassword("");
          startChallenge({ ...data, email });
        } else signIn(data);
      },
      onlyErrors({ email: emailError(email), password: password ? "" : "Enter your password" })
    );
  };

  if (challenge) {
    return (
      <AuthLayout title="Enter your code" subtitle={`We emailed a login code to ${challenge.email}.`}>
        <CodeStep
          challenge={challenge}
          verifyPath="/auth/login/verify"
          resendPath="/auth/login/resend"
          submitLabel="Verify and log in"
          offerRemember
          onVerified={(data) => { clearChallenge(); signIn(data); }}
          onResent={startChallenge}
          onRestart={clearChallenge}
        />
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title="Welcome back!"
      subtitle={`Log in to your ${PRODUCT.name} parent account.`}
      footer={<>New here? <Link to="/signup" state={state} className="link">Create an account</Link></>}
    >
      <GoogleSection
        text="signin_with"
        onNeedsDetails={(data) => { saveChallenge("google", data); navigate("/signup", { state }); }}
      />
      <form onSubmit={submit} noValidate className="mt-4 space-y-4">
        {failure && <Alert retryAfter={failure.retryAfter}>{failure.message}</Alert>}
        <TextField label="Email" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" value={email} onChange={setEmail} error={errors.email} />
        <PasswordField label="Password" autoComplete="current-password" value={password} onChange={setPassword} error={errors.password} />
        <div className="text-right">
          <Link to="/forgot-password" state={{ email }} className="link inline-block py-1 text-sm">Forgot password?</Link>
        </div>
        <Button block busy={busy}>Log in</Button>
      </form>
    </AuthLayout>
  );
}
