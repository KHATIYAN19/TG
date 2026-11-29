import { GoogleLogo, LockOpen, SignOut } from "@phosphor-icons/react";

import { adminGet, adminSend } from "../../api/client.js";
import { useFetch } from "../../hooks/useFetch.js";
import { formatDateTime } from "../../lib/format.js";
import { Btn, Details, Empty, Loaded, Section } from "../ui/kit.jsx";
import { useAction } from "../ui/useAction.jsx";
import { unlinkGoogleAction, unlockAction } from "./userActions.jsx";

/* Login security: lock, Google, and every signed-in device. */
export default function SecurityPanel({ data, isSelf, version, onChanged }) {
  const { user, security } = data;
  const canAct = !isSelf && user.status !== "deleted";
  const devices = useFetch(() => adminGet(`/users/${user.id}/sessions`), `devices-${user.id}-${version}`);
  const { open, dialog } = useAction(() => { devices.reload(); onChanged(); });
  const lock = security.loginLock;

  const revoke = (device) => open({
    title: "Log out this device",
    description: `${device.device.name || "Unknown device"} will be logged out.`,
    confirmLabel: "Log out",
    submit: () => adminSend("DELETE", `/users/${user.id}/sessions/${device.id}`),
    done: () => "Device logged out.",
  });

  return (
    <Section title="Login and security">
      <div className="grid gap-4">
        <Details items={[
          ["Signed-in devices", security.activeSessions],
          ["Password lock", lock ? (lock.locked ? `Locked (${Math.ceil(lock.retryAfter / 60)} min left)` : `Not locked (${lock.failedAttempts} wrong tries)`) : "Unknown"],
          ["Login code needed", security.loginCodeRequired ? "Yes, on new devices" : "No"],
          ["Google", user.googleLinked ? `Linked ${formatDateTime(user.googleLinkedAt)}` : "Not linked"],
          ["Password last changed", formatDateTime(user.passwordChangedAt)],
          ["Email verified", user.emailVerifiedAt ? formatDateTime(user.emailVerifiedAt) : "Not yet"],
        ]} />
        {canAct && (lock?.failedAttempts > 0 || user.googleLinked) && (
          <div className="flex flex-wrap gap-2">
            {lock?.failedAttempts > 0 && <Btn size="sm" icon={LockOpen} onClick={() => open(unlockAction(user))}>Unlock login</Btn>}
            {user.googleLinked && <Btn size="sm" icon={GoogleLogo} onClick={() => open(unlinkGoogleAction(user))}>Unlink Google</Btn>}
          </div>
        )}
        <div>
          <h3 className="label">Devices</h3>
          <Loaded query={devices}>
            {({ sessions }) => (sessions.length ? (
              <ul className="divide-y divide-line rounded-xl border border-line">
                {sessions.map((d) => (
                  <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-sm">
                    <div className="min-w-0">
                      <p className="font-bold text-ink">{d.device.name || "Unknown device"}</p>
                      <p className="break-all text-xs text-muted">{d.ipAddress} · last active {formatDateTime(d.lastActiveAt)}</p>
                    </div>
                    {canAct && <Btn size="sm" icon={SignOut} onClick={() => revoke(d)}>Log out</Btn>}
                  </li>
                ))}
              </ul>
            ) : <Empty title="Not signed in anywhere" />)}
          </Loaded>
        </div>
      </div>
      {dialog}
    </Section>
  );
}
