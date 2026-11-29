import { KIDS, KIDS_DOMAIN, kidsAuthConfig, kidsMailFrom, kidsSupportEmail } from "../../config/kids.js";
import { deliverMail } from "../../utils/MailSender.js";
import { esc } from "../mail/templates.js";
import { emailHeader } from "./brandMail.js";

const layout = (title, inner) => `<!doctype html>
<html><body style="margin:0;padding:24px 12px;background:#fff8ee;font-family:Arial,Helvetica,sans-serif;color:#2b2118;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #f1e2cc;border-radius:14px;">
    <tr><td style="padding:28px 24px;">
      ${emailHeader()}
      <h1 style="margin:0 0 18px;font-size:22px;line-height:28px;">${esc(title)}</h1>
      ${inner}
      <p style="margin:24px 0 0;font-size:13px;line-height:20px;color:#7a6a5a;">${kidsSupportEmail() ? `Need help? Write to ${esc(kidsSupportEmail())}.` : `Visit us at ${KIDS_DOMAIN}.`}</p>
    </td></tr>
  </table>
</body></html>`;

const para = (text) => `<p style="margin:0 0 14px;font-size:16px;line-height:24px;">${esc(text)}</p>`;

const COPY = {
  signup: { subject: "Verify your email", intro: "Enter this code to finish creating your account." },
  login: { subject: "Your login code", intro: "Enter this code to finish signing in." },
  reset: { subject: "Reset your password", intro: "Enter this code to choose a new password." },
};

export const otpMessage = ({ purpose, name, code }) => {
  const { subject, intro } = COPY[purpose];
  const hello = `Hi ${String(name || "there").trim().split(/\s+/)[0]},`;
  const note = `The code expires in ${kidsAuthConfig.otpMinutes} minutes. Never share it with anyone. If you did not ask for it, you can ignore this email.`;
  return {
    subject: `${subject} | ${KIDS.name}`,
    text: `${hello}\n\n${intro}\n\n${code}\n\n${note}`,
    html: layout(
      subject,
      `${para(hello)}${para(intro)}
       <p style="margin:0 0 18px;padding:16px;text-align:center;background:#fff3df;border:1px dashed #e8a54b;border-radius:10px;font:700 34px/40px monospace;letter-spacing:8px;">${esc(code)}</p>
       ${para(note)}`
    ),
  };
};

/* Sent instead of a code when someone signs up with an email that already has an account. */
export const alreadyRegisteredMessage = () => {
  const lines = [
    "Hi,",
    `Someone (hopefully you) tried to create a ${KIDS.name} account with this email, but you already have one.`,
    'Please sign in instead. If you forgot your password, use "Forgot password". If this was not you, no action is needed.',
  ];
  return {
    subject: `You already have an account | ${KIDS.name}`,
    text: lines.join("\n\n"),
    html: layout("You already have an account", lines.map(para).join("")),
  };
};

export const sendKidsMail = async (to, { subject, text, html }, devNote = "") => {
  // Local development only: print instead of sending.
  if (process.env.NODE_ENV !== "production" && process.env.KIDS_DEV_LOG_OTP === "true") {
    console.log(`[kids dev mail] to=${to} subject="${subject}" ${devNote}`);
    return;
  }
  // Codes are sent directly, never through the background queue.
  await deliverMail(to, subject, text, html, { from: kidsMailFrom(), ...(kidsSupportEmail() ? { replyTo: kidsSupportEmail() } : {}) });
};
