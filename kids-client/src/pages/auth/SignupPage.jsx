import { useState } from "react";
import { Link, useLocation } from "react-router-dom";

import { api } from "../../api/client.js";
import { useAuth } from "../../auth/AuthContext.jsx";
import CodeStep from "../../components/auth/CodeStep.jsx";
import GoogleSection from "../../components/auth/GoogleSection.jsx";
import PhoneField from "../../components/checkout/PhoneField.jsx";
import AuthLayout from "../../components/layout/AuthLayout.jsx";
import Alert from "../../components/ui/Alert.jsx";
import Button from "../../components/ui/Button.jsx";
import Checkbox from "../../components/ui/Checkbox.jsx";
import PasswordChecklist from "../../components/ui/PasswordChecklist.jsx";
import PasswordField from "../../components/ui/PasswordField.jsx";
import TextField from "../../components/ui/TextField.jsx";
import { buyerMobileProblem, dialOfIso } from "../../config/dialCodes.js";
import { PRODUCT } from "../../config/product.js";
import { emailError, matchError, nameError, onlyErrors, passwordError } from "../../config/validation.js";
import { useChallenge } from "../../hooks/useChallenge.js";
import { useSubmit } from "../../hooks/useSubmit.js";
import GoogleDetailsForm, { ADULT_TEXT } from "./GoogleDetailsForm.jsx";

const empty = () => ({ name: "", email: "", iso: "IN", mobile: "", password: "", confirmPassword: "", isAdult: false });

export default function SignupPage() {
  const { signIn } = useAuth();
  const { state } = useLocation();
  const [challenge, startChallenge, clearChallenge] = useChallenge("signup");
  const [google, startGoogle, clearGoogle] = useChallenge("google");
  const [form, setForm] = useState(empty);
  const { busy, errors, failure, run, reset } = useSubmit();
  const set = (key) => (value) => setForm((f) => ({ ...f, [key]: value }));

  const submit = (event) => {
    event.preventDefault();
    run(
      async () => {
        const { iso, ...rest } = form;
        const data = await api("/auth/signup", { body: { ...rest, countryCode: dialOfIso(iso) } });
        startChallenge({ ...data, email: form.email.trim() });
      },
      onlyErrors({
        name: nameError(form.name),
        email: emailError(form.email),
        mobile: buyerMobileProblem(dialOfIso(form.iso), form.mobile),
        password: passwordError(form.password),
        confirmPassword: matchError(form.password, form.confirmPassword),
        isAdult: form.isAdult ? "" : "Please confirm this to continue",
      })
    );
  };

  /* Signing in redirects to the profile page (see GuestOnly in auth/guards.jsx). */
  const finish = (data) => {
    clearChallenge();
    clearGoogle();
    signIn(data);
  };

  if (google) {
    return (
      <AuthLayout title="Almost there!" subtitle={`Signing up as ${google.email}`}>
        <GoogleDetailsForm pending={google} onDone={finish} onRestart={clearGoogle} />
      </AuthLayout>
    );
  }

  if (challenge) {
    return (
      <AuthLayout title="Check your email" subtitle={`We sent an email to ${challenge.email}. Enter the code from it. Check spam too.`}>
        <CodeStep
          challenge={challenge}
          verifyPath="/auth/signup/verify"
          resendPath="/auth/signup/resend"
          submitLabel="Verify and create account"
          onVerified={finish}
          onResent={startChallenge}
          onRestart={() => { reset(); clearChallenge(); }}
        />
        <p className="mt-3 text-center text-sm text-muted">
          Already registered? <Link to="/login" onClick={clearChallenge} className="link">Log in</Link>
        </p>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title="Create your account"
      subtitle={`Join ${PRODUCT.name} as a parent or guardian.`}
      footer={<>Already have an account? <Link to="/login" state={state} className="link">Log in</Link></>}
    >
      <GoogleSection text="signup_with" onNeedsDetails={startGoogle} />
      <form onSubmit={submit} noValidate className="mt-4 space-y-4">
        {failure && <Alert retryAfter={failure.retryAfter}>{failure.message}</Alert>}
        <TextField label="Your name" autoComplete="name" maxLength={80} value={form.name} onChange={set("name")} error={errors.name} />
        <TextField label="Email" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" value={form.email} onChange={set("email")} error={errors.email} />
        <PhoneField iso={form.iso} onIso={set("iso")} value={form.mobile} onChange={set("mobile")} error={errors.mobile} />
        <PasswordField label="Password" autoComplete="new-password" value={form.password} onChange={set("password")} error={errors.password} />
        <PasswordChecklist value={form.password} />
        <PasswordField label="Confirm password" autoComplete="new-password" value={form.confirmPassword} onChange={set("confirmPassword")} error={errors.confirmPassword} />
        <Checkbox checked={form.isAdult} onChange={set("isAdult")} error={errors.isAdult}>{ADULT_TEXT}</Checkbox>
        <p className="text-sm text-muted">By creating an account you agree to our <a className="link" href="/terms" target="_blank" rel="noopener">Terms</a> and <a className="link" href="/privacy" target="_blank" rel="noopener">Privacy Policy</a>.</p>
        <Button block busy={busy}>Create account</Button>
      </form>
    </AuthLayout>
  );
}
