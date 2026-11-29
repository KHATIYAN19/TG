import { useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";

import { api } from "../api/client.js";
import { useAuth } from "../auth/AuthProvider.jsx";
import { DEFAULT_DIAL } from "../config/countries.js";
import { useApiForm } from "../hooks/useApiForm.js";
import { saveStep, useStoredStep } from "../hooks/useStoredStep.js";
import { googleProfileSchema } from "../lib/schemas.js";
import AuthLayout from "../components/auth/AuthLayout.jsx";
import BackButton from "../components/auth/BackButton.jsx";
import Heading from "../components/auth/Heading.jsx";
import { FailureAlert } from "../components/ui/Alert.jsx";
import Button from "../components/ui/Button.jsx";
import PhoneField from "../components/ui/PhoneField.jsx";
import TermsField from "../components/ui/TermsField.jsx";
import TextField from "../components/ui/TextField.jsx";

/* A new person came through Google: collect what Google can't tell us. */
export default function GoogleProfilePage() {
  const [pending] = useStoredStep("google");
  return pending ? <ProfileForm pending={pending} /> : <Navigate to="/signup" replace />;
}

function ProfileForm({ pending }) {
  const { signIn } = useAuth();
  const navigate = useNavigate();
  const [leaving, setLeaving] = useState(false);
  const { register, watch, errors, busy, failure, submit } = useApiForm(googleProfileSchema, {
    name: pending.name || "", countryCode: DEFAULT_DIAL, mobile: "", acceptTerms: false,
  });

  const leave = (to, text, email) => {
    setLeaving(true);
    saveStep("google", null);
    navigate(to, { replace: true, state: text ? { email, notice: { tone: "error", text } } : undefined });
  };

  const onSubmit = submit(async (values) => {
    try {
      const data = await api("/auth/google/complete", { body: { signupToken: pending.signupToken, ...values } });
      saveStep("google", null);
      signIn(data);
    } catch (error) {
      if (["SIGNUP_EXPIRED", "ACCOUNT_EXISTS"].includes(error.code)) return leave("/login", error.message, pending.email);
      throw error;
    }
  });

  return (
    <AuthLayout pageTitle="Finish signing up">
      <form onSubmit={onSubmit} noValidate className="grid gap-4">
        <BackButton onClick={() => leave("/signup")}>Use a different account</BackButton>
        <Heading title="One last step">
          Google verified <b>{pending.email}</b>. Add these details to finish creating your account.
        </Heading>
        <FailureAlert failure={failure} />
        <TextField id="name" label="Full name" autoComplete="name" error={errors.name?.message} {...register("name")} />
        <PhoneField error={errors.mobile?.message} dial={watch("countryCode")} countryProps={register("countryCode")} mobileProps={register("mobile")} />
        <TermsField error={errors.acceptTerms?.message} {...register("acceptTerms")} />
        <Button type="submit" busy={busy || leaving}>Create my account</Button>
      </form>
    </AuthLayout>
  );
}
