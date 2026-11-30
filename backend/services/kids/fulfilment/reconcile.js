/*
  Keeps parcels in step after units are cancelled from an order (by the buyer or the store).
  The most advanced parcels keep the units still wanted. A parcel left with nothing is "void":
    nothing booked yet        closed at once
    booked through Shiprocket cancelled there automatically (retried if it fails)
    ordered from a supplier   staff are told to cancel it there, then mark it done
    already on its way        staff are told to get it back
*/
import { LEFT_STATUSES, PARCEL_RANK } from "../../../config/kidsFulfilment.js";
import KidsOrder from "../../../models/kids/KidsOrder.js";
import { cancelAtCourier } from "./booking.js";
import { bookedOutside, counts, stillOutThere, wantedUnits } from "./rules.js";
import { addEvent, applyStatus, saveParcels } from "./store.js";

const todoFor = (parcel) => {
  if (LEFT_STATUSES.includes(parcel.status)) return { type: "recall", message: "These items were cancelled but the parcel is already on its way. Ask the supplier or courier to bring it back." };
  if (parcel.source === "shiprocket") return { type: "cancel_courier", message: "Cancelling at Shiprocket." };
  return { type: "cancel_supplier", message: "These items were cancelled. Cancel the order with the supplier, then mark this done." };
};

export const reconcileParcels = async (order) => {
  if (!order.shipments?.length) return order;
  const { order: saved } = await saveParcels(order, (parcels, fresh) => {
    const remaining = wantedUnits(fresh);
    const ordered = parcels.filter(counts).sort((a, b) => PARCEL_RANK[b.status] - PARCEL_RANK[a.status]);
    for (const parcel of ordered) {
      let keeps = 0;
      const extra = [];
      for (const line of parcel.lines) {
        const take = Math.min(line.quantity, remaining.get(line.lineId) || 0);
        remaining.set(line.lineId, (remaining.get(line.lineId) || 0) - take);
        keeps += take;
        if (take < line.quantity) extra.push({ line, take });
      }
      if (!extra.length || parcel.status === "delivered") continue;
      parcel.updatedAt = new Date();
      if (!keeps) {
        parcel.void = true;
        parcel.otp = undefined;
        if (stillOutThere(parcel) || (bookedOutside(parcel) && LEFT_STATUSES.includes(parcel.status))) parcel.todo = { ...todoFor(parcel), at: new Date() };
        else {
          applyStatus(parcel, "cancelled");
          parcel.todo = undefined;
          parcel.cancelReason = "Items cancelled from the order";
        }
        addEvent(parcel, { status: "cancelled", text: "", visible: false, source: "system" });
        continue;
      }
      const what = extra.map(({ line, take }) => `${line.title} × ${line.quantity - take}`).join(", ");
      const shrink = !bookedOutside(parcel);
      // Nothing ordered yet: simply take the units out. Otherwise staff must change the real order.
      for (const { line, take } of extra) line.quantity = take;
      parcel.lines = parcel.lines.filter((l) => l.quantity > 0);
      if (!shrink) parcel.todo = { type: "change_quantity", at: new Date(), message: `Cancelled from the order: ${what}. Change the supplier or courier booking so these aren't sent.` };
    }
    // Always saved: even if no parcel changed, what is left to send (and so the order's step) may have.
    return {};
  });

  let latest = saved;
  for (const parcel of saved.shipments.filter((p) => p.todo?.type === "cancel_courier")) latest = await cancelAtCourier(latest, parcel.id);
  return latest;
};

/* Called by the cancellation code. A problem here never undoes the buyer's cancellation. */
export const afterUnitsCancelled = async (order) => {
  try {
    await reconcileParcels(await KidsOrder.findById(order._id));
  } catch (error) {
    console.error("[kids parcels] after cancel:", order.orderId, error.message);
  }
};
