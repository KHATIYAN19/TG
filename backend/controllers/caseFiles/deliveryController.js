import crypto from "node:crypto";
import CaseOrder, { isPhysical, itemsOf } from "../../models/caseFiles/CaseOrder.js";
import { accessLevel, applyCourierUpdate, buyerDelivery, DeliveryError, readAddress, saveAddress, notify, viewToken } from "../../services/caseFiles/delivery.js";
import { autoBook } from "../../services/caseFiles/shipping.js";
import { deliverySettings } from "../../services/caseFiles/settings.js";
import { estimateFor } from "../../services/caseFiles/estimate.js";
import { clog, errorFields } from "../../services/caseFiles/logger.js";

/*
  PUBLIC SIDE OF HOME DELIVERY
    POST /api/case-files/orders/:id/address   {token, name, phone, line1, ...}   the buyer gives (or fixes) the address: confirms the order
    POST /api/case-files/track                {orderId, contact}                  look an order up by order id + email or mobile number
    POST /api/case-files/track/resend         {orderId, contact}                  email the address / order link again
    GET  /api/case-files/pincode/:pin                                             city and state for a pincode (a convenience: fails quietly)
    POST /api/case-files/delivery/updates     Shiprocket's tracking webhook (x-api-key = SHIPROCKET_WEBHOOK_TOKEN)
*/
const NOT_FOUND = { success: false, message: "We couldn't find that order. Check the order ID and your email or mobile number." };

export const wrap = (fn) => async (req, res) => {
  try {
    return await fn(req, res);
  } catch (error) {
    if (error instanceof DeliveryError) return res.status(error.status).json({ success: false, code: error.code, message: error.message });
    console.error("[case-files] delivery:", error?.message || error);
    clog.error("delivery_failed", { path: req.path, ...errorFields(error) });
    return res.status(500).json({ success: false, message: "Something went wrong. Please try again." });
  }
};

export const submitAddress = wrap(async (req, res) => {
  const order = await CaseOrder.findOne({ orderId: String(req.params.orderId || "") });
  if (!order || accessLevel(order, req.body?.token) !== "full") return res.status(404).json({ success: false, message: "We couldn't find that order. Check that you opened the full link." });
  if (!isPhysical(order)) return res.status(409).json({ success: false, message: "This order doesn't need an address: it is a PDF download." });
  const { data, error } = readAddress(req.body);
  if (error) return res.status(400).json({ success: false, message: error });
  const { order: saved, out } = await saveAddress(order.orderId, data);
  // the confirmation email, and (if the admin turned it on) booking the courier: neither holds the buyer up
  void notify(saved.orderId, "confirmed");
  void deliverySettings().then((s) => s.autoBook && out.first && autoBook(saved.orderId)).catch(() => {});
  res.set("Cache-Control", "no-store");
  return res.json({ success: true, data: buyerDelivery(saved, "full") });
});

const normalPhone = (v) => String(v || "").replace(/\D/g, "").slice(-10);
const contactMatches = (order, raw) => {
  const contact = String(raw || "").trim().toLowerCase();
  if (!contact) return false;
  if (contact.includes("@")) return contact === String(order.buyer?.email || "").toLowerCase();
  const phone = normalPhone(contact);
  return phone.length === 10 && (phone === normalPhone(order.buyer?.phone) || phone === normalPhone(order.delivery?.address?.phone));
};

const findByLookup = async (body) => {
  const orderId = String(body?.orderId || "").trim().slice(0, 60);
  if (!/^[A-Za-z0-9_-]{6,60}$/.test(orderId)) return null;
  const order = await CaseOrder.findOne({ orderId, status: "PAID" });
  return order && contactMatches(order, body?.contact) ? order : null;
};

export const lookup = wrap(async (req, res) => {
  const order = await findByLookup(req.body);
  res.set("Cache-Control", "no-store");
  if (!order) return res.status(404).json(NOT_FOUND);
  return res.json({
    success: true,
    data: {
      orderId: order.orderId,
      token: viewToken(order),
      paidAt: order.paidAt,
      amountPaise: order.amountPaise,
      blocked: order.blocked,
      cases: itemsOf(order).map((i) => ({ title: i.title })),
      email: String(order.buyer?.email || "").replace(/^(.{2})[^@]*(?=@)/, "$1•••"),
      delivery: buyerDelivery(order, "view"),
    },
  });
});

/* Sends the order link again to the email on the order (never to a new address), at most once every few minutes per order. */
const RESEND_GAP_MS = 5 * 60 * 1000;
export const resendLink = wrap(async (req, res) => {
  const order = await findByLookup(req.body);
  if (!order) return res.status(404).json(NOT_FOUND);
  if (!isPhysical(order)) return res.status(409).json({ success: false, message: "This order is a PDF download. Ask us to resend your files at the support address." });
  const claimed = await CaseOrder.findOneAndUpdate(
    { _id: order._id, $or: [{ "delivery.remindedAt": null }, { "delivery.remindedAt": { $lt: new Date(Date.now() - RESEND_GAP_MS) } }] },
    { $set: { "delivery.remindedAt": new Date() } }
  );
  if (!claimed) return res.status(429).json({ success: false, message: "We emailed you a moment ago. Please check your inbox and spam folder." });
  const ok = await notify(order.orderId, order.delivery.stage === "awaiting_address" ? "address_reminder" : "update", { force: true, note: order.delivery.stage === "awaiting_address" ? "" : "Here is your private order link again.", by: "buyer" });
  return ok ? res.json({ success: true }) : res.status(502).json({ success: false, message: "We couldn't send the email just now. Please try again in a few minutes." });
});

/* ---------- delivery time for a pincode ---------- */
export const estimate = async (req, res) => {
  const pin = String(req.params.pin || "");
  if (!/^[1-9]\d{5}$/.test(pin)) return res.status(400).json({ success: false, message: "Enter a valid 6-digit pincode." });
  const out = await estimateFor(pin);
  res.set("Cache-Control", out.ok ? "public, max-age=3600" : "no-store");
  return res.json({ success: out.ok, data: out, message: out.message });
};

/* ---------- pincode helper ---------- */
const pins = new Map(); // pin -> { at, value }
const PIN_TTL = 24 * 60 * 60 * 1000;
export const pincode = async (req, res) => {
  const pin = String(req.params.pin || "");
  res.set("Cache-Control", "public, max-age=86400");
  if (!/^[1-9]\d{5}$/.test(pin)) return res.status(400).json({ success: false });
  const hit = pins.get(pin);
  if (hit && Date.now() - hit.at < PIN_TTL) return res.json({ success: true, data: hit.value });
  try {
    const answer = await fetch(`https://api.postalpincode.in/pincode/${pin}`, { signal: AbortSignal.timeout(3500) });
    const body = await answer.json();
    const office = body?.[0]?.PostOffice?.[0];
    const value = office ? { city: String(office.District || office.Block || "").slice(0, 60), state: String(office.State || "").slice(0, 60) } : null;
    if (pins.size > 5000) pins.clear();
    pins.set(pin, { at: Date.now(), value });
    return res.json({ success: true, data: value });
  } catch {
    res.set("Cache-Control", "no-store");
    return res.json({ success: true, data: null }); // the buyer simply types them
  }
};

/* ---------- Shiprocket's tracking webhook ---------- */
const digest = (value) => crypto.createHash("sha256").update(String(value || "")).digest();
const text = (value, max = 200) => (["string", "number"].includes(typeof value) ? String(value).slice(0, max) : "");

/** Applies one Shiprocket message to a case order if it belongs to one. Returns true when it did. */
export const handleCourierUpdate = async (body = {}) => {
  const awb = text(body.awb, 60);
  const theirOrder = text(body.sr_order_id, 40);
  const reference = text(body.order_id, 80);
  const ors = [awb && { "delivery.shipments.awb": awb }, theirOrder && { "delivery.shipments.sr.orderId": theirOrder }, reference && { "delivery.shipments.sr.ref": reference }].filter(Boolean);
  if (!ors.length) return false;
  const order = await CaseOrder.findOne({ "delivery.type": "physical", $or: ors }).select("orderId delivery.shipments").lean();
  if (!order) return false;
  const s = order.delivery.shipments.find((x) => (awb && x.awb === awb) || (theirOrder && x.sr?.orderId === theirOrder) || (reference && x.sr?.ref === reference));
  if (!s) return false;
  await applyCourierUpdate(order.orderId, s.id, {
    awb, courierName: text(body.courier_name, 60), status: text(body.current_status, 80) || text(body.shipment_status, 80), statusAt: text(body.current_timestamp, 40), etd: text(body.etd, 40),
    scans: (Array.isArray(body.scans) ? body.scans.slice(-100) : []).map((x) => ({ at: text(x?.date, 40), status: text(x?.["sr-status-label"], 80) || text(x?.status, 80), text: text(x?.activity), location: text(x?.location, 120) })),
  });
  return true;
};

export const courierWebhook = async (req, res) => {
  const token = process.env.SHIPROCKET_WEBHOOK_TOKEN;
  if (!token || token.length < 16) return res.status(503).json({ success: false });
  if (!crypto.timingSafeEqual(digest(req.get("x-api-key")), digest(token))) return res.status(401).json({ success: false });
  try {
    await handleCourierUpdate(req.body || {});
    return res.status(200).json({ success: true }); // unknown parcels are accepted too, so Shiprocket doesn't keep retrying
  } catch (error) {
    console.error("[case-files courier webhook]", error.message);
    clog.error("courier_webhook_failed", errorFields(error));
    return res.status(500).json({ success: false });
  }
};
