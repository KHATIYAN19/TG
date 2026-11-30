/* Pure sums about parcels: what is in them, what is still to send, and what that means for the order. */
import { DEAD_STATUSES, LEFT_STATUSES, PARCEL_RANK } from "../../../config/kidsFulfilment.js";
import { activeQuantity, isDownload } from "../orders/itemRef.js";
import { leaks, safeOr } from "./privacy.js";

export const lineKey = (item) => item.lineId || "L1";

/* "void" = every item in it was cancelled from the order. Staff may still have to stop it. */
export const counts = (parcel) => !parcel.void && !DEAD_STATUSES.includes(parcel.status);
export const liveParcels = (order) => (order.shipments || []).filter(counts);
export const hasLiveParcels = (order) => liveParcels(order).length > 0;

/* Something outside this website knows about it (a supplier order or a courier booking). */
export const bookedOutside = (p) => Boolean(p.sr?.orderId || (p.source === "supplier" ? p.status !== "pending" : LEFT_STATUSES.includes(p.status)));
export const stillOutThere = (p) => !["cancelled", "delivered", "returned", "lost"].includes(p.status) && bookedOutside(p);

/* Units of each thing we post that the order still wants. */
export const wantedUnits = (order) => {
  const cancelled = order.delivery?.status === "cancelled";
  return new Map(order.items.filter((i) => !isDownload(i)).map((i) => [lineKey(i), cancelled ? 0 : activeQuantity(i)]));
};

export const unitsIn = (parcels, lineId) => parcels.reduce((t, p) => t + p.lines.filter((l) => l.lineId === lineId).reduce((n, l) => n + l.quantity, 0), 0);

/* Units not in any parcel yet. `except` = the parcel being edited. */
export const unassigned = (order, parcels = order.shipments || [], except) => {
  const live = parcels.filter((p) => counts(p) && p.id !== except);
  return new Map([...wantedUnits(order)].map(([lineId, wanted]) => [lineId, Math.max(0, wanted - unitsIn(live, lineId))]));
};

/* Units already in the buyer's hands, which the buyer therefore can't cancel. */
export const deliveredUnits = (order, lineId) => unitsIn(liveParcels(order).filter((p) => p.status === "delivered"), lineId);

const times = (list, field) => list.map((p) => p[field]).filter(Boolean).map((d) => new Date(d).getTime());

/*
  The order's own delivery step, from its parcels. Everything older (refunds, returns, reviews, emails)
  reads that step. Returns the changes to save with the parcels.
*/
export const orderDelivery = (order, parcels, words, now = new Date()) => {
  const d = order.delivery;
  const set = {};
  const unset = {};
  if (!d || ["awaiting_address", "cancelled"].includes(d.status)) return { set, unset };

  const live = parcels.filter(counts);
  const missing = unassigned(order, parcels);
  const left = [...missing.values()].reduce((t, n) => t + n, 0);
  // A lost or returned parcel whose items weren't sent again: those goods are not on our shelf.
  const goneAndUnsent = parcels.some((p) => !p.void && ["lost", "returned"].includes(p.status) && p.lines.some((l) => missing.get(l.lineId) > 0));

  let stage = "placed";
  if (live.length && !left && live.every((p) => p.status === "delivered")) stage = "delivered";
  else if (goneAndUnsent || live.some((p) => LEFT_STATUSES.includes(p.status))) stage = "shipped";
  else if (live.length && !left && live.every((p) => PARCEL_RANK[p.status] >= PARCEL_RANK.packed)) stage = "packed";
  // Refund and replacement requests rest on the delivery date.
  if (d.status === "delivered" && order.returns?.length) stage = "delivered";

  set["delivery.status"] = stage;
  set["delivery.unassigned"] = left;

  if (["shipped", "delivered"].includes(stage)) {
    const sent = times(parcels, "shippedAt");
    set["delivery.shippedAt"] = d.shippedAt || new Date(sent.length ? Math.min(...sent) : now);
  } else unset["delivery.shippedAt"] = 1;
  if (stage === "delivered") {
    const done = times(live, "deliveredAt");
    set["delivery.deliveredAt"] = d.deliveredAt || new Date(done.length ? Math.max(...done) : now);
  } else unset["delivery.deliveredAt"] = 1;

  // The single courier fields that emails and searches read, taken from the first parcel on its way.
  const first = live.find((p) => LEFT_STATUSES.includes(p.status));
  const shown = first && {
    courier: safeOr(first.partner, words(first), "Delivery partner"),
    trackingNumber: first.showTracking && !leaks(first.trackingNumber, words(first)) ? first.trackingNumber : "",
    trackingUrl: first.showTracking && !leaks(first.trackingUrl, words(first)) ? first.trackingUrl : "",
  };
  for (const field of ["courier", "trackingNumber", "trackingUrl"]) {
    if (shown?.[field]) set[`delivery.${field}`] = shown[field];
    else unset[`delivery.${field}`] = 1;
  }
  return { set, unset };
};
