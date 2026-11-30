/*
  Where a paid printed order goes, and how it gets there.
  awaiting_address ─▶ placed (buyer gave the address) ─▶ packed ─▶ shipped ─▶ delivered
  Every change is one conditional update, so two requests at once can't both move the order.
*/
import KidsOrder from "../../../models/kids/KidsOrder.js";
import { LIVE_STATUSES } from "../../../config/kidsFulfilment.js";
import { KidsError } from "../errors.js";
import { assertSafe, hiddenWords } from "../fulfilment/privacy.js";
import { hasLiveParcels } from "../fulfilment/rules.js";
import { cancelPaid, feeFor } from "./cancellation.js";
import { cancelCartItems } from "./cartCancel.js";
import { requestOrderEmail } from "./orderMail.js";

const mail = async (order) => {
  try {
    await requestOrderEmail(order, { attachFiles: false });
  } catch (error) {
    console.error("[kids delivery] could not start the email:", order.orderId, error.message);
  }
};

const move = (order, from, set, filter = {}) =>
  KidsOrder.findOneAndUpdate({ _id: order._id, status: "paid", "delivery.status": { $in: from }, ...filter }, { $set: set }, { new: true });

/* Once a parcel exists, someone else already has this address, so the buyer must ask support. */
const NO_PARCEL = { shipments: { $not: { $elemMatch: { status: { $in: LIVE_STATUSES }, void: { $ne: true } } } } };

/* The buyer's address. The first time places the order; it can be changed until the parcel is sent. */
export const saveAddress = async (order, address) => {
  if (order.kind !== "physical") throw new KidsError(409, "INVALID_STATE", "This order has nothing to deliver.");
  if (order.status !== "paid") throw new KidsError(409, "PAYMENT_REQUIRED", "Complete the payment first, then add your address.");
  if (order.access.revokedAt) throw new KidsError(403, "ACCESS_REMOVED", "This order was closed. Please contact support.");

  const now = new Date();
  const placed = await move(order, ["awaiting_address"], { "delivery.status": "placed", "delivery.address": address, "delivery.placedAt": now });
  if (placed) {
    await mail(placed);
    return KidsOrder.findById(order._id);
  }
  const changed = await move(order, ["placed"], { "delivery.address": address, "delivery.addressUpdatedAt": now }, NO_PARCEL);
  if (changed) return changed;
  const relabel = await move(order, ["packed"], { "delivery.address": address, "delivery.addressUpdatedAt": now, "delivery.addressChangedAfterPacking": true }, NO_PARCEL);
  if (relabel) return relabel;
  throw new KidsError(409, "ADDRESS_LOCKED", "The address can't be changed once the parcel has been sent or the order is closed. Please contact support.");
};

/* What an admin may do next from each step. "shipped" again = correcting the tracking details. */
export const NEXT_STEPS = Object.freeze({
  awaiting_address: ["cancelled"],
  placed: ["packed", "shipped", "cancelled"],
  packed: ["shipped", "cancelled"],
  shipped: ["shipped", "delivered", "cancelled"],
  delivered: [],
  cancelled: [],
});

/* A cancellation by the store keeps no fee unless the admin says the buyer asked for it. Money moves only on "Initiate refund". */
export const updateDelivery = async (order, { status, courier, trackingNumber, trackingUrl, note, chargeFee }) => {
  const current = order.delivery?.status;
  if (order.status !== "paid" || !current) throw new KidsError(409, "INVALID_STATE", "Only a paid printed order can be updated.");
  if (!NEXT_STEPS[current].includes(status)) throw new KidsError(409, "INVALID_STATE", `An order that is "${current.replace("_", " ")}" can't be marked "${status}".`);

  if (status !== "cancelled" && hasLiveParcels(order)) throw new KidsError(409, "MANAGED_BY_PARCELS", "This order is sent in parcels. Update the parcels instead.");
  assertSafe({ courier, trackingUrl }, hiddenWords());

  if (status === "cancelled" && order.cart) return cancelCartItems(order, { by: "store", reason: note, chargeFee });
  if (status === "cancelled") return cancelPaid(order, { by: "store", reason: note, feePaise: chargeFee ? feeFor(order) : 0 });

  const now = new Date();
  const set = { "delivery.status": status };
  if (status === "shipped") {
    Object.assign(set, { "delivery.courier": courier, "delivery.trackingNumber": trackingNumber, "delivery.trackingUrl": trackingUrl || "" });
    if (current !== "shipped") set["delivery.shippedAt"] = now;
    set["delivery.addressChangedAfterPacking"] = false;
  }
  if (status === "delivered") set["delivery.deliveredAt"] = now;

  const updated = await move(order, [current], set, { shipmentVersion: order.shipmentVersion || { $in: [0, null] } });
  if (!updated) throw new KidsError(409, "VERSION_CONFLICT", "This order just changed. Reload and try again.");

  if (status === "shipped" || status === "delivered") await mail(updated);
  return KidsOrder.findById(order._id);
};
