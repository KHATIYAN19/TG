/* Buying with the checkout form, with or without an account. See backend/KIDS_ORDERS.md. */
import { api } from "./client.js";

const id = encodeURIComponent;
const keyed = (path, key, body) => api(`/checkout/orders/${path}`, { body, headers: { "X-Order-Key": key } });

export const checkoutApi = {
  // `auth` sends the sign-in along when there is one, so the order lands in that account.
  quote: (body, auth) => api("/checkout/quote", { body, auth }),
  start: (body, auth) => api("/checkout/orders", { body, auth }),
  verify: (orderId, key, payload) => keyed(`${id(orderId)}/verify`, key, payload ? { payload } : {}),
  pay: (orderId, key, body) => keyed(`${id(orderId)}/pay`, key, body),
  address: (orderId, key, body) => keyed(`${id(orderId)}/address`, key, body),
  returnQuote: (orderId, key, body) => keyed(`${id(orderId)}/returns/quote`, key, body),
  returnCreate: (orderId, key, body) => keyed(`${id(orderId)}/returns`, key, body),
  returnAction: (orderId, key, returnId, action, body = {}) => keyed(`${id(orderId)}/returns/${returnId}/${action}`, key, body),
  cartQuote: (body, auth) => api("/checkout/cart/quote", { body, auth }),
  cartStart: (body, auth) => api("/checkout/cart/orders", { body, auth }),
  cancelQuote: (orderId, key, body = {}) => keyed(`${id(orderId)}/cancel-quote`, key, body),
  cancel: (orderId, key, body) => keyed(`${id(orderId)}/cancel`, key, body),
  download: (orderId, key, fileId) => keyed(`${id(orderId)}/files/${fileId}/download`, key),
  review: (orderId, key, body) => keyed(`${id(orderId)}/reviews`, key, body),
};

export const reviewsApi = {
  mine: (slug, kind = "book") => api(`/reviews/mine?slug=${id(slug)}${kind === "product" ? "&kind=product" : ""}`, { method: "GET", auth: true }),
  save: (body) => api("/reviews", { body, auth: true }),
};
