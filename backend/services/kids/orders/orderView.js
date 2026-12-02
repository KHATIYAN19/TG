/* What a buyer sees of an order, and handing out its files. Storage keys and gateway internals stay on the server. */
import { createDownloadUrl } from "../storage/index.js";
import { publicAsset } from "../catalog/media.js";
import { getStoreSettings } from "../../../models/kids/KidsSettings.js";
import { KidsError } from "../errors.js";
import { buyerParcels } from "../fulfilment/buyerParcels.js";
import { hasLiveParcels } from "../fulfilment/rules.js";
import { countDownload, downloadsLeft, saveNames } from "./downloads.js";
import { publicAttribution } from "../../../utils/attribution.js";
import { orderReviews } from "../reviews.js";
import { feeFor, isCancellable, owedPaise, refundedPaise } from "./cancellation.js";
import { buyerBlock, buyerCancellable } from "./cartCancel.js";
import { canPayFee, lineIdOf, lineOptions } from "./returns.js";
import { activeQuantity, isDownload, itemDocs, itemId, itemsTitle, kindOf, stillBought } from "./itemRef.js";

const past = (date) => Boolean(date && date <= new Date());

/* Orders sent in parcels show each parcel; the single courier fields are for the rest. */
const deliveryView = (order, parcels) => {
  const d = order.delivery;
  return d?.status
    ? {
        status: d.status,
        address: d.address || null,
        canAddAddress: d.status === "awaiting_address",
        parcels,
        moreToCome: parcels.length > 0 && d.status !== "cancelled" && d.unassigned > 0,
        placedAt: d.placedAt || null,
        shippedAt: d.shippedAt || null,
        deliveredAt: d.deliveredAt || null,
        courier: parcels.length ? null : d.courier || null,
        trackingNumber: parcels.length ? null : d.trackingNumber || null,
        trackingUrl: parcels.length ? null : d.trackingUrl || null,
      }
    : null;
};

/* The buyer sees progress, not the gateway's problems. */
const refundView = (order) => {
  const r = order.refund;
  if (!r?.status) return null;
  const owed = owedPaise(order);
  const sent = refundedPaise(order);
  return {
    status: owed ? (r.status === "processing" ? "processing" : "pending") : sent ? "refunded" : "none",
    amountPaise: owed + sent, // everything this order pays back
    refundedPaise: sent,
    pendingPaise: owed,
    refundedAt: r.refundedAt || null,
    // Gateway references the buyer can quote to their bank, newest first.
    references: [r, ...[...(order.refundHistory || [])].reverse()].filter((x) => ["processing", "refunded"].includes(x.status) && x.gatewayRefundId).map((x) => x.gatewayRefundId),
    reference: ["processing", "refunded"].includes(r.status) ? r.gatewayRefundId || null : null,
  };
};

const cancellationView = (c) => (c?.at ? { at: c.at, by: c.by, paid: c.stage !== "unpaid", feePaise: c.feePaise, refundPaise: c.refundPaise } : null);

const accessState = (order) => {
  if (order.status !== "paid") return null;
  if (order.access.revokedAt) return "removed";
  return past(order.access.expiresAt) ? "expired" : "active";
};

export const orderTitle = itemsTitle;

/* Refunds and replacements: what can still be asked for, and every request so far. */
const returnViews = (order) => ({
  returns: (order.returns || []).map((r) => ({
    id: r.id, type: r.type, requestedType: r.requestedType || null, status: r.status, at: r.at, reason: r.reason, comment: r.comment || "",
    lines: r.lines.map((l) => ({ title: l.title, quantity: l.quantity })),
    message: r.messageToBuyer || "",
    shipment: r.shipment?.courier ? { courier: r.shipment.courier, trackingNumber: r.shipment.trackingNumber, trackingUrl: r.shipment.trackingUrl || "" } : null,
    result: r.result ? { refundPaise: r.result.refundPaise, feePaise: r.result.feePaise, itemsPaise: r.result.itemsPaise } : null,
    fee: r.fee?.amountPaise ? { amountPaise: r.fee.amountPaise, status: r.fee.status } : null,
    canPay: canPayFee(r),
    canWithdraw: ["requested", "approved"].includes(r.status) && r.fee?.status !== "paid",
  })),
  returnPolicyText: order.returnRules?.policyText || "",
});

/* Cart orders: what is kept, what can still be cancelled, and each cancellation so far. */
const cartView = (order, storeAllows) => {
  if (!order.cart) return {};
  const rules = order.cart.rules;
  // With cancelling off, now or when this was ordered, there is no button and nothing to explain.
  const offered = storeAllows && rules.buyerCanCancel;
  const blocked = offered && order.status === "paid" ? buyerBlock(order) : null;
  return {
    isCart: true,
    cart: { subtotalPaise: order.cart.subtotalPaise, discountPaise: order.cart.discountPaise, shippingPaise: order.cart.shippingPaise },
    cancelPolicy: {
      allowPartial: rules.allowPartial, allowAfterShipping: rules.allowAfterShipping, buyerCanCancel: storeAllows && rules.buyerCanCancel,
      shippedFeePaise: rules.shippedFeePaise, blocked,
      requireReason: Boolean(rules.requireReason),
      freeUntil: rules.freeCancelHours > 0 && order.payment.paidAt ? new Date(order.payment.paidAt.getTime() + rules.freeCancelHours * 3600_000) : null,
    },
    cancellations: (order.cancellations || []).map((c) => ({
      id: c.id, at: c.at, by: c.by, lines: c.lines.map((l) => ({ title: l.title, quantity: l.quantity })),
      feePaise: c.feePaise, refundPaise: c.refundPaise,
    })),
  };
};

/* account = the signed-in buyer; leave it out when the order was opened with its key. */
export const buyerView = async (order, { account } = {}) => {
  // Asked together: this is what a waiting "check payment" button waits for.
  const [reviewFor, byId, store] = await Promise.all([
    orderReviews(order, { account }),
    itemDocs(order.items, "media.cover slug status deletedAt"),
    // The two store switches as they are now: with one off, no order offers it, whatever it was placed under.
    getStoreSettings(),
  ]);
  const state = accessState(order);
  const storeAllows = store.cancellation.buyerCanCancel;
  const returnsOn = store.returns.enabled;
  // `id` stays on the server: buyers know parcels only by their number.
  const parcels = order.shipments?.length ? buyerParcels(order, store).map(({ id, ...parcel }) => parcel) : [];

  const names = saveNames(order);
  const items = await Promise.all(order.items.map(async (item) => {
    const doc = byId.get(String(itemId(item)));
    const open = state === "active" && !past(item.expiresAt) && stillBought(item);
    const quantity = item.quantity || 1;
    const left = activeQuantity(item);
    return {
      title: item.title,
      kind: kindOf(item),
      printable: isDownload(item),
      includes: item.bundle ? item.parts.map((x) => x.title) : null,
      slug: doc && doc.status === "published" && !doc.deletedAt ? doc.slug : null,
      bookSlug: item.slug, // names the item when reviewing it
      // A line that was fully cancelled can't be reviewed.
      // A set isn't rated as one thing: its books are rated from their own pages.
      ...(left && !item.bundle ? reviewFor(itemId(item)) : { review: null, canReview: false }),
      lineId: item.lineId || null,
      quantity,
      cancelledQuantity: item.cancelledQuantity || 0,
      activeQuantity: left,
      cancellableQuantity: order.cart && left ? buyerCancellable(order, item) : 0,
      canCancel: Boolean(storeAllows && order.cart?.rules.buyerCanCancel && left && buyerCancellable(order, item)),
      nonCancellable: item.cancellable === false,
      returnedQuantity: item.returnedQuantity || 0,
      returnPolicy: returnsOn && !isDownload(item) && (item.returnPolicy?.returnDays || item.returnPolicy?.replacementDays)
        ? { returnDays: item.returnPolicy.returnDays || 0, replacementDays: item.returnPolicy.replacementDays || 0, returnFeeType: item.returnPolicy.returnFeeType, returnFeeValue: item.returnPolicy.returnFeeValue || 0, replacementFeePaise: item.returnPolicy.replacementFeePaise || 0 }
        : null,
      returnOptions: returnsOn ? lineOptions(order, item) : null,
      returnLineId: lineIdOf(item),
      unitPricePaise: item.pricePaise,
      cover: doc ? await publicAsset(doc.media.cover) : null,
      access: state === "active" && !open ? "expired" : state,
      expiresAt: item.expiresAt || null,
      files: open
        ? item.files.map((f) => ({
            id: f.fileId, name: f.title || f.fileName, fileName: f.fileName, saveName: names.get(f.fileId), contentType: f.contentType, size: f.size,
            downloadsLeft: downloadsLeft(order, item, f.fileId), // null = unlimited
          }))
        : [],
    };
  }));

  return {
    kind: order.kind || "digital",
    // Printed orders: delivery progress, and the checkout contact to prefill the address form.
    ...(order.kind === "physical"
      ? {
          shippingPaise: order.shippingPaise,
          discountPaise: order.coupon?.discountPaise || 0,
          delivery: deliveryView(order, parcels),
          canCancel: isCancellable(order, { storeAllows }),
          cancellationFeePaise: order.cart ? 0 : order.status === "paid" ? feeFor(order) : order.items.reduce((t, i) => t + (i.cancellationFeePaise || 0) * (i.quantity || 1), 0),
          ...cartView(order, storeAllows),
          cancellation: cancellationView(order.cancellation),
          refund: refundView(order),
          customer: { name: order.customer.name, email: order.customer.email, countryCode: order.customer.countryCode, phone: order.customer.phone },
        }
      : {}),
    ...returnViews(order),
    // A printable book's refund is shown on download orders too.
    ...(order.kind !== "physical" ? { refund: refundView(order) } : {}),
    orderId: order.orderId,
    status: order.status,
    amountPaise: order.amountPaise,
    currency: order.currency || "INR",
    // lets the result page report the sale to the Meta pixel (same event id as the server's Conversions API send)
    track: order.status === "paid" && order.amountPaise > 0 && order.payment?.mode !== "test" ? { ...publicAttribution(order.attribution), consent: order.attribution?.adConsent !== false } : null,
    subtotalPaise: order.subtotalPaise ?? order.amountPaise,
    couponCode: order.coupon?.code || null,
    createdAt: order.createdAt,
    paidAt: order.payment.paidAt || null,
    title: orderTitle(order),
    isBundle: Boolean(order.bundle?.id),
    bundleSlug: order.bundle?.slug || null,
    slug: items[0].slug,
    cover: items[0].cover,
    access: state,
    expiresAt: order.access.expiresAt,
    emailStatus: order.email.status === "sent" ? "sent" : ["pending", "queued", "sending"].includes(order.email.status) ? "on_the_way" : null,
    items,
    files: items.flatMap((i) => i.files),
  };
};

/*
  How long a file link works. Long enough for "didn't start? tap here", and for a big file on a slow phone
  to carry on after a dropped connection.
*/
const FILE_LINK_SECONDS = 15 * 60;

/* A short-lived link to one bought file; counts one download. The caller has already proved the order is theirs. */
export const fileLink = async (order, fileId) => {
  const item = order.items.find((i) => i.files.some((f) => f.fileId === fileId));
  const file = item?.files.find((f) => f.fileId === fileId);
  if (order.status !== "paid" || !file) throw new KidsError(404, "NOT_FOUND", "File not found.");

  const state = accessState(order);
  if (!stillBought(item)) throw new KidsError(403, "ACCESS_REMOVED", "This book was cancelled or refunded, so it can't be downloaded.");
  if (state === "removed") throw new KidsError(403, "ACCESS_REMOVED", "Access to this purchase was removed. Please contact support.");
  if (state === "expired" || past(item.expiresAt)) throw new KidsError(403, "ACCESS_EXPIRED", "Your access to this book has ended.");

  // Sign first: if storage fails, no download is used up.
  const name = saveNames(order).get(fileId);
  const link = await createDownloadUrl(file.key, { filename: name, ttl: FILE_LINK_SECONDS, sensitive: true, unicode: true });

  if (!(await countDownload(order, item, fileId))) {
    throw new KidsError(403, "DOWNLOAD_LIMIT", "You've used all downloads for this file. Please contact support if you need more.");
  }

  return { url: link.url, expiresIn: link.expiresIn, fileName: name, downloadsLeft: downloadsLeft(order, item, fileId, 1) };
};
