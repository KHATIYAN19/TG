/* The top of every store email: the logo. Mail apps that block pictures show the name instead. */
import { KIDS, kidsFrontendUrl } from "../../config/kids.js";
import { esc } from "../mail/templates.js";

export const emailHeader = () =>
  `<p style="margin:0 0 18px;"><img src="${esc(kidsFrontendUrl())}/email-logo.png" width="170" alt="${esc(KIDS.name)}" style="display:block;border:0;width:170px;height:auto;font:700 24px/30px Arial,Helvetica,sans-serif;color:#752670;"></p>`;
