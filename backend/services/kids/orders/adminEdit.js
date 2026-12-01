/*
  What an admin may change on an order, and removing one for good.
  Can be changed any number of times: the buyer's details, the delivery address, the delivery step and tracking,
  and a private note. Money and items can't be edited: they must keep matching what the gateway took.
  Every change is written into the order's history.
*/
import KidsDeletionLog from "../../../models/kids/KidsDeletionLog.js";
import KidsOrder from "../../../models/kids/KidsOrder.js";
import KidsUser from "../../../models/kids/KidsUser.js";
import { KidsError } from "../errors.js";
import { flagAddressChange } from "../fulfilment/parcels.js";
import { assertSafe, hiddenWords } from "../fulfilment/privacy.js";
import { afterUnitsCancelled } from "../fulfilment/reconcile.js";
import { hasLiveParcels, stillOutThere } from "../fulfilment/rules.js";
import { confirmOrder } from "./checkout.js";
import { forgetOrderEmails } from "../emails/log.js";
import { requestOrderEmail } from "./orderMail.js";
import { activeQuantity, holdingsOf, itemId, itemModel } from "./itemRef.js";
import { takeStock } from "./stock.js";

export const EDITABLE_STAGES = ["awaiting_address", "placed", "packed", "shipped", "delivered"];
const MONEY_MOVING = ["initiating", "unconfirmed", "processing"];
const HISTORY_KEPT = 200;

const label = (s) => String(s).replace(/_/g, " ");
const invalid = (path, message) => new KidsError(400, "VALIDATION_ERROR", message, { issues: [{ path, message }] });

/* A cancelled order can go back to work only while no money has been (or may have been) sent back. */
export const canReopen = (order) =>
  // A cart order's cancellations changed its figures line by line, so they are not undone: order again instead.
  order.status === "paid" && order.delivery?.status === "cancelled" && !order.cancellations?.length && (!order.refund || ["requested", "failed", "not_required"].includes(order.refund.status));

export const editOrder = async (given, edit, admin) => {
  const order = await KidsOrder.findById(given._id);
  const changes = [];
  const set = {};
  const unset = {};
  const physical = order.kind === "physical";
  const delivery = order.delivery?.toObject?.() || null;

  /* ---- buyer ---- */
  if (edit.customer) {
    for (const [field, name] of [["name", "Buyer name"], ["email", "Buyer email"], ["countryCode", "Country code"], ["phone", "Buyer mobile"]]) {
      const next = edit.customer[field];
      const now = order.customer[field] || "";
      if (next === undefined || next === now) continue;
      set[`customer.${field}`] = next;
      changes.push(`${name}: ${now || "(empty)"} → ${next || "(empty)"}`);
    }
    // A new email moves the order: to that account if it has proven the email, otherwise to nobody yet.
    if (set["customer.email"]) {
      const owner = await KidsUser.findOne({ email: set["customer.email"], emailVerifiedAt: { $ne: null } }).select("_id");
      set.user = owner?._id || null;
      set.guest = !owner;
    }
  }

  /* ---- delivery ---- */
  const wantsStage = edit.stage && edit.stage !== delivery?.status;
  if (wantsStage && order.returns?.length) throw new KidsError(409, "INVALID_STATE", "This order has refund or replacement requests, so its delivery step can't change.");
  const wantsDelivery = wantsStage || edit.address || edit.courier !== undefined || edit.trackingNumber !== undefined || edit.trackingUrl !== undefined;
  let reopened = false;
  if (hasLiveParcels(order) && (wantsStage || [edit.courier, edit.trackingNumber, edit.trackingUrl].some((v) => v !== undefined))) {
    throw new KidsError(409, "MANAGED_BY_PARCELS", "This order is sent in parcels. Change the delivery step and tracking on the parcels.");
  }
  assertSafe({ courier: edit.courier, trackingUrl: edit.trackingUrl }, hiddenWords());
  if (wantsDelivery) {
    if (!physical || order.status !== "paid" || !delivery) throw new KidsError(409, "INVALID_STATE", "Only a paid printed order has delivery details.");
    const cancelled = delivery.status === "cancelled";
    if (cancelled && wantsStage) {
      if (!canReopen(order)) throw new KidsError(409, "INVALID_STATE", "A refund has been sent or may be on its way, so this order can't be reopened.");
      reopened = true;
    }
    const stage = wantsStage ? edit.stage : delivery.status;
    const address = edit.address || delivery.address;
    const courier = edit.courier ?? delivery.courier ?? "";
    const tracking = edit.trackingNumber ?? delivery.trackingNumber ?? "";

    if (wantsStage) {
      if (["placed", "packed", "shipped", "delivered"].includes(stage) && !address?.pincode) throw invalid("address", "Add the delivery address first");
      if (stage === "shipped" && (courier.length < 2 || tracking.length < 3)) {
        throw invalid(courier.length < 2 ? "courier" : "trackingNumber", "Shipping needs a courier and a tracking number");
      }
      set["delivery.status"] = stage;
      changes.push(`Delivery step: ${label(delivery.status)} → ${label(stage)}${reopened ? " (cancellation undone)" : ""}`);

      const at = EDITABLE_STAGES.indexOf(stage);
      const now = new Date();
      if (at >= 1 && !delivery.placedAt) set["delivery.placedAt"] = now;
      if (at >= 3 && !delivery.shippedAt) set["delivery.shippedAt"] = now;
      if (at === 4 && !delivery.deliveredAt) set["delivery.deliveredAt"] = now;
      // Going back removes the dates of steps that, it turns out, never happened.
      if (at < 4) unset["delivery.deliveredAt"] = 1;
      if (at < 3) unset["delivery.shippedAt"] = 1;
      if (at < 1) unset["delivery.placedAt"] = 1;
      if (reopened) {
        unset["delivery.cancelledAt"] = 1;
        unset["delivery.note"] = 1;
        unset.cancellation = 1;
        unset.refund = 1;
      }
    }

    if (edit.address) {
      const before = delivery.address || {};
      const fields = Object.keys(edit.address).filter((k) => (before[k] || "") !== (edit.address[k] || ""));
      if (fields.length) {
        set["delivery.address"] = edit.address;
        set["delivery.addressUpdatedAt"] = new Date();
        changes.push(delivery.address ? `Delivery address changed (${fields.join(", ")})` : "Delivery address added");
        // An address without a stage change moves a waiting order on to "placed".
        if (stage === "awaiting_address" && !wantsStage) {
          set["delivery.status"] = "placed";
          set["delivery.placedAt"] = new Date();
          changes.push("Delivery step: awaiting address → placed");
        }
      }
    }
    for (const [field, value, name] of [["courier", edit.courier, "Courier"], ["trackingNumber", edit.trackingNumber, "Tracking number"], ["trackingUrl", edit.trackingUrl, "Tracking link"]]) {
      if (value === undefined || value === (delivery[field] || "")) continue;
      set[`delivery.${field}`] = value;
      changes.push(`${name}: ${delivery[field] || "(empty)"} → ${value || "(empty)"}`);
    }
  }

  if (edit.adminNote !== undefined && edit.adminNote !== (order.adminNote || "")) {
    set.adminNote = edit.adminNote;
    changes.push("Private note changed");
  }

  if (changes.length) {
    for (const key of Object.keys(unset)) if (key in set) delete unset[key];
    // Only if nobody (buyer, gateway, another admin) moved the order or its refund in between.
    const saved = await KidsOrder.findOneAndUpdate(
      { _id: order._id, status: order.status, "delivery.status": delivery?.status ?? null, "refund.status": order.refund?.status ?? null, shipmentVersion: order.shipmentVersion || { $in: [0, null] } },
      {
        $set: set,
        ...(Object.keys(unset).length ? { $unset: unset } : {}),
        $push: { history: { $each: [{ at: new Date(), by: admin._id, byName: admin.name, changes }], $slice: -HISTORY_KEPT } },
      },
      { new: true }
    );
    if (!saved) throw new KidsError(409, "VERSION_CONFLICT", "This order just changed. Reload it and make your change again.");
    // Reopened: take the copies out of stock again, unless they never came back.
    if (reopened && saved.items.every((i) => holdingsOf(i).every((h) => !h.taken))) await takeStock(saved);
    if (reopened && saved.shipments?.length) await afterUnitsCancelled(saved);
    if (set["delivery.address"] && saved.shipments?.length) await flagAddressChange(saved, admin);
  }

  const result = await KidsOrder.findById(order._id);
  if (edit.notifyBuyer) {
    if (result.status !== "paid") throw new KidsError(409, "INVALID_STATE", "Saved. No email: the order is not paid.");
    await requestOrderEmail(result, { attachFiles: false });
  }
  return { order: await KidsOrder.findById(order._id), changes };
};

/* ---------------- delete for good ---------------- */

/*
  Removes the order together with its payment record. It does NOT refund anything.
  Refused while a refund may be moving, or when an "unpaid" order turns out to be paid.
*/
export const deleteOrder = async (given, { admin, acknowledgeRefundOwed }) => {
  let order = given;
  if (order.status !== "paid" && order.payment.gatewayOrderId && Date.now() - order.createdAt.getTime() < 24 * 3600_000) {
    const checked = await confirmOrder(order, { confirmedBy: "admin" }).catch(() => null);
    if (checked?.state === "paid") {
      throw new KidsError(409, "INVALID_STATE", "The gateway says this order has just been paid. Open it and check before deleting.");
    }
    order = await KidsOrder.findById(order._id);
  }
  if (MONEY_MOVING.includes(order.refund?.status)) {
    throw new KidsError(409, "REFUND_IN_PROGRESS", "A refund is in progress. Wait until it finishes (use Check refund status), then delete.");
  }
  const feeOwed = (order.returns || []).some((r) => r.fee?.status === "refund_due");
  if ((["requested", "failed"].includes(order.refund?.status) || order.refundQueuedPaise > 0 || feeOwed) && !acknowledgeRefundOwed) {
    throw new KidsError(409, "REFUND_OWED", "This buyer is still owed a refund. Confirm that you want to delete it anyway.");
  }

  if ((order.shipments || []).some(stillOutThere)) {
    throw new KidsError(409, "PARCEL_OPEN", "A parcel of this order is still ordered or on its way. Cancel the parcel first, so nothing is sent for a deleted order.");
  }

  // The delete itself checks again that no refund started meanwhile.
  const removed = await KidsOrder.findOneAndDelete({ _id: order._id, "refund.status": order.refund?.status ?? null, status: order.status });
  if (!removed) throw new KidsError(409, "VERSION_CONFLICT", "This order just changed. Reload and try again.");

  await forgetOrderEmails(removed.orderId); // they hold the buyer's details too
  await KidsDeletionLog.create({
    orderId: removed.orderId, kind: removed.kind || "digital", status: removed.status, amountPaise: removed.amountPaise,
    gateway: removed.payment.gateway, mode: removed.payment.mode, gatewayOrderId: removed.payment.gatewayOrderId, paymentId: removed.payment.paymentId,
    refundStatus: removed.refund?.status, refundPaise: removed.refund?.amountPaise, orderCreatedAt: removed.createdAt,
    deletedBy: admin._id, deletedByName: admin.name,
  });

  // Copies still in the building go back on the shelf, and an uncancelled sale stops counting.
  if (["awaiting_address", "placed", "packed"].includes(removed.delivery?.status)) {
    for (const item of removed.items) {
      for (const h of holdingsOf(item)) {
        if (h.taken) await h.Model.updateOne({ _id: h.id }, { $inc: { [`${h.prefix}stock`]: h.taken } }, { timestamps: false });
      }
    }
  }
  if (removed.status === "paid" && removed.delivery?.status !== "cancelled") {
    for (const item of removed.items) {
      const count = activeQuantity(item);
      if (count) await itemModel(item).updateOne({ _id: itemId(item), "stats.unitsSold": { $gte: count } }, { $inc: { "stats.unitsSold": -count } }, { timestamps: false });
    }
  }
  console.warn(`[kids orders] ${removed.orderId} deleted for good by admin ${admin._id}.`);
  return removed;
};
