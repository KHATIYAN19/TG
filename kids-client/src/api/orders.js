/* Buying and downloading. Every call needs a signed-in buyer. See backend/KIDS_ORDERS.md. */
import { api } from "./client.js";

const call = (path, method = "GET", body) => api(path, { method, body, auth: true });

export const ordersApi = {
  create: (body) => call("/orders", "POST", body),
  verify: (orderId, payload) => call(`/orders/${encodeURIComponent(orderId)}/verify`, "POST", payload ? { payload } : {}),
  pay: (orderId, body) => call(`/orders/${encodeURIComponent(orderId)}/pay`, "POST", body),
  address: (orderId, body) => call(`/orders/${encodeURIComponent(orderId)}/address`, "POST", body),
  returnQuote: (orderId, body) => call(`/orders/${encodeURIComponent(orderId)}/returns/quote`, "POST", body),
  returnCreate: (orderId, body) => call(`/orders/${encodeURIComponent(orderId)}/returns`, "POST", body),
  returnAction: (orderId, returnId, action, body = {}) => call(`/orders/${encodeURIComponent(orderId)}/returns/${returnId}/${action}`, "POST", body),
  cancelQuote: (orderId, body = {}) => call(`/orders/${encodeURIComponent(orderId)}/cancel-quote`, "POST", body),
  cancel: (orderId, body) => call(`/orders/${encodeURIComponent(orderId)}/cancel`, "POST", body),
  owned: (slug) => call(`/library/owned?slug=${encodeURIComponent(slug)}`),
  library: () => call("/library"),
  books: () => call("/library/books"),
  download: (orderId, fileId) => call(`/library/${encodeURIComponent(orderId)}/files/${fileId}/download`, "POST"),
};
