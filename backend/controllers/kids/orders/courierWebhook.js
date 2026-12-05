/*
  Shiprocket's tracking webhook:  POST /api/kids/delivery/updates
  (Their rule: the address must not contain "shiprocket", "kartrocket", "sr" or "kr".)
  The token set in their dashboard arrives in the x-api-key header and must equal SHIPROCKET_WEBHOOK_TOKEN.
*/
import crypto from "node:crypto";

import KidsOrder from "../../../models/kids/KidsOrder.js";
import { applyTracking } from "../../../services/kids/fulfilment/tracking.js";
import { handleCourierUpdate as caseCourierUpdate } from "../../caseFiles/deliveryController.js";

const digest = (value) => crypto.createHash("sha256").update(String(value || "")).digest();
const text = (value, max = 200) => (["string", "number"].includes(typeof value) ? String(value).slice(0, max) : "");

export const courierWebhook = async (req, res) => {
  const token = process.env.SHIPROCKET_WEBHOOK_TOKEN;
  if (!token || token.length < 16) return res.status(503).json({ success: false });
  if (!crypto.timingSafeEqual(digest(req.get("x-api-key")), digest(token))) return res.status(401).json({ success: false });

  try {
    const body = req.body || {};
    const awb = text(body.awb, 60);
    const theirOrder = text(body.sr_order_id, 40);
    const reference = text(body.order_id, 80);
    const ways = [awb && ["sr.awb", awb], theirOrder && ["sr.orderId", theirOrder], reference && ["sr.ref", reference]].filter(Boolean);
    let handled = false;
    for (const [field, value] of ways) {
      const order = await KidsOrder.findOne({ [`shipments.${field}`]: value });
      if (!order) continue;
      const parcel = order.shipments.find((p) => field.split(".").reduce((o, k) => o?.[k], p) === value);
      await applyTracking(order, parcel.id, {
        awb,
        courierName: text(body.courier_name, 60),
        status: text(body.current_status, 80) || text(body.shipment_status, 80),
        statusAt: text(body.current_timestamp, 40),
        etd: text(body.etd, 40),
        scans: (Array.isArray(body.scans) ? body.scans.slice(-100) : []).map((s) => ({
          at: text(s?.date, 40), status: text(s?.["sr-status-label"], 80) || text(s?.status, 80), text: text(s?.activity), location: text(s?.location, 120),
        })),
      });
      handled = true;
      break;
    }
    // Shiprocket has one webhook address per account: a parcel that isn't a kids one may be a Case Files one.
    if (!handled) await caseCourierUpdate(body).catch((e) => console.error("[kids courier webhook -> cases]", e.message));
    // Unknown parcels are accepted too, so Shiprocket doesn't keep retrying them.
    return res.status(200).json({ success: true });
  } catch (error) {
    console.error("[kids courier webhook]", error.message);
    return res.status(500).json({ success: false });
  }
};
