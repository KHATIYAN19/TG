import { api } from "../../api/client.js";
import { notify, said } from "../../lib/notify.js";

const query = (params) => {
  const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== "" && v !== undefined && v !== null && v !== false));
  return q.size ? `?${q}` : "";
};

/* Every admin call is signed with the admin's token; the server checks the role again. */
const call = (path, method = "GET", body) => api(`/admin${path}`, { method, body, auth: true });

/* A call that changes something, with a toast for how it went. */
const change = (path, method, body, done, id) => notify(call(path, method, body), done, id);

const parcelPath = (id, parcel) => `/orders/${encodeURIComponent(id)}/parcels${parcel ? `/${parcel}` : ""}`;

const ACTION_DONE = { publish: "Published.", unpublish: "Moved back to draft.", archive: "Archived.", restore: "Restored as a draft.", duplicate: "Copy saved as a draft.", trash: "Moved to the trash." };
const bulkDone = (text) => (r) => (r.done ? `${r.done} ${text}` : "");

export const adminApi = {
  meta: () => call("/catalog/meta"),
  summary: () => call("/catalog/summary"),

  books: (params) => call(`/books${query(params)}`),
  book: (id) => call(`/books/${id}`),
  createBook: (body) => change("/books", "POST", body, "Book saved as a draft.", "book"),
  updateBook: (id, body) => change(`/books/${id}`, "PATCH", body, "Changes saved.", "book"),
  bookAction: (id, action) => change(`/books/${id}/${action}`, "POST", undefined, said(ACTION_DONE[action] || "Book updated."), "book"), // publish, unpublish, archive, restore, duplicate
  trashBook: (id) => change(`/books/${id}`, "DELETE", undefined, said(ACTION_DONE.trash)),
  deleteBook: (id, confirmSlug) => change(`/books/${id}/permanent`, "DELETE", { confirmSlug }, "Book deleted for good."),
  bulkBooks: (ids, action) => change("/books/bulk", "POST", { ids, action }, bulkDone("updated.")),
  setFormat: (id, format, enabled) => change(`/books/${id}/formats/${format}`, "PATCH", { enabled }, said("Format updated.")),
  setStock: (id, body) => change(`/books/${id}/stock`, "PATCH", body, "Stock updated."),
  history: (id) => call(`/books/${id}/history`),
  fileLink: (id, fileId) => call(`/books/${id}/files/${fileId}/download`),

  products: (params) => call(`/products${query(params)}`),
  product: (id) => call(`/products/${id}`),
  createProduct: (body) => change("/products", "POST", body, "Product saved as a draft.", "product"),
  updateProduct: (id, body) => change(`/products/${id}`, "PATCH", body, "Changes saved.", "product"),
  productAction: (id, action) => change(`/products/${id}/${action}`, "POST", undefined, said(ACTION_DONE[action] || "Product updated."), "product"), // publish, unpublish, archive, restore, duplicate
  trashProduct: (id) => change(`/products/${id}`, "DELETE", undefined, said(ACTION_DONE.trash)),
  deleteProduct: (id, confirmSlug) => change(`/products/${id}/permanent`, "DELETE", { confirmSlug }, "Product deleted for good."),
  bulkProducts: (ids, action) => change("/products/bulk", "POST", { ids, action }, bulkDone("updated.")),
  setProductStock: (id, body) => change(`/products/${id}/stock`, "PATCH", body, "Stock updated."),
  productHistory: (id) => call(`/products/${id}/history`),

  returns: (params) => call(`/returns${query(params)}`),
  refundPreview: (id, returnId) => call(`/orders/${encodeURIComponent(id)}/returns/${returnId}/refund-preview`),
  returnAction: (id, returnId, action, body) => change(`/orders/${encodeURIComponent(id)}/returns/${returnId}/${action}`, "POST", body, said("Request updated.")),
  cancelItems: (id, body) => {
    const path = `/orders/${encodeURIComponent(id)}/cancel-items`;
    // A preview only works out the figures, so it says nothing.
    return body.preview ? call(path, "POST", body) : change(path, "POST", body, said("Items cancelled."));
  },

  dashboard: (params) => call(`/dashboard${query(params)}`),
  attention: () => call("/attention"),

  emails: (params) => call(`/emails${query(params)}`),
  email: (id) => call(`/emails/${id}`),
  retryEmail: (id, body) => change(`/emails/${id}/retry`, "POST", body, said("Sent.")),
  stopEmail: (id) => change(`/emails/${id}/stop`, "POST", undefined, said("Retries stopped.")),
  handleEmail: (id, handled) => change(`/emails/${id}/handled`, "POST", { handled }, said("Saved.")),
  bulkEmails: (body) => change("/emails/bulk", "POST", body, (r) => (r.done ? `${r.done} ${body.action === "retry" ? "being sent." : "marked as handled."}` : "")),
  users: (params) => call(`/users${query(params)}`),
  user: (id) => call(`/users/${id}`),
  updateUser: (id, body) => change(`/users/${id}`, "PATCH", body, said("User updated.")),
  signOutUser: (id) => change(`/users/${id}/sign-out`, "POST", undefined, said("Signed out everywhere.")),
  payments: (params) => call(`/payments${query(params)}`),
  order: (id) => call(`/orders/${encodeURIComponent(id)}`),
  updateOrder: (id, body) => change(`/orders/${encodeURIComponent(id)}`, "PATCH", body, said("Order updated.")),
  deleteOrder: (id, body) => change(`/orders/${encodeURIComponent(id)}`, "DELETE", body, said("Order deleted for good.")),
  bulkDeleteOrders: (body) => change("/orders/bulk-delete", "POST", body, bulkDone("deleted for good.")),
  bookReviewSummary: (id) => call(`/reviews/books/${id}`),
  orders: (params) => call(`/orders${query(params)}`),
  recheckOrder: (id) => change(`/orders/${id}/recheck`, "POST"),
  resendEmail: (id) => change(`/orders/${id}/resend-email`, "POST", undefined, said("Email sent.")),
  startRefund: (id) => change(`/orders/${id}/refund`, "POST", undefined, said("Refund started.")),
  checkRefund: (id) => change(`/orders/${id}/refund/check`, "POST"),
  setDelivery: (id, body) => change(`/orders/${id}/delivery`, "PATCH", body,
    { cancelled: "Order cancelled.", shipped: "Marked shipped. The buyer is being emailed." }[body.status] || "Delivery updated."),
  fulfilment: (params) => call(`/fulfilment${query(params)}`),
  fulfilmentOptions: (pickups) => call(`/fulfilment/options${query({ pickups: pickups ? "1" : "" })}`),
  addParcel: (id, body) => change(parcelPath(id), "POST", body, said("Parcel added.")),
  editParcel: (id, parcel, body) => change(parcelPath(id, parcel), "PATCH", body, said("Parcel saved.")),
  removeParcel: (id, parcel) => change(parcelPath(id, parcel), "DELETE", undefined, said("Parcel removed.")),
  parcelPreview: (id) => call(`${parcelPath(id)}/preview`),
  parcelAction: (id, parcel, action, body, method = "POST") => change(`${parcelPath(id, parcel)}/${action}`, method, body, said("Saved.")),
  courierRates: (id, parcel) => call(`${parcelPath(id, parcel)}/courier/rates`),
  setAccess: (id, body) => change(`/orders/${id}/access`, "PATCH", body, body.action === "revoke" ? "Access removed." : "Access restored."),
  resetDownloads: (id) => change(`/orders/${id}/reset-downloads`, "POST", undefined, "Download counts reset."),
  bundles: (params) => call(`/bundles${query(params || {})}`),
  bundle: (id) => call(`/bundles/${id}`),
  createBundle: (body) => change("/bundles", "POST", body, "Bundle saved.", "bundle"),
  updateBundle: (id, body) => change(`/bundles/${id}`, "PATCH", body, "Bundle saved.", "bundle"),
  bundleAction: (id, action) => change(`/bundles/${id}/${action}`, "POST", undefined,
    { publish: "Bundle published. It is now in the shop.", unpublish: "Bundle taken out of the shop." }[action] || said(ACTION_DONE[action] || "Bundle updated."), "bundle"), // also archive, restore, duplicate
  bulkBundles: (ids, action) => change("/bundles/bulk", "POST", { ids, action }, bulkDone("updated.")),
  deleteBundle: (id, confirmSlug) => change(`/bundles/${id}/permanent`, "DELETE", { confirmSlug }, "Bundle deleted for good."),
  trashBundle: (id) => change(`/bundles/${id}`, "DELETE", undefined, "Bundle moved to the trash."),
  coupons: () => call("/coupons"),
  createCoupon: (body) => change("/coupons", "POST", body, "Coupon created."),
  updateCoupon: (id, body) => change(`/coupons/${id}`, "PATCH", body, "Coupon updated."),
  deleteCoupon: (id) => change(`/coupons/${id}`, "DELETE", undefined, said("Coupon deleted for good.")),
  reviews: (params) => call(`/reviews${query(params)}`),
  bookRatings: () => call("/reviews/books"),
  updateReview: (id, body) => change(`/reviews/${id}`, "PATCH", body,
    body.hidden === undefined ? "Review saved." : body.hidden ? "Review hidden." : "Review shown."),
  settings: () => call("/settings"),
  saveSettings: (body) => change("/settings", "PATCH", body, said("Settings saved.")),
  testEmail: (body) => change("/settings/email/test", "POST", body, said("Test email sent.")),

  financeReport: (params) => call(`/finance/report${query(params)}`),
  financeOptions: () => call("/finance/options"),
  financeOrders: (params) => call(`/finance/orders${query(params)}`),
  financeEntries: (params) => call(`/finance/entries${query(params)}`),
  createEntry: (body) => change("/finance/entries", "POST", body, "Entry added.", "entry"),
  updateEntry: (id, body) => change(`/finance/entries/${id}`, "PATCH", body, "Changes saved.", "entry"),
  trashEntry: (id) => change(`/finance/entries/${id}`, "DELETE", undefined, "Moved to the trash.", "entry"),
  restoreEntry: (id) => change(`/finance/entries/${id}/restore`, "POST", undefined, "Entry restored.", "entry"),
  deleteEntry: (id) => change(`/finance/entries/${id}/permanent`, "DELETE", undefined, "Deleted for good.", "entry"),
  setSpend: (id, body) => change(`/orders/${encodeURIComponent(id)}/spend`, "PUT", body, "Order spend saved.", "spend"),
  clearSpend: (id) => change(`/orders/${encodeURIComponent(id)}/spend`, "DELETE", undefined, "Order spend removed.", "spend"),

  presign: (files) => call("/uploads/presign-batch", "POST", { files }),

  videos: (params) => call(`/videos${query(params)}`),
  video: (id) => call(`/videos/${id}`),
  createVideo: (body) => call("/videos", "POST", body),
  videoUpload: (id) => call(`/videos/${id}/upload`),
  completeVideo: (id) => call(`/videos/${id}/complete`, "POST"),
  retryVideo: (id) => change(`/videos/${id}/retry`, "POST", undefined, "Trying the video again."),
  deleteVideo: (id) => call(`/videos/${id}`, "DELETE"),
};
