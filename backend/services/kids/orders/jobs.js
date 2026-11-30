import { checkOpenParcels } from "../fulfilment/booking.js";
import { checkOpenRefunds } from "./cancellation.js";
import { checkOpenOrders } from "./checkout.js";
import { sendWaitingEmails } from "./orderMail.js";
import { checkOpenReturnFees } from "./returns.js";

/* Every 2 minutes: finish payments we haven't heard about, and send any waiting purchase emails. */
export const startKidsOrderJobs = () => {
  if (process.env.KIDS_ORDER_JOBS_ENABLED === "false") return;
  const run = () =>
    Promise.resolve()
      .then(() => checkOpenOrders())
      .then(() => checkOpenRefunds())
      .then(() => checkOpenReturnFees())
      .then(() => checkOpenParcels())
      .then(() => sendWaitingEmails())
      .catch((error) => console.error("[kids orders] jobs:", error.message));
  setTimeout(run, 45_000).unref();
  setInterval(run, 2 * 60_000).unref();
};
