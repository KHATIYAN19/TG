/* Buying with the checkout form, with or without an account. See backend/KIDS_ORDERS.md. */
import { notify, paidWithoutWindow, placedWithoutPayment, returnDone, REVIEW_DONE, said } from "../lib/notify.js";
import { getAttribution } from "../lib/attribution.js";
import { api } from "./client.js";

const id = encodeURIComponent;
const keyed = (path, key, body) => api(`/checkout/orders/${path}`, { body, headers: { "X-Order-Key": key } });

export const checkoutApi = {
  // `auth` sends the sign-in along when there is one, so the order lands in that account.
  quote: (body, auth) => api("/checkout/quote", { body, auth }),
  start: (body, auth) => notify(api("/checkout/orders", { body: { ...body, attribution: getAttribution() }, auth }), placedWithoutPayment),
  verify: (orderId, key, payload) => keyed(`${id(orderId)}/verify`, key, payload ? { payload } : {}),
  pay: (orderId, key, body) => notify(keyed(`${id(orderId)}/pay`, key, body), paidWithoutWindow),
  address: (orderId, key, body) => notify(keyed(`${id(orderId)}/address`, key, body)),
  returnQuote: (orderId, key, body) => keyed(`${id(orderId)}/returns/quote`, key, body),
  returnCreate: (orderId, key, body) => notify(keyed(`${id(orderId)}/returns`, key, body), said("Your request is sent.")),
  returnAction: (orderId, key, returnId, action, body = {}) => notify(keyed(`${id(orderId)}/returns/${returnId}/${action}`, key, body), returnDone(action)),
  cartQuote: (body, auth) => api("/checkout/cart/quote", { body, auth }),
  cartStart: (body, auth) => notify(api("/checkout/cart/orders", { body: { ...body, attribution: getAttribution() }, auth }), placedWithoutPayment),
  cancelQuote: (orderId, key, body = {}) => keyed(`${id(orderId)}/cancel-quote`, key, body),
  cancel: (orderId, key, body) => notify(keyed(`${id(orderId)}/cancel`, key, body), said("Cancellation done.")),
  download: (orderId, key, fileId) => keyed(`${id(orderId)}/files/${fileId}/download`, key),
  downloadAll: (orderId, key) => keyed(`${id(orderId)}/download-all`, key, {}),
  review: (orderId, key, body) => notify(keyed(`${id(orderId)}/reviews`, key, body), REVIEW_DONE),
};

export const reviewsApi = {
  mine: (slug, kind = "book") => api(`/reviews/mine?slug=${id(slug)}${kind === "product" ? "&kind=product" : ""}`, { method: "GET", auth: true }),
  save: (body) => notify(api("/reviews", { body, auth: true }), REVIEW_DONE),
};
