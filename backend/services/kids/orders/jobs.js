import { checkOpenParcels } from "../fulfilment/booking.js";
import { checkOpenRefunds } from "./cancellation.js";
import { checkOpenOrders } from "./checkout.js";
import { sendWaitingNotices } from "../mail.js";
import { sendWaitingEmails } from "./orderMail.js";
import { checkOpenReturnFees } from "./returns.js";

/* Emails have a clock of their own: a buyer is waiting, and the other checks can be slow. */
let mailing = false;
const retryMail = async () => {
  if (mailing) return;
  mailing = true;
  try {
    await sendWaitingEmails();
    await sendWaitingNotices();
  }
  catch (error) { console.error("[kids mail] retry check:", error.message); }
  finally { mailing = false; }
};

/* Every 2 minutes: finish payments we haven't heard about. Every 20 seconds: retry waiting purchase emails. */
export const startKidsOrderJobs = () => {
  if (process.env.KIDS_ORDER_JOBS_ENABLED === "false") return;
  const run = () =>
    Promise.resolve()
      .then(() => checkOpenOrders())
      .then(() => checkOpenRefunds())
      .then(() => checkOpenReturnFees())
      .then(() => checkOpenParcels())
      .catch((error) => console.error("[kids orders] jobs:", error.message));
  setTimeout(run, 45_000).unref();
  setInterval(run, 2 * 60_000).unref();
  setInterval(retryMail, 20_000).unref();
};
