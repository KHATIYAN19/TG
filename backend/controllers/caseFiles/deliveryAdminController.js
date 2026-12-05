import { z } from "zod";
import CaseFileSettings from "../../models/caseFiles/CaseFileSettings.js";
import CaseOrder from "../../models/caseFiles/CaseOrder.js";
import { DELIVERY_MODES, STAGES } from "../../config/caseShipping.js";
import { BACKEND_URL } from "../../config/urls.js";
import { deliverySettings, forgetSettings } from "../../services/caseFiles/settings.js";
import { orderLink } from "../../services/caseFiles/orders.js";
import * as D from "../../services/caseFiles/delivery.js";
import * as ship from "../../services/caseFiles/shipping.js";
import * as sr from "../../services/kids/fulfilment/shiprocketClient.js";
import { wrap } from "./deliveryController.js";
import { clog } from "../../services/caseFiles/logger.js";

/* ADMIN SIDE OF HOME DELIVERY. Mounted at /api/admin/case-files/delivery (admin only). */
const fail = (res, status, message) => res.status(status).json({ success: false, message });
const adminName = (req) => String(req.user?.email || req.user?.name || req.user?._id || "admin").slice(0, 80);
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const ok = (res, data) => res.json({ success: true, data });
const paise = z.number().int().min(0).max(10_000_000);

/* ------------------------------------------------------------ settings */
const settingsInput = z.object({
  mode: z.enum(DELIVERY_MODES),
  shippingPaise: paise,
  freeAbovePaise: paise,
  includePdf: z.boolean(),
  autoBook: z.boolean(),
  pickupLocation: z.string().trim().max(80),
  pickupPincode: z.string().trim().regex(/^([1-9]\d{5})?$/, "The pickup pincode must be 6 digits").default(""),
  package: z.object({ weightKg: z.number().min(0.05).max(50), lengthCm: z.number().min(1).max(200), breadthCm: z.number().min(1).max(200), heightCm: z.number().min(0.5).max(200) }),
  emailBuyer: z.boolean(),
  remindAfterHours: z.number().int().min(0).max(720),
});

const settingsView = async (withPickups = false) => {
  const settings = await deliverySettings();
  let pickups = [];
  let pickupError = "";
  if (withPickups && sr.shiprocketConfigured()) {
    try { pickups = await sr.pickupLocations(); } catch (e) { pickupError = e.message; }
  }
  return {
    settings,
    shiprocket: {
      configured: sr.shiprocketConfigured(),
      webhook: Boolean(process.env.SHIPROCKET_WEBHOOK_TOKEN?.length >= 16),
      // one webhook address serves the whole Shiprocket account: the kids address also hands case parcels over
      webhookPaths: [`${BACKEND_URL}/api/case-files/delivery/updates`, `${BACKEND_URL}/api/kids/delivery/updates`],
      pickups, pickupError, envPickup: process.env.SHIPROCKET_PICKUP_LOCATION || "",
    },
  };
};

export const getSettings = wrap(async (req, res) => ok(res, await settingsView(true)));

/* "Test connection": logs in and reads the pickup places, and says exactly what failed. Changes nothing at Shiprocket. */
export const testShiprocket = wrap(async (req, res) => {
  const base = sr.apiBase();
  if (!sr.shiprocketConfigured()) return ok(res, { ok: false, base, message: "SHIPROCKET_EMAIL and SHIPROCKET_PASSWORD are not set on the server." });
  try {
    const pickups = await sr.pickupLocations();
    return ok(res, { ok: true, base, account: process.env.SHIPROCKET_EMAIL, pickups, message: pickups.length ? `Connected. ${pickups.length} pickup place${pickups.length === 1 ? "" : "s"} found.` : "Connected, but the account has no pickup place yet. Add one in Shiprocket > Settings > Pickup addresses." });
  } catch (error) {
    return ok(res, { ok: false, base, account: process.env.SHIPROCKET_EMAIL, message: error.message });
  }
});

export const saveSettings = wrap(async (req, res) => {
  const parsed = settingsInput.safeParse(req.body || {});
  if (!parsed.success) return fail(res, 400, `${parsed.error.issues[0].path.join(" › ")}: ${parsed.error.issues[0].message}`);
  await CaseFileSettings.updateOne({ key: "main" }, { $set: { delivery: parsed.data } }, { upsert: true });
  forgetSettings();
  clog.info("delivery_settings_saved", { by: adminName(req), mode: parsed.data.mode, shippingPaise: parsed.data.shippingPaise, autoBook: parsed.data.autoBook });
  return ok(res, await settingsView());
});

/* ------------------------------------------------------------ list */
const ATTENTION = (o) => {
  const d = o.delivery || {};
  const stage = d.stage;
  if (stage === "awaiting_address" && o.paidAt && Date.now() - new Date(o.paidAt) > 24 * 3600_000) return "No address after 24 hours";
  if (["delivery_failed", "returning", "returned", "lost"].includes(stage)) return { delivery_failed: "Delivery missed", returning: "Coming back", returned: "Came back", lost: "Lost or delayed" }[stage];
  const err = (d.shipments || []).find((s) => s.sr?.error && s.status !== "cancelled");
  if (err) return "Courier problem";
  if (stage === "confirmed" && d.confirmedAt && Date.now() - new Date(d.confirmedAt) > 48 * 3600_000) return "Waiting to be shipped 2+ days";
  return "";
};

const row = (o) => ({
  orderId: o.orderId, paidAt: o.paidAt, createdAt: o.createdAt, amountPaise: o.amountPaise, blocked: o.blocked,
  buyer: o.buyer, titles: (o.items || []).map((i) => i.title),
  stage: o.delivery?.stage || "awaiting_address", hold: Boolean(o.delivery?.hold),
  city: o.delivery?.address?.city || "", pincode: o.delivery?.address?.pincode || "",
  shipments: (o.delivery?.shipments || []).map((s) => ({ id: s.id, status: s.status, awb: s.awb, courierName: s.courierName, kind: s.kind })),
  attention: ATTENTION(o),
});

export const listOrders = wrap(async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = 25;
  const filter = { "delivery.type": "physical", status: "PAID" };
  const stage = String(req.query.stage || "");
  if (STAGES.includes(stage)) filter["delivery.stage"] = stage;
  if (req.query.attention === "1") filter["delivery.stage"] = { $in: ["awaiting_address", "delivery_failed", "returning", "returned", "lost"] };
  const q = String(req.query.q || "").trim().slice(0, 80);
  if (q) {
    const m = new RegExp(escapeRegex(q), "i");
    filter.$or = [{ orderId: m }, { "buyer.email": m }, { "buyer.phone": m }, { "buyer.name": m }, { "delivery.address.pincode": m }, { "delivery.address.city": m }, { "delivery.shipments.awb": m }];
  }
  const [rows, total, counts] = await Promise.all([
    CaseOrder.find(filter).sort({ paidAt: -1 }).skip((page - 1) * limit).limit(limit).select("orderId paidAt createdAt amountPaise blocked buyer items.title delivery.stage delivery.hold delivery.address.city delivery.address.pincode delivery.confirmedAt delivery.shipments.id delivery.shipments.status delivery.shipments.awb delivery.shipments.courierName delivery.shipments.kind delivery.shipments.sr.error").lean(),
    CaseOrder.countDocuments(filter),
    CaseOrder.aggregate([{ $match: { "delivery.type": "physical", status: "PAID" } }, { $group: { _id: "$delivery.stage", n: { $sum: 1 } } }]),
  ]);
  return ok(res, { orders: rows.map(row), total, page, pages: Math.max(1, Math.ceil(total / limit)), counts: Object.fromEntries(counts.map((c) => [c._id || "awaiting_address", c.n])) });
});

/* ------------------------------------------------------------ one order */
const detail = async (orderId) => {
  const order = await D.loadPhysical(orderId);
  return { ...D.adminDelivery(order), links: { order: orderLink(order), track: D.trackLink(order), address: D.addressLink(order) }, shiprocketReady: ship.shiprocketReady() };
};
const sendDetail = async (res, orderId, extra = {}) => ok(res, { ...(await detail(orderId)), ...extra });

export const getOrder = wrap(async (req, res) => ok(res, await detail(req.params.orderId)));

const addressBody = (req, res) => {
  const { data, error } = D.readAddress(req.body);
  if (error) { fail(res, 400, error); return null; }
  return data;
};

export const putAddress = wrap(async (req, res) => {
  const data = addressBody(req, res);
  if (!data) return;
  const order = await D.loadPhysical(req.params.orderId);
  const onCourier = order.delivery.shipments.some((s) => !["pending", "cancelled"].includes(s.status));
  const { out } = await D.saveAddress(order.orderId, data, { by: adminName(req), requireOpen: false });
  if (out.first && req.body?.sendMail !== false) void D.notify(order.orderId, "confirmed");
  return sendDetail(res, order.orderId, onCourier ? { warning: "This order is already with the courier. Change the address in Shiprocket too." } : {});
});

export const bookShipment = wrap(async (req, res) => {
  const box = req.body?.package;
  const parsed = box ? z.object({ weightKg: z.number().min(0.05).max(50), lengthCm: z.number().min(1).max(200), breadthCm: z.number().min(1).max(200), heightCm: z.number().min(0.5).max(200) }).safeParse(box) : { success: true, data: undefined };
  if (!parsed.success) return fail(res, 400, "Check the box size and weight.");
  const r = await ship.book(req.params.orderId, { shipmentId: req.body?.shipmentId, package: parsed.data, pickupLocation: req.body?.pickupLocation }, adminName(req));
  return sendDetail(res, req.params.orderId, { shipmentId: r.shipmentId });
});

export const shipmentRates = wrap(async (req, res) => ok(res, await ship.rates(req.params.orderId, req.params.sid)));

export const chooseCourier = wrap(async (req, res) => {
  const courierId = req.body?.courierId ? String(req.body.courierId).replace(/\D/g, "").slice(0, 10) : undefined;
  await ship.assignCourier(req.params.orderId, req.params.sid, { courierId }, adminName(req));
  return sendDetail(res, req.params.orderId);
});

export const pickup = wrap(async (req, res) => {
  await ship.requestPickup(req.params.orderId, req.params.sid, adminName(req));
  return sendDetail(res, req.params.orderId);
});

export const documentLink = wrap(async (req, res) => ok(res, { url: await ship.document(req.params.orderId, req.params.sid, String(req.params.type)) }));

export const sync = wrap(async (req, res) => {
  await ship.syncShipment(req.params.orderId, req.params.sid);
  return sendDetail(res, req.params.orderId);
});

export const cancel = wrap(async (req, res) => {
  const r = await ship.cancelShipment(req.params.orderId, req.params.sid, adminName(req));
  return sendDetail(res, req.params.orderId, r.warning ? { warning: r.warning } : {});
});

const manualInput = z.object({ courierName: z.string().trim().min(2, "Enter the courier's name").max(60), awb: z.string().trim().max(60).default(""), trackingUrl: z.string().trim().max(500).default(""), status: z.enum(["booked", "packed", "shipped", "in_transit"]).default("shipped") });
export const manualShipment = wrap(async (req, res) => {
  const p = manualInput.safeParse(req.body || {});
  if (!p.success) return fail(res, 400, p.error.issues[0].message);
  if (p.data.trackingUrl && !p.data.trackingUrl.startsWith("https://")) return fail(res, 400, "The tracking link must start with https://");
  const r = await D.addManualShipment(req.params.orderId, p.data, adminName(req));
  return sendDetail(res, req.params.orderId, { shipmentId: r.out.id });
});

const statusInput = z.object({ status: z.enum(["pending", "booked", "packed", "shipped", "in_transit", "out_for_delivery", "delivery_failed", "delivered", "returning", "returned", "lost"]), text: z.string().trim().max(200).default(""), location: z.string().trim().max(120).default(""), notify: z.boolean().default(true) });
export const setStatus = wrap(async (req, res) => {
  const p = statusInput.safeParse(req.body || {});
  if (!p.success) return fail(res, 400, "Choose a status.");
  await D.setStatusByHand(req.params.orderId, req.params.sid, p.data.status, p.data, adminName(req));
  return sendDetail(res, req.params.orderId);
});

export const replacement = wrap(async (req, res) => {
  const reason = String(req.body?.reason || "").trim().slice(0, 200);
  if (reason.length < 3) return fail(res, 400, "Write why a replacement is being sent (for example: wrong item received).");
  const r = await D.addReplacement(req.params.orderId, reason, adminName(req));
  return sendDetail(res, req.params.orderId, { shipmentId: r.out.id });
});

export const hold = wrap(async (req, res) => {
  await D.setHold(req.params.orderId, req.body?.hold === true, String(req.body?.reason || "").trim().slice(0, 200), adminName(req));
  return sendDetail(res, req.params.orderId);
});

export const note = wrap(async (req, res) => {
  const text = String(req.body?.text || "").trim();
  if (!text) return fail(res, 400, "Write a note first.");
  await D.addNote(req.params.orderId, text, adminName(req));
  return sendDetail(res, req.params.orderId);
});

const MAIL_KINDS = ["payment", "address_reminder", "confirmed", "shipped", "out_for_delivery", "delivered", "delivery_failed", "returning", "returned", "delayed", "replacement", "update"];
export const email = wrap(async (req, res) => {
  const kind = String(req.body?.kind || "");
  if (!MAIL_KINDS.includes(kind)) return fail(res, 400, "Choose which email to send.");
  const note = String(req.body?.note || "").trim().slice(0, 600);
  if (kind === "update" && !note) return fail(res, 400, "Write the message for the buyer.");
  const sent = await D.notify(req.params.orderId, kind, { force: true, note, shipmentId: req.body?.shipmentId ? String(req.body.shipmentId) : "", by: adminName(req) });
  if (!sent) return fail(res, 502, "The email didn't go out. See Mail > Log for the reason.");
  return sendDetail(res, req.params.orderId);
});

/* Turn an order into a home delivery one (or back to a PDF one while nothing has been booked). */
export const convert = wrap(async (req, res) => {
  const to = String(req.body?.to || "");
  if (!DELIVERY_MODES.includes(to)) return fail(res, 400, "Choose physical or digital.");
  const order = await CaseOrder.findOne({ orderId: String(req.params.orderId) });
  if (!order) return fail(res, 404, "Order not found.");
  if (order.status !== "PAID") return fail(res, 409, "Only a paid order can be changed.");
  if (to === "physical" && order.delivery?.type !== "physical") {
    order.set("delivery", { type: "physical", stage: "awaiting_address", shippingPaise: 0, includePdf: true, shipments: [], events: [], notes: [], mailedAt: {} });
    D.addEvent(order.delivery, { text: "Home delivery added to this order", source: "admin", by: adminName(req) });
    await order.save();
    D.announceOrder(order);
    void D.notify(order.orderId, "payment", { force: true });
  } else if (to === "digital" && order.delivery?.type === "physical") {
    if (order.delivery.shipments.some((s) => !["cancelled", "pending"].includes(s.status))) return fail(res, 409, "A parcel has already been booked. Cancel it first.");
    order.set("delivery.type", "digital");
    await order.save();
  }
  return sendDetail(res, order.orderId).catch(() => ok(res, { orderId: order.orderId, delivery: { type: "digital" } }));
});
