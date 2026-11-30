/* What staff see of an order's parcels. Never use this for buyers: see buyerParcels.js. */
import { STATUS_LABEL } from "../../../config/kidsFulfilment.js";
import { isDownload } from "../orders/itemRef.js";
import { bookedOutside, lineKey, unassigned, wantedUnits } from "./rules.js";

const view = (doc) => {
  const { address, events = [], sr, todo, otp, ...p } = doc.toObject?.() || doc;
  return {
    ...p,
    statusLabel: STATUS_LABEL[p.status],
    booked: bookedOutside(doc),
    sr: sr ? { ...sr, lockedUntil: undefined } : null,
    todo: todo?.type ? { type: todo.type, message: todo.message, at: todo.at } : null,
    otp: otp?.code ? { code: otp.code, visible: otp.visible, updatedAt: otp.updatedAt } : null,
    events: events.map(({ key, ...e }) => e).reverse(),
  };
};

export const adminParcels = (order) => {
  const sendable = order.kind === "physical" && order.status === "paid" && order.delivery && !["awaiting_address", "cancelled"].includes(order.delivery.status) && !order.access?.revokedAt;
  const free = sendable ? unassigned(order) : new Map();
  const wanted = order.delivery ? wantedUnits(order) : new Map();
  const parcels = (order.shipments || []).map(view);
  return {
    parcels,
    canAdd: [...free.values()].some((n) => n > 0),
    lines: order.items.filter((i) => !isDownload(i)).map((i) => ({
      lineId: lineKey(i), title: i.title, wanted: wanted.get(lineKey(i)) || 0, free: free.get(lineKey(i)) || 0, unitPricePaise: i.pricePaise,
    })),
    // What staff paid suppliers, for parcels still counting. Courier charges are not included.
    supplierCostPaise: parcels.filter((p) => !p.void && !["cancelled"].includes(p.status)).reduce((t, p) => t + (p.supplier?.costPaise || 0), 0),
  };
};
