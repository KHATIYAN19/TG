/*
  BACKGROUND WORK FOR HOME DELIVERY (every 10 minutes):
    - remind a buyer who paid but hasn't given an address (after the admin's "remind after" hours, then again, at most twice)
    - ask Shiprocket about parcels that are still travelling, in case a webhook never arrived
  Like the payment sweep, it only touches orders this server's own payment keys belong to, so a test machine never mails live buyers.
*/
import CaseOrder from "../../models/caseFiles/CaseOrder.js";
import { paymentStatus } from "../payments/index.js";
import { PRODUCT } from "./gateway.js";
import { deliverySettings } from "./settings.js";
import { notify } from "./delivery.js";
import { syncShipment, shiprocketReady } from "./shipping.js";
import { ACTIVE_SHIPMENT } from "../../config/caseShipping.js";
import { clog, errorFields } from "./logger.js";

const POLL_AFTER_MS = 30 * 60 * 1000;

export const sweepDelivery = async () => {
  const modes = paymentStatus(PRODUCT).gateways.filter((g) => g.configured);
  if (!modes.length) return;
  const mine = { $or: modes.map((g) => ({ gateway: g.id, mode: g.mode })) };
  const settings = await deliverySettings();

  if (settings.remindAfterHours > 0) {
    const gap = settings.remindAfterHours * 3600_000;
    const waiting = await CaseOrder.find({ ...mine, status: "PAID", blocked: false, "delivery.type": "physical", "delivery.stage": "awaiting_address", "delivery.reminders": { $lt: 2 }, paidAt: { $lt: new Date(Date.now() - gap) } })
      .select("orderId delivery.reminders delivery.remindedAt paidAt").limit(20).lean();
    for (const o of waiting) {
      const last = o.delivery.remindedAt || o.paidAt;
      if (Date.now() - new Date(last) < gap) continue;
      // claim it, so two servers don't both send the reminder
      const claimed = await CaseOrder.findOneAndUpdate({ _id: o._id, "delivery.reminders": o.delivery.reminders || 0 }, { $inc: { "delivery.reminders": 1 }, $set: { "delivery.remindedAt": new Date() } });
      if (claimed) await notify(o.orderId, "address_reminder", { force: true, by: "auto" });
    }
  }

  if (!shiprocketReady()) return;
  const travelling = await CaseOrder.find({
    ...mine, "delivery.type": "physical",
    "delivery.shipments": { $elemMatch: { source: "shiprocket", awb: { $ne: "" }, status: { $in: ACTIVE_SHIPMENT }, $or: [{ "sr.checkedAt": null }, { "sr.checkedAt": { $lt: new Date(Date.now() - POLL_AFTER_MS) } }] } },
  }).select("orderId delivery.shipments").sort({ updatedAt: 1 }).limit(15).lean();
  for (const o of travelling) {
    for (const s of o.delivery.shipments) {
      if (s.source !== "shiprocket" || !s.awb || !ACTIVE_SHIPMENT.includes(s.status)) continue;
      if (s.sr?.checkedAt && Date.now() - new Date(s.sr.checkedAt) < POLL_AFTER_MS) continue;
      await syncShipment(o.orderId, s.id).catch((e) => clog.warn("shipment_poll_failed", { orderId: o.orderId, shipmentId: s.id, ...errorFields(e) }));
    }
  }
};

export const startShippingJobs = () => {
  const run = () => sweepDelivery().catch((e) => console.error("[case-files] delivery sweep failed:", e.message));
  setTimeout(run, 2 * 60 * 1000).unref();
  setInterval(run, 10 * 60 * 1000).unref();
};
