/* Buying and downloading. Every call needs a signed-in buyer. See backend/KIDS_ORDERS.md. */
import { notify, paidWithoutWindow, returnDone, said } from "../lib/notify.js";
import { api } from "./client.js";

const call = (path, method = "GET", body) => api(path, { method, body, auth: true });

/* A call that changes an order, with a toast for how it went. */
const change = (path, body, done) => notify(call(path, "POST", body), done);

export const ordersApi = {
  create: (body) => change("/orders", body, "Order created."),
  verify: (orderId, payload) => call(`/orders/${encodeURIComponent(orderId)}/verify`, "POST", payload ? { payload } : {}),
  pay: (orderId, body) => change(`/orders/${encodeURIComponent(orderId)}/pay`, body, paidWithoutWindow),
  address: (orderId, body) => change(`/orders/${encodeURIComponent(orderId)}/address`, body),
  returnQuote: (orderId, body) => call(`/orders/${encodeURIComponent(orderId)}/returns/quote`, "POST", body),
  returnCreate: (orderId, body) => change(`/orders/${encodeURIComponent(orderId)}/returns`, body, said("Your request is sent.")),
  returnAction: (orderId, returnId, action, body = {}) => notify(call(`/orders/${encodeURIComponent(orderId)}/returns/${returnId}/${action}`, "POST", body), returnDone(action)),
  cancelQuote: (orderId, body = {}) => call(`/orders/${encodeURIComponent(orderId)}/cancel-quote`, "POST", body),
  cancel: (orderId, body) => change(`/orders/${encodeURIComponent(orderId)}/cancel`, body, said("Cancellation done.")),
  owned: (slug) => call(`/library/owned?slug=${encodeURIComponent(slug)}`),
  list: () => call("/library/orders"),
  one: (orderId) => call(`/library/orders/${encodeURIComponent(orderId)}`),
  checkPayments: () => call("/library/check-payments", "POST"),
  books: () => call("/library/books"),
  download: (orderId, fileId) => call(`/library/${encodeURIComponent(orderId)}/files/${fileId}/download`, "POST"),
  downloadAll: (orderId) => call(`/library/${encodeURIComponent(orderId)}/download-all`, "POST"),
};
