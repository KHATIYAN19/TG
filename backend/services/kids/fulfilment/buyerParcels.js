/*
  What a buyer sees of their parcels. Fields are picked one by one, so nothing about the supplier,
  booking service, cost or staff notes can slip through when a field is added later.
*/
import { BUYER_STATUS, DEAD_STATUSES } from "../../../config/kidsFulfilment.js";
import { hiddenWords, leaks, safeOr } from "./privacy.js";

const link = (url, words) => (/^https:\/\//.test(url || "") && !leaks(url, words) ? url : null);

export const buyerParcel = (parcel, settings) => {
  const words = hiddenWords(settings, parcel);
  const [status, label] = BUYER_STATUS[parcel.status];
  const open = parcel.status !== "delivered" && !DEAD_STATUSES.includes(parcel.status);
  const tracking = parcel.showTracking && !leaks(parcel.trackingNumber, words);
  return {
    status,
    label,
    items: parcel.lines.map((l) => ({ title: l.title, quantity: l.quantity })),
    partner: safeOr(parcel.partner, words, "Delivery partner"),
    trackingNumber: tracking ? parcel.trackingNumber || null : null,
    trackingUrl: tracking ? link(parcel.trackingUrl, words) : null,
    expectedBy: open ? parcel.expectedBy || null : null,
    shippedAt: parcel.shippedAt || null,
    deliveredAt: parcel.deliveredAt || null,
    deliveryCode: open && parcel.otp?.visible ? parcel.otp.code : null,
    note: safeOr(parcel.buyerNote, words),
    updates: (parcel.events || [])
      .filter((e) => e.visible && e.status !== "cancelled")
      .map((e) => ({ at: e.at, text: safeOr(e.text, words, BUYER_STATUS[e.status]?.[1] || label), location: safeOr(e.location, words) }))
      .reverse(),
  };
};

export const buyerParcels = (order, settings) =>
  (order.shipments || [])
    .filter((p) => !p.void && p.status !== "cancelled")
    .map((p, i) => ({ number: i + 1, id: p.id, ...buyerParcel(p, settings) }));
