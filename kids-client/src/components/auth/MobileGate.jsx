import { useEffect, useRef, useState } from "react";

import { api } from "../../api/client.js";
import { useAuth } from "../../auth/AuthContext.jsx";
import { buyerMobileProblem, dialOfIso, isoForDial } from "../../config/dialCodes.js";
import { onlyErrors } from "../../config/validation.js";
import { useSubmit } from "../../hooks/useSubmit.js";
import PhoneField from "../checkout/PhoneField.jsx";
import Alert from "../ui/Alert.jsx";
import Button from "../ui/Button.jsx";

/*
  Everyone needs a mobile number on their account. Anyone who signed in without one (Google, older
  accounts) is asked for it here, in any country, before they carry on. The country starts as India (+91)
  and can be changed.
*/
function MobileDialog({ user, onSaved, onLogout }) {
  const ref = useRef(null);
  const [iso, setIso] = useState(() => (user.countryCode ? isoForDial(user.countryCode) : "IN"));
  const [mobile, setMobile] = useState("");
  const { busy, errors, failure, run } = useSubmit();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog.open) dialog.showModal();
    return () => dialog.close();
  }, []);

  const submit = (event) => {
    event.preventDefault();
    run(
      async () => {
        const data = await api("/auth/mobile", { method: "PATCH", auth: true, body: { countryCode: dialOfIso(iso), mobile } });
        onSaved(data.user);
      },
      onlyErrors({ mobile: buyerMobileProblem(dialOfIso(iso), mobile) })
    );
  };

  return (
    <dialog
      ref={ref} aria-labelledby="mobile-gate-title"
      onCancel={(e) => e.preventDefault()}
      className="!m-auto w-[calc(100%-2rem)] max-w-md rounded-3xl border-0 bg-surface p-5 text-ink shadow-soft backdrop:bg-[rgb(40_24_48/0.55)] sm:p-6"
    >
      <form onSubmit={submit} noValidate className="space-y-4">
        <div>
          <h2 id="mobile-gate-title" className="text-xl font-semibold">Add your mobile number</h2>
          <p className="mt-1 text-sm text-muted">We use it for order and delivery updates. Pick your country if it isn't India.</p>
        </div>
        {failure && <Alert retryAfter={failure.retryAfter}>{failure.message}</Alert>}
        <PhoneField iso={iso} onIso={setIso} value={mobile} onChange={setMobile} error={errors.mobile} codeError={errors.countryCode} />
        <Button block busy={busy}>Save and continue</Button>
        <Button type="button" variant="ghost" size="sm" block onClick={onLogout}>Log out</Button>
      </form>
    </dialog>
  );
}

export default function MobileGate() {
  const { status, user, updateUser, logout, clear } = useAuth();
  if (status !== "authed" || user.role === "admin" || user.mobile) return null;
  return <MobileDialog user={user} onSaved={updateUser} onLogout={() => logout().catch(clear)} />;
}
