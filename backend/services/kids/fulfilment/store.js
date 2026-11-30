/*
  The one way parcels are saved. The change is worked out on a fresh copy and written only if no parcel,
  cancellation or delivery step moved in between; otherwise it is worked out again. So two staff clicks,
  a courier update and a buyer cancelling can never put the same unit in two parcels.
*/
import crypto from "node:crypto";

import { DEAD_STATUSES, LEFT_STATUSES, MAX_EVENTS } from "../../../config/kidsFulfilment.js";
import KidsOrder from "../../../models/kids/KidsOrder.js";
import { getStoreSettings } from "../../../models/kids/KidsSettings.js";
import { KidsError } from "../errors.js";
import { requestOrderEmail } from "../orders/orderMail.js";
import { hiddenWords } from "./privacy.js";
import { orderDelivery } from "./rules.js";

const TRIES = 6;
const HISTORY_KEPT = 200;

export const eventId = () => crypto.randomBytes(6).toString("hex");

export const addEvent = (parcel, event) => {
  parcel.events = [...(parcel.events || []), { id: eventId(), at: new Date(), visible: true, source: "admin", ...event }]
    .sort((a, b) => new Date(a.at) - new Date(b.at))
    .slice(-MAX_EVENTS);
};

/* Moves one parcel to a step, keeping its dates honest when staff go backwards. */
export const applyStatus = (parcel, status, at = new Date()) => {
  parcel.status = status;
  const left = LEFT_STATUSES.includes(status);
  if (left || status === "returned" || status === "lost") parcel.shippedAt ||= at;
  else if (status !== "cancelled") parcel.shippedAt = undefined;
  if (status === "delivered") parcel.deliveredAt ||= at;
  else parcel.deliveredAt = undefined;
  parcel.cancelledAt = status === "cancelled" ? parcel.cancelledAt || at : undefined;
  // A delivery code is worth nothing once the parcel is finished with.
  if (status === "delivered" || DEAD_STATUSES.includes(status)) parcel.otp = undefined;
};

export const findParcel = (parcels, parcelId) => {
  const parcel = parcels.find((p) => p.id === parcelId);
  if (!parcel) throw new KidsError(404, "NOT_FOUND", "Parcel not found.");
  return parcel;
};

/*
  change(parcels, order, settings) edits the plain list in place. It may return
    { history: "what happened" }  written on the order for staff
    { skip: true }                nothing to save
  staff = the admin doing it, if any. Returns { order, before, result }.
*/
export const saveParcels = async (orderRef, change, { staff } = {}) => {
  const settings = await getStoreSettings();
  for (let attempt = 0; attempt < TRIES; attempt += 1) {
    const order = await KidsOrder.findById(orderRef._id);
    if (!order) throw new KidsError(404, "NOT_FOUND", "Order not found.");
    const before = (order.shipments || []).map((p) => p.toObject());
    const parcels = (order.shipments || []).map((p) => p.toObject());
    const result = (await change(parcels, order, settings)) || {};
    if (result.skip) return { order, before, result };

    const now = new Date();
    for (const parcel of parcels) parcel.updatedAt ||= now;
    const { set, unset } = orderDelivery(order, parcels, (p) => hiddenWords(settings, p), now);
    const version = order.shipmentVersion || 0;
    const saved = await KidsOrder.findOneAndUpdate(
      {
        _id: order._id,
        shipmentVersion: version || { $in: [0, null] },
        "delivery.status": order.delivery?.status ?? null,
        "cart.version": order.cart?.version ?? null,
        returnVersion: order.returnVersion || { $in: [0, null] },
      },
      {
        $set: { ...set, shipments: parcels },
        ...(Object.keys(unset).length ? { $unset: unset } : {}),
        $inc: { shipmentVersion: 1 },
        ...(result.history && staff ? { $push: { history: { $each: [{ at: now, by: staff._id, byName: staff.name, changes: [result.history] }], $slice: -HISTORY_KEPT } } } : {}),
      },
      { new: true }
    );
    if (saved) return { order: saved, before, result };
  }
  throw new KidsError(409, "VERSION_CONFLICT", "This order is changing right now. Reload and try again.");
};

/* One email about one parcel (what it says follows the parcel when it is sent). */
export const mailParcel = async (order, parcelId) => {
  try {
    await requestOrderEmail(order, { attachFiles: false, about: `parcel:${parcelId}` });
  } catch (error) {
    console.error("[kids parcels] could not start the email:", order.orderId, error.message);
  }
};

/* After an automatic or staff update: did this parcel reach a step the buyer should hear about? */
export const worthAMail = (before, after) => {
  const was = before?.status;
  const is = after?.status;
  if (!after || after.void || was === is) return false;
  if (is === "delivered" || is === "out_for_delivery") return true;
  return LEFT_STATUSES.includes(is) && !LEFT_STATUSES.includes(was);
};
