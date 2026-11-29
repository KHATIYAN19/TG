import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";

import { api } from "../api/client.js";
import { useAuth } from "../auth/AuthProvider.jsx";
import { DEFAULT_DIAL } from "../config/countries.js";
import { useApiForm } from "../hooks/useApiForm.js";
import { saveStep, toChallenge, useStoredStep } from "../hooks/useStoredStep.js";
import { signupSchema } from "../lib/schemas.js";
import AuthLayout from "../components/auth/AuthLayout.jsx";
import AuthTabs from "../components/auth/AuthTabs.jsx";
import CodeStep from "../components/auth/CodeStep.jsx";
import GoogleSection from "../components/auth/GoogleSection.jsx";
import Heading from "../components/auth/Heading.jsx";
import Alert, { FailureAlert } from "../components/ui/Alert.jsx";
import Button from "../components/ui/Button.jsx";
import PasswordField from "../components/ui/PasswordField.jsx";
import PasswordRules from "../components/ui/PasswordRules.jsx";
import PhoneField from "../components/ui/PhoneField.jsx";
import TermsField from "../components/ui/TermsField.jsx";
import TextField from "../components/ui/TextField.jsx";

/* One sign-up for everyone: details, then the emailed code, then the profile. */
export default function SignupPage() {
  const { signIn } = useAuth();
  const navigate = useNavigate();
  const [challenge, setChallenge] = useStoredStep("signup");
  const [notice, setNotice] = useState("");

  const { register, watch, errors, busy, failure, submit } = useApiForm(signupSchema, {
    name: "", email: "", countryCode: DEFAULT_DIAL, mobile: "", password: "", confirmPassword: "", acceptTerms: false,
  });

  const goToLogin = (email, text) =>
    navigate("/login", { replace: true, state: { email, notice: { tone: "error", text } } });

  const onSubmit = submit(async (values) => {
    setNotice("");
    const data = await api("/auth/signup", { body: values });
    setChallenge(toChallenge(data, values.email));
  });

  if (challenge) {
    return (
      <AuthLayout pageTitle="Verify your email">
        <CodeStep
          challenge={challenge}
          verifyPath="/auth/signup/verify"
          resendPath="/auth/signup/resend"
          onChallenge={setChallenge}
          onBack={() => setChallenge(null)}
          onExpired={(error) => {
            if (error.code === "EMAIL_TAKEN") {
              saveStep("signup", null);
              return goToLogin(challenge.email, error.message);
            }
            setChallenge(null);
            setNotice(error.message);
          }}
          onVerified={(data) => { setChallenge(null); signIn(data); }}
        />
      </AuthLayout>
    );
  }

  return (
    <AuthLayout pageTitle="Create your account">
      <AuthTabs />
      <form onSubmit={onSubmit} noValidate className="grid gap-4">
        <Heading title="Create your account">It takes about a minute.</Heading>
        {notice && <Alert>{notice}</Alert>}
        <GoogleSection
          text="signup_with"
          disabled={busy}
          onNeedsCode={(next) => { saveStep("login", next); navigate("/login"); }}
        />
        <FailureAlert failure={failure} />
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField id="name" label="Full name" autoComplete="name" error={errors.name?.message} {...register("name")} />
          <TextField id="email" label="Email" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" error={errors.email?.message} hint="We'll send a code here." {...register("email")} />
        </div>
        <PhoneField error={errors.mobile?.message} dial={watch("countryCode")} countryProps={register("countryCode")} mobileProps={register("mobile")} />
        <div className="grid items-start gap-4 sm:grid-cols-2">
          <PasswordField id="password" label="Password" autoComplete="new-password" error={errors.password?.message} {...register("password")} />
          <PasswordField id="confirmPassword" label="Confirm password" autoComplete="new-password" error={errors.confirmPassword?.message} {...register("confirmPassword")} />
        </div>
        <div className="-mt-3"><PasswordRules value={watch("password")} /></div>
        <TermsField error={errors.acceptTerms?.message} {...register("acceptTerms")} />
        <Button type="submit" busy={busy}>Send me a code</Button>
        <p className="text-center text-sm text-muted">
          Already have an account? <Link to="/login" replace className="link">Log in</Link>
        </p>
      </form>
    </AuthLayout>
  );
}
