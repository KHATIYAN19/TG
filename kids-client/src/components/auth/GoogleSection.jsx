import { api } from "../../api/client.js";
import { useAuth } from "../../auth/AuthContext.jsx";
import { useSubmit } from "../../hooks/useSubmit.js";
import Alert from "../ui/Alert.jsx";
import Spinner from "../ui/Spinner.jsx";
import GoogleButton, { googleEnabled } from "./GoogleButton.jsx";

/*
  "Continue with Google" for both login and sign-up. Existing accounts are signed in straight away;
  new people are handed to onNeedsDetails to confirm a few details first.
*/
export default function GoogleSection({ text, onNeedsDetails }) {
  const { signIn } = useAuth();
  const { busy, failure, run } = useSubmit();

  if (!googleEnabled) {
    return import.meta.env.DEV ? (
      <p className="mb-4 rounded-2xl bg-sun-soft p-3 text-sm">Developer note: set VITE_GOOGLE_CLIENT_ID to show the Google button.</p>
    ) : null;
  }

  const onCredential = (credential) =>
    run(async () => {
      const data = await api("/auth/google", { body: { credential } });
      if (data.needsDetails) onNeedsDetails(data);
      else signIn(data);
    });

  return (
    <div className="space-y-4">
      {failure && <Alert retryAfter={failure.retryAfter}>{failure.message}</Alert>}
      {busy ? <Spinner label="Signing in with Google" /> : <GoogleButton text={text} onCredential={onCredential} />}
      <div className="flex items-center gap-3 text-sm font-bold text-muted">
        <span className="h-px flex-1 bg-line" /> or use email <span className="h-px flex-1 bg-line" />
      </div>
    </div>
  );
}
