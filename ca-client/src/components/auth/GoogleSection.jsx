/*
  The Google button plus what happens next (see backend/controllers/ca/googleController.js):
    known account  -> signed in
    login code due -> onNeedsCode(challenge)
    new person     -> /signup/google to finish the profile
  Shows nothing when the backend has no Google client id.
*/
import { useState } from "react";
import { useNavigate } from "react-router-dom";

import { api } from "../../api/client.js";
import { useAuth } from "../../auth/AuthProvider.jsx";
import { useMeta } from "../../config/MetaProvider.jsx";
import { saveStep, toChallenge } from "../../hooks/useStoredStep.js";
import Spinner from "../ui/Spinner.jsx";
import { FailureAlert } from "../ui/Alert.jsx";
import GoogleButton from "./GoogleButton.jsx";

export default function GoogleSection({ text, disabled, onNeedsCode }) {
  const { googleClientId } = useMeta();
  const { signIn } = useAuth();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState(null);

  if (!googleClientId) return null;

  const onCredential = async (credential) => {
    setBusy(true);
    setFailure(null);
    try {
      const data = await api("/auth/google", { body: { credential } });
      if (data.needsProfile) {
        const { signupToken, email, name, expiresAt } = data;
        saveStep("google", { signupToken, email, name, expiresAt });
        navigate("/signup/google");
      } else if (data.requiresOtp) {
        onNeedsCode(toChallenge(data));
      } else {
        signIn(data);
      }
    } catch (error) {
      setFailure(error);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid gap-3">
      <GoogleButton clientId={googleClientId} text={text} disabled={disabled || busy} onCredential={onCredential} />
      {busy && <Spinner size={20} label="Signing in with Google" />}
      <FailureAlert failure={failure} />
      <div className="flex items-center gap-3 text-xs font-bold uppercase tracking-[0.1em] text-muted">
        <span aria-hidden="true" className="h-px flex-1 bg-line" />or<span aria-hidden="true" className="h-px flex-1 bg-line" />
      </div>
    </div>
  );
}
