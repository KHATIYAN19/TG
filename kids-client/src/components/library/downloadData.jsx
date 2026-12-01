/* Turns an order from the server into what <Downloads> shows, and says where its links come from. */
import { checkoutApi } from "../../api/checkout.js";
import { API_BASE } from "../../api/client.js";
import { ordersApi } from "../../api/orders.js";

const day = (d) => new Date(d).toLocaleDateString("en-IN", { dateStyle: "medium" });

/* A word on a book whose files have limits, or that has none any more. */
const noteFor = (order, item) => {
  if (item.access === "expired") return <p className="text-sm font-bold text-danger">Your access ended on {day(item.expiresAt || order.expiresAt)}.</p>;
  if (item.returnedQuantity > 0) return <p className="text-sm font-bold">Refunded, so its download is switched off.</p>;
  if (item.access === "active" && item.expiresAt) return <p className="text-sm text-muted">Available until {day(item.expiresAt)}</p>;
  return null;
};

export const downloadGroups = (order) =>
  order.items
    // Printed books and games have nothing to download.
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => order.kind !== "physical" || item.printable)
    .map(({ item, index }) => ({ id: item.lineId || `${item.bookSlug}-${index}`, title: item.title, slug: item.slug, cover: item.cover, files: item.files, note: noteFor(order, item) }));

/* By the order's key for a buyer who hasn't signed in; by account otherwise. */
export const fileSources = (orderId, orderKey) => ({
  getLink: (fileId) => (orderKey ? checkoutApi.download(orderId, orderKey, fileId) : ordersApi.download(orderId, fileId)),
  getZip: async () => {
    const zip = await (orderKey ? checkoutApi.downloadAll(orderId, orderKey) : ordersApi.downloadAll(orderId));
    return { ...zip, url: `${API_BASE}${zip.path}` };
  },
});
