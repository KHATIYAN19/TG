import { useState } from "react";
import { Link } from "react-router-dom";
import toast from "react-hot-toast";
import { Devices, LockKey, ShieldCheck, SignOut } from "@phosphor-icons/react";

import { api } from "../../api/client.js";
import { useAuth } from "../../auth/AuthContext.jsx";
import { matchError, onlyErrors, passwordError } from "../../config/validation.js";
import { useSubmit } from "../../hooks/useSubmit.js";
import { notify, said } from "../../lib/notify.js";
import Alert from "../ui/Alert.jsx";
import Button from "../ui/Button.jsx";
import Modal from "../ui/Modal.jsx";
import PasswordChecklist from "../ui/PasswordChecklist.jsx";
import PasswordField from "../ui/PasswordField.jsx";
import Panel from "./Panel.jsx";

const BLANK = { currentPassword: "", newPassword: "", confirmPassword: "" };

function ChangePassword({ onClose }) {
  const { signIn } = useAuth();
  const [form, setForm] = useState(BLANK);
  const { busy, errors, failure, run, clearError } = useSubmit();
  const field = (name) => ({
    value: form[name], error: errors[name],
    onChange: (value) => { setForm((f) => ({ ...f, [name]: value })); clearError(name); },
  });

  const submit = (event) => {
    event.preventDefault();
    run(async () => {
      const result = await api("/auth/password/change", { body: form, auth: true });
      signIn(result); // the buyer stays logged in here, with a new session
      toast.success("Password changed.");
      onClose();
    }, onlyErrors({
      currentPassword: form.currentPassword ? "" : "Enter your current password",
      newPassword: passwordError(form.newPassword),
      confirmPassword: matchError(form.newPassword, form.confirmPassword),
    }));
  };

  return (
    <Modal title="Change password" onClose={busy ? () => {} : onClose} sheet>
      <form onSubmit={submit} noValidate className="space-y-4">
        {failure && <Alert retryAfter={failure.retryAfter}>{failure.message}</Alert>}
        <PasswordField label="Current password" autoComplete="current-password" {...field("currentPassword")} />
        <PasswordField label="New password" autoComplete="new-password" {...field("newPassword")} />
        <PasswordChecklist value={form.newPassword} />
        <PasswordField label="Type the new password again" autoComplete="new-password" {...field("confirmPassword")} />
        <Button block busy={busy}>Change password</Button>
      </form>
    </Modal>
  );
}

function Row({ Icon, title, text, children }) {
  return (
    <li className="flex flex-wrap items-center gap-3 py-3 first:pt-0 last:pb-0">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-mint-soft text-primary"><Icon size={18} weight="duotone" aria-hidden="true" /></span>
      <div className="min-w-0 flex-1"><p className="font-extrabold">{title}</p><p className="text-sm leading-snug text-muted">{text}</p></div>
      {children}
    </li>
  );
}

export default function Security({ user }) {
  const { logout, clear } = useAuth();
  const [dialog, setDialog] = useState(null); // "password" | "everywhere"
  const [busy, setBusy] = useState(""); // which way of logging out is running
  const [error, setError] = useState("");

  const leave = async (which, task) => {
    setBusy(which);
    setError("");
    try {
      await task();
    } catch (e) {
      setError(e.message);
      setBusy("");
      setDialog(null);
    }
  };
  const everywhere = () => leave("all", async () => {
    await notify(api("/auth/logout-all", { auth: true }), said("Logged out from all devices."));
    clear();
  });

  return (
    <Panel title="Security" Icon={ShieldCheck}>
      <ul className="divide-y divide-line">
        <Row Icon={LockKey} title="Password" text={user.hasPassword ? "Use a password you don't use anywhere else." : "You sign in with Google. You can also set a password."}>
          {user.hasPassword
            ? <Button type="button" variant="outline" size="sm" onClick={() => setDialog("password")}>Change</Button>
            : <Link to="/forgot-password" className="link inline-flex min-h-10 items-center text-sm">Set one</Link>}
        </Row>
        <Row Icon={Devices} title="All devices" text="Lost a phone or used a shared computer?">
          <Button type="button" variant="outline" size="sm" onClick={() => setDialog("everywhere")}>Log out all</Button>
        </Row>
      </ul>
      {error && <div className="mt-3"><Alert>{error}</Alert></div>}
      <Button type="button" variant="outline" block className="mt-4" busy={busy === "here"} disabled={Boolean(busy)} onClick={() => leave("here", logout)}>
        <SignOut size={20} weight="bold" aria-hidden="true" /> Log out
      </Button>

      {dialog === "password" && <ChangePassword onClose={() => setDialog(null)} />}
      {dialog === "everywhere" && (
        <Modal title="Log out of all devices?" onClose={busy ? () => {} : () => setDialog(null)}>
          <p className="text-muted">You'll be logged out here too, and will need to log in again on every device.</p>
          <div className="mt-5 grid grid-cols-2 gap-2">
            <Button type="button" variant="outline" disabled={Boolean(busy)} onClick={() => setDialog(null)}>Cancel</Button>
            <Button type="button" busy={busy === "all"} onClick={everywhere}>Log out all</Button>
          </div>
        </Modal>
      )}
    </Panel>
  );
}
