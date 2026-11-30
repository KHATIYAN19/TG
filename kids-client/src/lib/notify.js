/* Toasts for things that change data. The <Toaster> that shows them is in App.jsx. */
import toast from "react-hot-toast";

export const toastError = (error) => toast.error(error.message, { id: error.message });

/*
  Waits for a request and says how it went. `done` is the success text, or a function of the answer
  (return "" to stay quiet). Calls that share an `id` replace each other's toast, so saving and then
  publishing shows one message. The error is passed on, so forms still show it beside their fields.
*/
export const notify = (request, done, id) =>
  request.then(
    (result) => {
      const text = typeof done === "function" ? done(result) : done;
      if (text) toast.success(text, { id });
      return result;
    },
    (error) => {
      toastError(error);
      throw error;
    }
  );

/* The server's own wording when it sends one. */
export const said = (fallback) => (result) => result.message || fallback;

/* Buyer wording. A payment made in the payment window is announced by openPayment instead. */
export const REVIEW_DONE = "Thanks! Your review is saved.";
export const placedWithoutPayment = (r) => (r.checkout ? "" : "Order placed.");
export const paidWithoutWindow = (r) => (!r.checkout && r.state === "paid" ? "Payment received." : "");
export const returnDone = (action) => (r) => (action === "withdraw" ? r.message || "Request withdrawn." : "");
