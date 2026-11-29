import { api } from "../../api/client.js";

const query = (params) => {
  const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== "" && v !== undefined && v !== null && v !== false));
  return q.size ? `?${q}` : "";
};

/* Every admin call is signed with the admin's token; the server checks the role again. */
const call = (path, method = "GET", body) => api(`/admin${path}`, { method, body, auth: true });

export const adminApi = {
  meta: () => call("/catalog/meta"),
  summary: () => call("/catalog/summary"),

  books: (params) => call(`/books${query(params)}`),
  book: (id) => call(`/books/${id}`),
  createBook: (body) => call("/books", "POST", body),
  updateBook: (id, body) => call(`/books/${id}`, "PATCH", body),
  bookAction: (id, action) => call(`/books/${id}/${action}`, "POST"), // publish, unpublish, archive, restore, duplicate
  trashBook: (id) => call(`/books/${id}`, "DELETE"),
  deleteBook: (id, confirmSlug) => call(`/books/${id}/permanent`, "DELETE", { confirmSlug }),
  bulkBooks: (ids, action) => call("/books/bulk", "POST", { ids, action }),
  setFormat: (id, format, enabled) => call(`/books/${id}/formats/${format}`, "PATCH", { enabled }),
  setStock: (id, body) => call(`/books/${id}/stock`, "PATCH", body),
  history: (id) => call(`/books/${id}/history`),
  fileLink: (id, fileId) => call(`/books/${id}/files/${fileId}/download`),

  products: (params) => call(`/products${query(params)}`),
  product: (id) => call(`/products/${id}`),
  createProduct: (body) => call("/products", "POST", body),
  updateProduct: (id, body) => call(`/products/${id}`, "PATCH", body),
  productAction: (id, action) => call(`/products/${id}/${action}`, "POST"), // publish, unpublish, archive, restore, duplicate
  trashProduct: (id) => call(`/products/${id}`, "DELETE"),
  deleteProduct: (id, confirmSlug) => call(`/products/${id}/permanent`, "DELETE", { confirmSlug }),
  bulkProducts: (ids, action) => call("/products/bulk", "POST", { ids, action }),
  setProductStock: (id, body) => call(`/products/${id}/stock`, "PATCH", body),
  productHistory: (id) => call(`/products/${id}/history`),

  returns: (params) => call(`/returns${query(params)}`),
  refundPreview: (id, returnId) => call(`/orders/${encodeURIComponent(id)}/returns/${returnId}/refund-preview`),
  returnAction: (id, returnId, action, body) => call(`/orders/${encodeURIComponent(id)}/returns/${returnId}/${action}`, "POST", body),
  cancelItems: (id, body) => call(`/orders/${encodeURIComponent(id)}/cancel-items`, "POST", body),

  dashboard: (params) => call(`/dashboard${query(params)}`),
  attention: () => call("/attention"),
  users: (params) => call(`/users${query(params)}`),
  user: (id) => call(`/users/${id}`),
  updateUser: (id, body) => call(`/users/${id}`, "PATCH", body),
  signOutUser: (id) => call(`/users/${id}/sign-out`, "POST"),
  payments: (params) => call(`/payments${query(params)}`),
  order: (id) => call(`/orders/${encodeURIComponent(id)}`),
  updateOrder: (id, body) => call(`/orders/${encodeURIComponent(id)}`, "PATCH", body),
  deleteOrder: (id, body) => call(`/orders/${encodeURIComponent(id)}`, "DELETE", body),
  bulkDeleteOrders: (body) => call("/orders/bulk-delete", "POST", body),
  bookReviewSummary: (id) => call(`/reviews/books/${id}`),
  orders: (params) => call(`/orders${query(params)}`),
  recheckOrder: (id) => call(`/orders/${id}/recheck`, "POST"),
  resendEmail: (id) => call(`/orders/${id}/resend-email`, "POST"),
  startRefund: (id) => call(`/orders/${id}/refund`, "POST"),
  checkRefund: (id) => call(`/orders/${id}/refund/check`, "POST"),
  setDelivery: (id, body) => call(`/orders/${id}/delivery`, "PATCH", body),
  setAccess: (id, body) => call(`/orders/${id}/access`, "PATCH", body),
  resetDownloads: (id) => call(`/orders/${id}/reset-downloads`, "POST"),
  bundles: () => call("/bundles?limit=50&sort=newest"),
  bundle: (id) => call(`/bundles/${id}`),
  createBundle: (body) => call("/bundles", "POST", body),
  updateBundle: (id, body) => call(`/bundles/${id}`, "PATCH", body),
  bundleAction: (id, action) => call(`/bundles/${id}/${action}`, "POST"),
  trashBundle: (id) => call(`/bundles/${id}`, "DELETE"),
  coupons: () => call("/coupons"),
  createCoupon: (body) => call("/coupons", "POST", body),
  updateCoupon: (id, body) => call(`/coupons/${id}`, "PATCH", body),
  reviews: (params) => call(`/reviews${query(params)}`),
  bookRatings: () => call("/reviews/books"),
  updateReview: (id, body) => call(`/reviews/${id}`, "PATCH", body),
  settings: () => call("/settings"),
  saveSettings: (body) => call("/settings", "PATCH", body),

  presign: (files) => call("/uploads/presign-batch", "POST", { files }),

  videos: (params) => call(`/videos${query(params)}`),
  video: (id) => call(`/videos/${id}`),
  createVideo: (body) => call("/videos", "POST", body),
  videoUpload: (id) => call(`/videos/${id}/upload`),
  completeVideo: (id) => call(`/videos/${id}/complete`, "POST"),
  retryVideo: (id) => call(`/videos/${id}/retry`, "POST"),
  deleteVideo: (id) => call(`/videos/${id}`, "DELETE"),
};
