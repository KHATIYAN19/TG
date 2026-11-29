/* Printed books, bundles and products leave stock when an order is paid, and come back if cancelled before sending. */
import KidsOrder from "../../../models/kids/KidsOrder.js";
import { activeQuantity, holdingsOf } from "./itemRef.js";

/* Moves units from one holding back to the shelf. The count on the order is claimed first, so it happens once. */
const giveBack = async (orderId, holding, keep) => {
  const claimed = await KidsOrder.updateOne({ _id: orderId, [holding.path]: holding.taken }, { $set: { [holding.path]: keep } });
  if (!claimed.modifiedCount) return;
  await holding.Model.updateOne({ _id: holding.id }, { $inc: { [`${holding.prefix}stock`]: holding.taken - keep } }, { timestamps: false });
};

const forEachHolding = async (orderId, work) => {
  const order = await KidsOrder.findById(orderId);
  for (const [index, item] of (order?.items || []).entries()) {
    for (const holding of holdingsOf(item, index)) await work(item, holding);
  }
};

/* Every unit that never left goes back. */
export const restock = (orderId) => forEachHolding(orderId, (item, h) => (h.taken > 0 ? giveBack(orderId, h, 0) : null));

/* After part of an order is cancelled: only the units no longer wanted go back. */
export const returnExcess = (orderId) =>
  forEachHolding(orderId, (item, h) => (h.taken > activeQuantity(item) ? giveBack(orderId, h, activeQuantity(item)) : null));

/*
  Takes the paid units out of stock, in one step per book or product, never below zero. If the last one went
  while the buyer was paying (and backorders are off), the line is flagged so an admin can restock or refund.
*/
export const takeStock = async (order) => {
  for (const [index, item] of order.items.entries()) {
    const quantity = activeQuantity(item);
    if (!quantity) continue;
    for (const holding of holdingsOf(item, index)) {
      try {
        const field = `${holding.prefix}stock`;
        const before = await holding.Model.findOneAndUpdate(
          { _id: holding.id, [`${holding.prefix}trackStock`]: { $ne: false } }, // not saved = the default, on
          [{ $set: { [field]: { $max: [0, { $subtract: [`$${field}`, quantity] }] } } }],
          { new: false, timestamps: false }
        );
        if (!before) continue; // stock is not counted for this one
        const figures = holding.prefix ? before.formats.physical : before;
        const stock = figures.stock || 0;
        const short = stock < quantity && !figures.allowBackorder;
        await KidsOrder.updateOne(
          { _id: order._id },
          { $set: { [holding.path]: Math.min(stock, quantity), ...(short ? { "delivery.stockShort": true, [`items.${index}.short`]: true } : {}) } }
        );
        if (short) console.warn(`[kids orders] ${order.orderId} paid but "${holding.title}" is out of stock: restock or refund.`);
      } catch (error) {
        console.error("[kids orders] could not update stock:", order.orderId, error.message);
      }
    }
  }
  // Cancelled (wholly or partly) while the stock was being taken: put it straight back.
  if (await KidsOrder.exists({ _id: order._id, "delivery.shippedAt": null, $or: [{ "delivery.status": "cancelled" }, { "cancellations.0": { $exists: true } }] })) {
    await returnExcess(order._id);
  }
};
