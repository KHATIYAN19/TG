import { CA_PRODUCT } from "../../config/ca/product.js";
import { caAuthConfig } from "../../config/ca/auth.js";
import { deliverMail } from "../../utils/MailSender.js";
import { esc, supportEmail } from "../mail/templates.js";

const caSupportEmail = () => String(process.env.CA_SUPPORT_EMAIL || "").trim() || supportEmail();

const layout = (title, inner) => `<!doctype html>
<html><body style="margin:0;padding:24px 12px;background:#f3f6fb;font-family:Arial,Helvetica,sans-serif;color:#14213d;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #dbe3ef;border-radius:14px;">
    <tr><td style="padding:28px 24px;">
      <p style="margin:0 0 6px;font-size:13px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:#1d4ed8;">${esc(CA_PRODUCT.name)}</p>
      <h1 style="margin:0 0 18px;font-size:22px;line-height:28px;">${esc(title)}</h1>
      ${inner}
      <p style="margin:24px 0 0;font-size:13px;line-height:20px;color:#5b6b85;">Need help? Write to ${esc(caSupportEmail())}.</p>
    </td></tr>
  </table>
</body></html>`;

const para = (text) => `<p style="margin:0 0 14px;font-size:16px;line-height:24px;">${esc(text)}</p>`;

export const greeting = (name) => `Hi ${String(name || "there").trim().split(/\s+/)[0]},`;

/* A plain message: a title and some paragraphs. */
export const notice = (title, lines) => ({
  subject: `${title} | ${CA_PRODUCT.name}`,
  text: lines.join("\n\n"),
  html: layout(title, lines.map(para).join("")),
});

const OTP_COPY = {
  signup: { title: "Verify your email", intro: "Enter this code to finish creating your account." },
  login: { title: "Your login code", intro: "Enter this code to finish signing in." },
  reset: { title: "Reset your password", intro: "Enter this code to choose a new password." },
};

export const otpMessage = ({ purpose, name, code }) => {
  const { title, intro } = OTP_COPY[purpose];
  const hello = greeting(name);
  const note = `The code expires in ${caAuthConfig.otpMinutes} minutes. Never share it with anyone. If you did not ask for it, you can ignore this email.`;
  return {
    subject: `${title} | ${CA_PRODUCT.name}`,
    text: `${hello}\n\n${intro}\n\n${code}\n\n${note}`,
    html: layout(
      title,
      `${para(hello)}${para(intro)}
       <p style="margin:0 0 18px;padding:16px;text-align:center;background:#eef4ff;border:1px dashed #7aa2f7;border-radius:10px;font:700 34px/40px monospace;letter-spacing:8px;">${esc(code)}</p>
       ${para(note)}`
    ),
  };
};

/* Sent instead of a code when someone signs up with an email that already has an account. */
export const alreadyRegisteredMessage = () =>
  notice("You already have an account", [
    "Hi,",
    `Someone (hopefully you) tried to create a ${CA_PRODUCT.name} account with this email, but you already have one.`,
    'Please sign in instead. If you forgot your password, use "Forgot password". If this was not you, no action is needed.',
  ]);

export const roleChangedMessage = ({ name, roleLabel }) =>
  notice("Your account role has changed", [
    greeting(name),
    `Your role on ${CA_PRODUCT.name} is now ${roleLabel}. Please log in again to continue.`,
    "If you did not expect this, contact support.",
  ]);

const whenIst = (date) =>
  `${new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }).format(date)} IST`;
export { whenIst };

const siteLink = (path) => {
  const base = String(process.env.CA_FRONTEND_URL || "").trim().replace(/\/+$/, "");
  return base ? `${base}${path}` : "";
};

/* Status emails never include the admin's internal reason. */
export const accountStatusMessage = ({ name, status, until }) => {
  const copy = {
    suspended: ["Your account is suspended", `Your ${CA_PRODUCT.name} account is suspended until ${until ? whenIst(until) : "further notice"}.`],
    blocked: ["Your account is blocked", `Your ${CA_PRODUCT.name} account has been blocked.`],
    active: ["Your account is active again", `Your ${CA_PRODUCT.name} account is active again. You can log in now.`],
    deleted: ["Your account has been closed", `Your ${CA_PRODUCT.name} account has been closed.`],
  };
  const [title, line] = copy[status];
  return notice(title, [greeting(name), line, "If you have questions, contact support."]);
};

export const invitedMessage = ({ name, email }) => {
  const link = siteLink("/forgot-password");
  return notice("Your account is ready", [
    greeting(name),
    `An account has been created for you on ${CA_PRODUCT.name} with this email (${email}).`,
    `To set your password, open ${link || "the website, choose Log in, then Forgot password"} and enter this email.`,
  ]);
};

export const passwordResetRequiredMessage = ({ name }) => {
  const link = siteLink("/forgot-password");
  return notice("Please set a new password", [
    greeting(name),
    `For the security of your ${CA_PRODUCT.name} account, your password has been reset and you have been logged out.`,
    `To choose a new one, ${link ? `open ${link}` : 'choose "Forgot password" on the login page'}.`,
  ]);
};

/* What an admin did to a host's session. The reason here is feedback written FOR the host. */
export const guidanceStatusMessage = ({ name, title, count, event, reason }) => {
  const named = `Your session "${title}"`;
  const copy = {
    created: ["A session was added for you", `An admin created the session "${title}" on your account.`],
    approved: ["Your session is published", `${named} has been approved and published.`],
    rejected: ["Your session needs changes", `${named} was not approved.`],
    unpublished: ["Your session was unpublished", `${named} is no longer public. It is now a draft.`],
    updated: ["Your session was changed", `An admin changed the time or meeting link of "${title}". Please check it.`],
    cancelled: ["Your session was cancelled", `${named} was cancelled by an admin.`],
    removed: ["Your session was removed", `${named} was removed by an admin.`],
    reinstated: ["Your session is back", `${named} was reinstated as a draft.`],
    deleted: ["Your session was deleted", `${named} was deleted by an admin.`],
    createdMany: ["Sessions were added for you", `An admin created ${count} sessions on your account.`],
    takenDown: ["Your sessions were removed", `An admin removed ${count} of your sessions from public view.`],
  };
  const [subject, line] = copy[event];
  return notice(subject, [greeting(name), line, ...(reason ? [`Note from our team: ${reason}`] : [])]);
};

export const sendCaMail = async (to, { subject, text, html }, devNote = "") => {
  // Local development only: print instead of sending.
  if (process.env.NODE_ENV !== "production" && process.env.CA_DEV_LOG_OTP === "true") {
    console.log(`[ca dev mail] to=${to} subject="${subject}" ${devNote}`);
    return;
  }
  // Codes are sent directly, never through the background queue.
  await deliverMail(to, subject, text, html, { replyTo: caSupportEmail() });
};
