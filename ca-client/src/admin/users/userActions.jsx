/* Every action on a user account, as data for ActionDialog. Used by the table, the detail page and bulk. */
import {
  ArrowCounterClockwise, Key, PauseCircle, PencilSimple, PlayCircle, Prohibit, SignOut, Trash, TrashSimple, UserGear,
} from "@phosphor-icons/react";

import { adminSend } from "../../api/client.js";
import { COUNTRIES, DEFAULT_DIAL } from "../../config/countries.js";

const reason = (required, hint = "Only admins can see this.") => ({
  name: "reason", label: "Reason", type: "textarea", required, minLength: required ? 3 : undefined, maxLength: 300, hint,
});
const notify = { name: "notify", label: "Email the user about this", type: "checkbox", initial: true };
const days = { name: "days", label: "Number of days", type: "number", required: true, min: 1, max: 365, initial: "7" };
const countryOptions = COUNTRIES.map((c) => [c.dial, `${c.dial} ${c.name}`]).filter(([d], i, all) => all.findIndex(([x]) => x === d) === i);

const who = (u) => <>Account: <b>{u.name}</b> (<b>{u.email}</b>)</>;
const roleOptions = (roles) => roles.map((r) => [r.key, r.label]);

export const createUserAction = ({ roles, canAssign, after }) => ({
  title: "Add a user",
  description: "They get an email asking them to set a password with “Forgot password”.",
  confirmLabel: "Create user",
  fields: [
    { name: "name", label: "Full name", required: true, minLength: 2, maxLength: 80 },
    { name: "email", label: "Email", type: "email", required: true, maxLength: 120 },
    canAssign && { name: "role", label: "Role", type: "select", required: true, options: roleOptions(roles), initial: "user" },
    { name: "countryCode", label: "Country code", type: "select", required: true, options: countryOptions, initial: DEFAULT_DIAL },
    { name: "mobile", label: "Mobile number", maxLength: 20 },
  ].filter(Boolean),
  submit: ({ mobile, countryCode, ...v }) => adminSend("POST", "/users", mobile ? { ...v, mobile, countryCode } : v),
  done: (r) => (r.emailSent ? "User created and invited." : "User created, but the invite email failed. Please tell them yourself."),
  after,
});

/* The list of actions that make sense for this account and this admin. */
export const userActions = (user, can, roles = []) => {
  if (user.id === can.me.id) return [];
  const path = `/users/${user.id}`;
  const list = [];
  const add = (ok, key, label, icon, action, danger = false) => {
    if (ok) list.push({ key, label, icon, danger, action: { title: label, description: who(user), confirmLabel: label, danger, ...action } });
  };
  const deleted = user.status === "deleted";
  const open = !deleted;

  add(can.manage && open, "edit", "Edit profile", PencilSimple, {
    confirmLabel: "Save changes",
    fields: [
      { name: "name", label: "Full name", required: true, minLength: 2, maxLength: 80, initial: user.name },
      { name: "countryCode", label: "Country code", type: "select", required: true, options: countryOptions, initial: user.countryCode || DEFAULT_DIAL },
      { name: "mobile", label: "Mobile number", maxLength: 20, initial: user.mobile || "", hint: "The email cannot be changed: it is the login." },
    ],
    submit: ({ name, countryCode, mobile }) => adminSend("PATCH", path, mobile ? { name, countryCode, mobile } : { name }),
    done: () => "Profile updated.",
  });

  add(can.assignRole && open && roles.length > 0, "role", "Change role", UserGear, {
    description: <>{who(user)}. They will be logged out everywhere.</>,
    fields: [
      { name: "role", label: "New role", type: "select", required: true, options: roleOptions(roles), initial: user.role },
      reason(false),
    ],
    submit: (v) => adminSend("PATCH", `${path}/role`, v),
    done: () => "Role updated.",
  });

  add(can.manage && open, "suspend", user.status === "suspended" ? "Change suspension" : "Suspend", PauseCircle, {
    description: <>{who(user)}. They cannot log in until the suspension ends.</>,
    fields: [days, reason(true), notify],
    submit: (v) => adminSend("POST", `${path}/suspend`, { ...v, days: Number(v.days) }),
    done: () => "Account suspended.",
  });

  add(can.manage && open && user.status !== "blocked", "block", "Block", Prohibit, {
    description: <>{who(user)}. They cannot log in until you reactivate them.</>,
    fields: [reason(true), notify],
    submit: (v) => adminSend("POST", `${path}/block`, v),
    done: () => "Account blocked.",
  }, true);

  add(can.manage && ["suspended", "blocked"].includes(user.status), "reactivate", "Reactivate", PlayCircle, {
    fields: [reason(false), notify],
    submit: (v) => adminSend("POST", `${path}/reactivate`, v),
    done: () => "Account reactivated.",
  });

  add(can.manage && open, "logout", "Log out all devices", SignOut, {
    fields: [reason(false)],
    submit: (v) => adminSend("DELETE", `${path}/sessions`, v),
    done: () => "Logged out from all devices.",
  });

  add(can.manage && open, "reset", "Force password reset", Key, {
    description: <>{who(user)}. Their password stops working now, they are logged out, and they get an email to set a new one.</>,
    fields: [reason(false)],
    submit: (v) => adminSend("POST", `${path}/force-password-reset`, v),
    done: (r) => (r.emailSent ? "Password reset. The user was emailed." : "Password reset, but the email failed. Please tell them."),
  }, true);

  add(can.remove && open, "delete", "Delete account", Trash, {
    description: <>{who(user)}. The account is closed. You can restore it later.</>,
    fields: [reason(true), notify],
    submit: (v) => adminSend("DELETE", path, v),
    done: () => "Account deleted.",
  }, true);

  add(can.remove && deleted, "restore", "Restore account", ArrowCounterClockwise, {
    fields: [reason(false), notify],
    submit: (v) => adminSend("POST", `${path}/restore`, v),
    done: () => "Account restored.",
  });

  add(can.remove && deleted, "purge", "Erase permanently", TrashSimple, {
    description: <>{who(user)}. This removes the account and all its guidance sessions. <b>It cannot be undone.</b></>,
    fields: [
      { name: "confirmEmail", label: "Type the user's email to confirm", required: true, placeholder: user.email },
      reason(true),
    ],
    submit: (v) => adminSend("DELETE", `${path}/permanent`, v),
    done: () => "Account permanently erased.",
  }, true);

  return list;
};

export const unlockAction = (user) => ({
  title: "Unlock login",
  description: <>{who(user)}. Removes the temporary lock after too many wrong passwords.</>,
  confirmLabel: "Unlock",
  submit: () => adminSend("POST", `/users/${user.id}/unlock-login`),
  done: () => "Login unlocked.",
});

export const unlinkGoogleAction = (user) => ({
  title: "Unlink Google",
  description: <>{who(user)}. They will be logged out. A Gmail or Google Workspace login with the same email links again.</>,
  confirmLabel: "Unlink",
  danger: true,
  submit: () => adminSend("DELETE", `/users/${user.id}/google`),
  done: () => "Google unlinked.",
});

export const bulkUserAction = (kind, ids, after) => {
  const labels = { suspend: "Suspend", block: "Block", reactivate: "Reactivate", logout: "Log out" };
  return {
    title: `${labels[kind]} ${ids.length} user${ids.length === 1 ? "" : "s"}`,
    confirmLabel: labels[kind],
    danger: kind === "block",
    fields: [
      kind === "suspend" && days,
      reason(["suspend", "block"].includes(kind)),
      kind !== "logout" && notify,
    ].filter(Boolean),
    submit: (v) => adminSend("POST", "/users/bulk", { action: kind, userIds: ids, ...v, ...(v.days ? { days: Number(v.days) } : {}) }),
    done: (r) => (r.failed ? `${r.succeeded} done, ${r.failed} failed: ${r.results.find((x) => !x.ok)?.message}` : `${r.succeeded} done.`),
    after,
  };
};
