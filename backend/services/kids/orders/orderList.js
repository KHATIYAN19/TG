/*
  THE "MY ORDERS" LIST. One short line per order, and built to be fast: the database is asked as few times
  as possible, because each question is a round trip.

    1. every order of this buyer that the list could show, in ONE query;
    2. the pictures of what is in them (one query per kind of item, together), kept for a few minutes,
       so a second visit asks nothing here.

  Everything else about an order (files, address, tracking, returns, cancelling) is loaded when it is opened.
  Nothing here waits for a payment company.
*/
import KidsOrder from "../../../models/kids/KidsOrder.js";
import { createDownloadUrl, isStorageConfigured } from "../storage/index.js";
import { activeQuantity, isDownload, itemDocs, itemId, itemsTitle, kindOf, stillBought } from "./itemRef.js";

const DAY = 86400_000;
const SHOWN = 100;
const FIELDS = [
  "orderId status kind amountPaise createdAt replacedBy bundle.title bundle.id",
  "cart.subtotalPaise cancellation.at delivery.status delivery.deliveredAt access payment.paidAt payment.gatewayOrderId",
  "items.book items.product items.bundle items.format items.title items.quantity items.cancelledQuantity items.returnedQuantity items.expiresAt items.files.fileId",
].join(" ");

const past = (date) => Boolean(date && date <= new Date());

/*
  Where an order stands, as one word:
  unpaid · awaiting_address · placed · packed · shipped · delivered · ready (downloads) · cancelled · refunded · expired · closed
*/
const stageOf = (order, files) => {
  const parcelGone = order.delivery?.status === "cancelled";
  // The parcel was cancelled but printable books remain: what is left is a download.
  if (order.cancellation?.at || (parcelGone && !files)) return "cancelled";
  if (order.status !== "paid") return "unpaid";
  if (order.access?.revokedAt) return "closed";
  if (order.kind === "physical" && !parcelGone) return order.delivery?.status || "placed";
  if (files) return "ready";
  if (past(order.access?.expiresAt) || order.items.some((i) => past(i.expiresAt))) return "expired";
  return "refunded";
};

/* The files the buyer can have right now. */
const openFileCount = (order) =>
  order.status === "paid" && !order.access?.revokedAt && !past(order.access?.expiresAt)
    ? order.items.reduce((n, i) => n + (stillBought(i) && !past(i.expiresAt) ? i.files?.length || 0 : 0), 0)
    : 0;

/*
  Unfinished printed orders still worth showing: each cart, and for single books only the latest try,
  unless that book was bought afterwards. `orders` are newest first.
*/
export const unpaidToShow = (orders, paid) => {
  const seen = new Set();
  return orders.filter((order) => {
    if (order.cart?.subtotalPaise !== undefined) return !order.cancellation?.at;
    const book = String(itemId(order.items[0]));
    if (seen.has(book)) return false;
    seen.add(book);
    // A cancelled latest try also hides the older ones for that book.
    if (order.cancellation?.at) return false;
    return !paid.some((p) => p.kind === "physical" && p.cart?.subtotalPaise === undefined && p.createdAt > order.createdAt && String(itemId(p.items[0])) === book);
  });
};

/* ---------------- pictures ---------------- */

const KEEP_MS = 10 * 60_000;
const MAX_KEPT = 2000;
const pictures = new Map(); // item id -> { url, until }

/* The smallest copy of each item's cover. Remembered a few minutes: the signed link lasts longer than that. */
const coversFor = async (items) => {
  const now = Date.now();
  const missing = new Map();
  for (const item of items) {
    const id = String(itemId(item));
    if (!(pictures.get(id)?.until > now)) missing.set(id, item);
  }
  if (missing.size) {
    const docs = await itemDocs([...missing.values()], "media.cover.key media.cover.variants");
    await Promise.all([...missing.keys()].map(async (id) => {
      const cover = docs.get(id)?.media?.cover;
      const key = cover?.variants?.[0]?.key || cover?.key;
      const url = key && isStorageConfigured() ? (await createDownloadUrl(key, { stable: true, ttl: 3600 })).url : null;
      pictures.set(id, { url, until: now + KEEP_MS });
    }));
    while (pictures.size > MAX_KEPT) pictures.delete(pictures.keys().next().value);
  }
  return (item) => pictures.get(String(itemId(item)))?.url || null;
};

/* ---------------- the list ---------------- */

const row = (order, cover) => {
  const files = openFileCount(order);
  const units = order.items.reduce((t, i) => t + (i.quantity || 1), 0);
  const printed = order.items.some((i) => !isDownload(i));
  // The picture of something still on the order comes first.
  const first = order.items.find((i) => activeQuantity(i) > 0) || order.items[0];
  return {
    orderId: order.orderId,
    stage: stageOf(order, files),
    title: itemsTitle(order),
    isBundle: Boolean(order.bundle?.id),
    lines: order.items.length,
    units,
    printed,
    printable: order.items.some(isDownload),
    files,
    amountPaise: order.amountPaise,
    paid: order.status === "paid",
    at: order.payment?.paidAt || order.createdAt,
    deliveredAt: order.delivery?.deliveredAt || null,
    kind: kindOf(first),
    cover: cover(first),
  };
};

/* { orders: [...], unconfirmed } for one account. Reads only. */
export const buyerOrderList = async (userId) => {
  const monthAgo = new Date(Date.now() - 30 * DAY);
  const found = await KidsOrder.find({
    user: userId,
    $or: [{ status: "paid" }, { status: { $in: ["created", "failed"] }, createdAt: { $gt: monthAgo } }],
  }).select(FIELDS).sort({ createdAt: -1 }).limit(SHOWN + 60).lean();

  const paid = found.filter((o) => o.status === "paid");
  const open = found.filter((o) => o.status !== "paid" && o.kind === "physical" && !o.replacedBy && o.payment?.gatewayOrderId);
  const shown = [...unpaidToShow(open, paid), ...paid].slice(0, SHOWN);
  // A download payment from the last hour that the gateway hasn't confirmed yet.
  const unconfirmed = found.filter((o) => o.status === "created" && o.kind !== "physical" && o.createdAt > new Date(Date.now() - 3600_000)).length;

  const cover = await coversFor(shown.map((o) => o.items.find((i) => activeQuantity(i) > 0) || o.items[0]));
  const orders = shown.map((o) => row(o, cover)).sort((a, b) => b.at - a.at);
  return { orders, unconfirmed };
};
