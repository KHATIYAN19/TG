/* Account emails: codes, welcome, password changed. */
import { KIDS, kidsAuthConfig, kidsFrontendUrl } from "../../../config/kids.js";
import { buildEmail, firstName } from "./kit.js";

const CODES = {
  signup: { subject: "Verify your email", tag: "Sign up", intro: "Enter this code to finish creating your account." },
  login: { subject: "Your login code", tag: "Sign in", intro: "Enter this code to finish signing in." },
  reset: { subject: "Reset your password", tag: "Password reset", intro: "Enter this code to choose a new password." },
};

export const otpMessage = ({ purpose, name, code }) => {
  const { subject, tag, intro } = CODES[purpose];
  const minutes = kidsAuthConfig.otpMinutes;
  // secret: the email record keeps no copy of a message carrying a code.
  return { kind: `${purpose}_code`, secret: true, ...buildEmail({
    subject: `${subject} | ${KIDS.name}`,
    // The code itself is left out of the preview line, which can show on a locked phone.
    preheader: `Your code expires in ${minutes} minutes.`,
    tag: [tag, "plum"], title: subject, hello: `Hi ${firstName(name)},`,
    blocks: [
      { type: "text", text: intro },
      { type: "code", code },
      { type: "text", text: `The code expires in ${minutes} minutes. Never share it with anyone. We will never ask you for it.` },
      { type: "text", muted: true, text: purpose === "reset" ? "Didn't ask to reset your password? Ignore this email. Your password stays the same." : "Didn't ask for this? You can ignore this email." },
    ],
  }) };
};

/* Sent instead of a code when someone signs up with an email that already has an account. */
export const alreadyRegisteredMessage = () => ({
  kind: "already_registered",
  ...buildEmail({
    subject: `You already have an account | ${KIDS.name}`,
    tag: ["Account", "blue"], title: "You already have an account", hello: "Hi,",
    blocks: [
      { type: "text", text: `Someone (hopefully you) tried to create a ${KIDS.name} account with this email, but you already have one.` },
      { type: "button", label: "Log in", url: `${kidsFrontendUrl()}/login` },
      { type: "link", label: "Forgot your password?", url: `${kidsFrontendUrl()}/forgot-password` },
      { type: "text", muted: true, text: "If this was not you, no action is needed." },
    ],
  }),
});

export const welcomeMessage = ({ name }) => ({
  kind: "welcome",
  ...buildEmail({
    subject: `Welcome to ${KIDS.name}`,
    preheader: "Your account is ready.",
    tag: ["Welcome", "green"], title: `Welcome to ${KIDS.name}!`, hello: `Hi ${firstName(name)},`,
    blocks: [
      { type: "text", text: "Your account is ready. You can follow your orders, add delivery addresses and review what you buy, all in one place." },
      { type: "button", label: "Start shopping", url: `${kidsFrontendUrl()}/shop` },
      { type: "text", muted: true, text: "Orders you made earlier with this email, without logging in, appear under My orders." },
    ],
  }),
});

export const passwordChangedMessage = ({ name }) => ({
  kind: "password_changed",
  ...buildEmail({
    subject: `Your password was changed | ${KIDS.name}`,
    preheader: "If this wasn't you, reset it now.",
    tag: ["Security", "amber"], title: "Your password was changed", hello: `Hi ${firstName(name)},`,
    blocks: [
      { type: "text", text: "The password of your account has just been changed." },
      { type: "box", tone: "amber", title: "Wasn't you?", lines: ["Reset your password straight away and tell us."] },
      { type: "button", label: "Reset password", url: `${kidsFrontendUrl()}/forgot-password` },
    ],
  }),
});
