/*
  HOME DELIVERY: the order's address, shipments, timeline and what the buyer and the admin are shown.
  Every change goes through mutate(): it loads the order fresh, changes it, works out the new stage, saves (retrying if another
  request saved first), then tells the live WebSocket watchers (socket.js) and returns.
*/
import crypto from "node:crypto";
import { z } from "zod";
import CaseOrder, { isPhysical, itemsOf } from "../../models/caseFiles/CaseOrder.js";
import { publicUrl, BUYER_LABEL, HIDDEN_WORDS, MAX_EVENTS, MAX_NOTES, MAX_SHIPMENTS, RANK, STATES } from "../../config/caseShipping.js";
import { mapStatus, courierTime } from "../kids/fulfilment/tracking.js";
import { accessToken, orderEmailLink, addressLink, trackLink } from "./orders.js";
import { deliverySettings } from "./settings.js";
import { sendShippingMail, MAIL_FOR_STATUS } from "./shippingMail.js";
import { clog, errorFields } from "./logger.js";

export class DeliveryError extends Error {
  constructor(status, message, code = "DELIVERY_ERROR") {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/* ------------------------------------------------------------ tokens and links */
/* A lookup (order id + email or mobile) may SEE the order, but only the private link may change the address or download files. */
export const viewToken = (order) => crypto.createHmac("sha256", process.env.JWT_SECRET).update(`case-view:${order.orderId}:${order.accessNonce}`).digest("hex");

const same = (a, b) => {
  const x = Buffer.from(String(a || ""));
  const y = Buffer.from(String(b || ""));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};
export const viewTokenMatches = (order, token) => same(token, viewToken(order));
/** "full": the private link. "view": a lookup. null: neither. */
export const accessLevel = (order, token) => (same(token, accessToken(order)) ? "full" : same(token, viewToken(order)) ? "view" : null);

export { addressLink, trackLink };

/* ------------------------------------------------------------ change listeners (the WebSocket hub) */
const listeners = new Set();
export const onDeliveryChange = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
const announce = (order) => { for (const fn of listeners) { try { fn(order); } catch (e) { console.error("[case-files] delivery listener:", e.message); } } };
export const announceOrder = announce;

/* ------------------------------------------------------------ stage */
const STAGE_OF_SHIPMENT = { pending: "processing", booked: "processing", packed: "packed", shipped: "shipped", in_transit: "in_transit", out_for_delivery: "out_for_delivery", delivery_failed: "delivery_failed", delivered: "delivered", returning: "returning", returned: "returned", lost: "lost" };

/** The order's stage, from its address and its latest shipment that is still alive (or the last one, if all are over). */
export const stageOf = (d) => {
  const list = d.shipments || [];
  const alive = list.filter((s) => s.status !== "cancelled");
  // A delivered parcel closes the order even if a replacement is also on its way: the replacement is shown on its own.
  const last = alive[alive.length - 1];
  if (last) {
    const s = STAGE_OF_SHIPMENT[last.status] || "processing";
    if (d.hold && ["processing"].includes(s)) return "on_hold";
    return s;
  }
  if (d.hold) return "on_hold";
  if (list.length && !alive.length) return d.address?.pincode ? "cancelled" : "awaiting_address";
  return d.address?.pincode ? "confirmed" : "awaiting_address";
};

const recompute = (order) => {
  if (!isPhysical(order)) return;
  order.delivery.stage = stageOf(order.delivery);
};

/* ------------------------------------------------------------ mutate */
export const mutate = async (orderId, fn) => {
  for (let attempt = 0; ; attempt++) {
    const order = await CaseOrder.findOne({ orderId: String(orderId) });
    if (!order) throw new DeliveryError(404, "Order not found.", "NOT_FOUND");
    if (!isPhysical(order)) throw new DeliveryError(409, "This order is a PDF-only order: nothing is shipped.", "NOT_PHYSICAL");
    const before = order.delivery.stage;
    const out = await fn(order, order.delivery);
    recompute(order);
    order.markModified("delivery.mailedAt");
    try {
      await order.save();
    } catch (error) {
      if (error?.name === "VersionError" && attempt < 3) continue;
      throw error;
    }
    announce(order);
    return { order, out, before };
  }
};

/** Reads a physical order without changing it. */
export const loadPhysical = async (orderId) => {
  const order = await CaseOrder.findOne({ orderId: String(orderId) });
  if (!order) throw new DeliveryError(404, "Order not found.", "NOT_FOUND");
  if (!isPhysical(order)) throw new DeliveryError(409, "This order is a PDF-only order: nothing is shipped.", "NOT_PHYSICAL");
  return order;
};

/* ------------------------------------------------------------ timeline */
export const addEvent = (d, { at = new Date(), shipmentId = "", status = "", text = "", location = "", source = "system", key = "", by = "" }) => {
  if (key && d.events.some((e) => e.key === key)) return false;
  d.events.push({ at, shipmentId, status, text: String(text).slice(0, 240), location: String(location).slice(0, 120), source, key, by: String(by).slice(0, 80) });
  if (d.events.length > MAX_EVENTS) d.events.splice(0, d.events.length - MAX_EVENTS);
  return true;
};

export const nextShipmentId = (d) => `S${(d.shipments || []).reduce((n, s) => Math.max(n, Number(String(s.id).slice(1)) || 0), 0) + 1}`;
export const findShipment = (d, id) => {
  const s = (d.shipments || []).find((x) => x.id === id);
  if (!s) throw new DeliveryError(404, "That shipment doesn't exist.", "NO_SHIPMENT");
  return s;
};
export const latestLive = (d) => [...(d.shipments || [])].reverse().find((s) => s.status !== "cancelled") || null;

/**
 * Moves one shipment to a new status. A courier's message (force: false) can never pull a parcel back or reopen a closed one;
 * an admin (force: true) can set anything. Returns true when something changed.
 */
export const setShipmentStatus = (d, s, next, { force = false, at = new Date(), text = "", location = "", source = "system", by = "", key = "" } = {}) => {
  if (!next || s.status === next) return false;
  if (!force) {
    if (["delivered", "cancelled", "lost"].includes(s.status)) return false;
    if (s.status === "returned") return false;
    if (RANK[next] < RANK[s.status] && !(next === "returning" || next === "returned")) return false;
  }
  s.status = next;
  s.updatedAt = new Date();
  if (next === "shipped" && !s.shippedAt) s.shippedAt = at;
  if (next === "delivered") { s.deliveredAt = at; if (!s.shippedAt) s.shippedAt = at; }
  addEvent(d, { at, shipmentId: s.id, status: next, text: text || BUYER_LABEL[next === "booked" ? "processing" : next] || next, location, source, by, key });
  return true;
};

/* ------------------------------------------------------------ address */
export const addressInput = z.object({
  name: z.string().trim().min(2, "Enter the name of the person who will receive it").max(80),
  phone: z.string().trim().transform((v) => v.replace(/\D/g, "").replace(/^(91|0)(?=\d{10}$)/, "")).refine((v) => /^[6-9]\d{9}$/.test(v), "Enter a valid 10-digit mobile number"),
  line1: z.string().trim().min(5, "Enter your house / flat number and street").max(150),
  line2: z.string().trim().max(100).default(""),
  landmark: z.string().trim().max(80).default(""),
  city: z.string().trim().min(2, "Enter your city").max(60),
  state: z.string().trim().refine((v) => STATES.some((s) => s.toLowerCase() === v.toLowerCase()), "Choose your state"),
  pincode: z.string().trim().regex(/^[1-9]\d{5}$/, "Enter a valid 6-digit pincode"),
});

export const readAddress = (body) => {
  const parsed = addressInput.safeParse(body || {});
  if (!parsed.success) return { error: parsed.error.issues[0]?.message || "Check the address." };
  const data = parsed.data;
  data.state = STATES.find((s) => s.toLowerCase() === data.state.toLowerCase());
  return { data };
};

/** The address can still change until the courier has been booked. */
export const addressOpen = (d) => !(d.shipments || []).some((s) => !["pending", "cancelled"].includes(s.status));

/** Saves the buyer's address and confirms the order. `by` is "buyer" or an admin's name. */
export const saveAddress = async (orderId, address, { by = "buyer", requireOpen = true } = {}) => {
  const result = await mutate(orderId, (order, d) => {
    if (order.status !== "PAID") throw new DeliveryError(402, "This order hasn't been paid yet.", "NOT_PAID");
    if (order.blocked) throw new DeliveryError(403, "This order is turned off. Please contact support.", "BLOCKED");
    if (requireOpen && !addressOpen(d)) throw new DeliveryError(409, "Your parcel has already been handed to the courier, so the address can't be changed here. Please contact support.", "ADDRESS_LOCKED");
    const first = !d.address?.pincode;
    d.address = address;
    d.addressAt = new Date();
    if (!d.confirmedAt) d.confirmedAt = new Date();
    addEvent(d, { status: "confirmed", text: first ? "Address received. Your order is confirmed." : "Delivery address updated.", source: by === "buyer" ? "buyer" : "admin", by: by === "buyer" ? "" : by });
    // a not-yet-booked parcel that was cancelled or waiting for an address starts over from the new address
    return { first };
  });
  clog.info("delivery_address_saved", { orderId, by: by === "buyer" ? "buyer" : "admin", first: result.out.first, pincode: address.pincode });
  return result;
};

/* ------------------------------------------------------------ email on a change */
/** Sends one status email at most once per `key`. Never throws. */
export const notify = async (orderId, kind, { shipmentId = "", note = "", force = false, by = "" } = {}) => {
  try {
    const settings = await deliverySettings();
    if (!force && !settings.emailBuyer) return false;
    const key = shipmentId ? `${kind}_${shipmentId}` : kind;
    if (!force) {
      // claim first, so two webhooks can't send it twice
      const claimed = await CaseOrder.findOneAndUpdate({ orderId, [`delivery.mailedAt.${key}`]: { $exists: false } }, { $set: { [`delivery.mailedAt.${key}`]: new Date() } }, { new: true });
      if (!claimed) return false;
    }
    const order = await CaseOrder.findOne({ orderId }).lean();
    if (!order) return false;
    const shipment = (order.delivery?.shipments || []).find((s) => s.id === shipmentId) || latestLive(order.delivery || {});
    await sendShippingMail({ order, kind, link: orderEmailLink(order), addressLink: addressLink(order), trackLink: trackLink(order), shipment, note, by });
    if (force) await CaseOrder.updateOne({ orderId }, { $set: { [`delivery.mailedAt.${key}`]: new Date() } });
    return true;
  } catch (error) {
    clog.error("delivery_mail_failed", { orderId, kind, ...errorFields(error) });
    // let the next event (or an admin's "send update") try again
    if (!force) await CaseOrder.updateOne({ orderId }, { $unset: { [`delivery.mailedAt.${shipmentId ? `${kind}_${shipmentId}` : kind}`]: "" } }).catch(() => {});
    return false;
  }
};

/** After a status change: mail the buyer about the ones worth a mail. */
export const mailForChange = (order, shipment, previous) => {
  if (!shipment || shipment.status === previous) return;
  const kind = MAIL_FOR_STATUS[shipment.status];
  if (kind) void notify(order.orderId, kind, { shipmentId: shipment.id });
};

/* ------------------------------------------------------------ courier updates (webhook and polling) */
const clean = (value, max) => String(value || "").replace(HIDDEN_WORDS, "").replace(/\s+/g, " ").trim().slice(0, max);
const scanKey = (at, text, location) => crypto.createHash("sha1").update(`${at.toISOString()}|${text}|${location}`).digest("hex").slice(0, 16);

/**
 * update = { awb, courierName, status, statusAt, etd, trackingUrl, scans: [{at,status,text,location}] }
 * Safe to receive twice and out of order. Returns true when the order changed.
 */
export const applyCourierUpdate = async (orderId, shipmentId, update) => {
  const { order, out } = await mutate(orderId, (order, d) => {
    const s = (d.shipments || []).find((x) => x.id === shipmentId);
    // A message about an older tracking number (after a courier change) is not about this parcel any more.
    if (!s || (update.awb && s.awb && update.awb !== s.awb)) return { skip: true };
    const snapshot = JSON.stringify(s) + d.events.length;
    s.sr ||= {};
    s.sr.checkedAt = new Date();
    if (update.courierName && !s.courierName) s.courierName = clean(update.courierName, 60);
    if (publicUrl(update.trackingUrl)) s.trackingUrl = publicUrl(update.trackingUrl);
    const etd = update.etd && courierTime(update.etd);
    if (etd) s.etd = etd;

    for (const scan of update.scans || []) {
      const at = courierTime(scan.at);
      const text = clean(scan.text, 200);
      const location = clean(scan.location, 120);
      if (!at || !text) continue;
      addEvent(d, { at, shipmentId: s.id, status: mapStatus(scan.status) || "", text, location, source: "courier", key: scanKey(at, text, location) });
    }

    const next = mapStatus(update.status);
    const previous = s.status;
    const at = courierTime(update.statusAt) || new Date();
    const newer = !s.sr.statusAt || at >= new Date(s.sr.statusAt);
    if (update.status && newer) { s.sr.rawStatus = clean(update.status, 80); s.sr.statusAt = at; }
    if (next && newer) {
      if (next === "cancelled") {
        s.sr.error = "The courier shows this booking as cancelled. Book it again or cancel it here.";
      } else if (next === "pickup_problem" || next === "partial") {
        s.sr.error = next === "partial" ? "The courier reports a part delivery. Check what reached the buyer." : "The courier had a problem collecting the parcel. Request the pickup again.";
      } else {
        const changed = setShipmentStatus(d, s, next, { at, source: "courier" });
        if (changed) { s.sr.error = ""; return { changed: true, status: s.status, previous }; }
      }
    }
    return { changed: JSON.stringify(s) + d.events.length !== snapshot, status: s.status };
  });
  if (out.previous && out.status !== out.previous) mailForChange(order, { id: shipmentId, status: out.status }, out.previous);
  return { order, ...out };
};

/* ------------------------------------------------------------ what people are shown */
const STEP_OF = { awaiting_address: 0, confirmed: 1, processing: 1, on_hold: 1, cancelled: 1, packed: 2, shipped: 3, in_transit: 3, delivery_failed: 3, returning: 3, returned: 3, lost: 3, out_for_delivery: 4, delivered: 5 };
export const STEPS = ["Address", "Confirmed", "Packed", "Shipped", "Out for delivery", "Delivered"];

const maskPhone = (p = "") => (p.length >= 10 ? `${p.slice(0, 2)}••••••${p.slice(-2)}` : "");
const maskLine = (l = "") => (l.length > 6 ? `${l.slice(0, 6)}•••` : "•••");

/**
 * The buyer's view. level "full" = the private link (whole address); "view" = a lookup by order id + email/mobile (address partly hidden).
 */
export const buyerDelivery = (order, level = "full") => {
  const d = order.delivery || {};
  if (!isPhysical(order)) return null;
  const stage = d.stage || stageOf(d);
  const a = d.address || {};
  const full = level === "full";
  const shipments = (d.shipments || []).map((s) => ({
    id: s.id, kind: s.kind, reason: s.kind === "replacement" ? s.reason || "" : "", status: s.status,
    label: BUYER_LABEL[s.status === "booked" || s.status === "pending" ? "processing" : s.status] || "",
    courier: s.courierName || "", awb: s.awb || "", trackingUrl: publicUrl(s.trackingUrl), etd: s.etd || null, shippedAt: s.shippedAt || null, deliveredAt: s.deliveredAt || null,
  })).filter((s) => s.status !== "cancelled");
  const events = [...(d.events || [])]
    .filter((e) => e.text && e.source !== "note")
    .sort((x, y) => new Date(y.at) - new Date(x.at))
    .slice(0, 40)
    .map((e) => ({ at: e.at, text: clean(e.text, 200), location: clean(e.location, 120), shipmentId: e.shipmentId || "", status: e.status || "" }));
  return {
    type: "physical",
    stage,
    label: BUYER_LABEL[stage] || "",
    step: STEP_OF[stage] ?? 1,
    steps: STEPS,
    hold: Boolean(d.hold),
    holdReason: d.hold ? clean(d.holdReason, 200) : "",
    includePdf: d.includePdf !== false,
    shippingPaise: d.shippingPaise || 0,
    needsAddress: stage === "awaiting_address",
    canEditAddress: full && order.status === "PAID" && !order.blocked && addressOpen(d),
    address: a.pincode
      ? full
        ? { name: a.name, phone: a.phone, line1: a.line1, line2: a.line2 || "", landmark: a.landmark || "", city: a.city, state: a.state, pincode: a.pincode }
        : { name: a.name, phone: maskPhone(a.phone), line1: maskLine(a.line1), line2: "", landmark: "", city: a.city, state: a.state, pincode: a.pincode }
      : null,
    shipments,
    events,
    confirmedAt: d.confirmedAt || null,
    // the private link only: so the address form starts with the name and mobile number used at checkout
    ...(full ? { prefill: { name: order.buyer?.name || "", phone: order.buyer?.phone || "" } } : {}),
  };
};

/** The admin's view of an order's delivery: everything, with the buyer's private link left out. */
export const adminDelivery = (order) => {
  const o = order.toObject ? order.toObject() : order;
  const d = o.delivery || {};
  return {
    orderId: o.orderId,
    status: o.status,
    blocked: o.blocked,
    createdAt: o.createdAt,
    paidAt: o.paidAt,
    amountPaise: o.amountPaise,
    buyer: o.buyer,
    items: itemsOf(o),
    delivery: {
      type: d.type || "digital", stage: d.stage || stageOf(d), shippingPaise: d.shippingPaise || 0, includePdf: d.includePdf !== false, hold: Boolean(d.hold), holdReason: d.holdReason || "",
      address: d.address?.pincode ? d.address : null, addressAt: d.addressAt, confirmedAt: d.confirmedAt, reminders: d.reminders || 0, remindedAt: d.remindedAt,
      mailedAt: d.mailedAt || {}, shipments: d.shipments || [], events: [...(d.events || [])].sort((x, y) => new Date(y.at) - new Date(x.at)), notes: d.notes || [],
      addressOpen: addressOpen(d),
    },
  };
};

/* ------------------------------------------------------------ admin actions that need no courier */
export const addNote = (orderId, text, by) =>
  mutate(orderId, (order, d) => {
    d.notes.push({ at: new Date(), by: String(by).slice(0, 80), text: String(text).slice(0, 1000) });
    if (d.notes.length > MAX_NOTES) d.notes.splice(0, d.notes.length - MAX_NOTES);
  });

export const setHold = (orderId, hold, reason, by) =>
  mutate(orderId, (order, d) => {
    d.hold = Boolean(hold);
    d.holdReason = hold ? String(reason || "").slice(0, 200) : "";
    addEvent(d, { status: hold ? "on_hold" : "", text: hold ? `On hold${reason ? `: ${reason}` : ""}` : "Hold released", source: "admin", by });
  });

/** An own-courier (or hand-typed) shipment: the admin types the courier and tracking number. */
export const addManualShipment = (orderId, { courierName, awb, trackingUrl, kind = "original", reason = "", status = "shipped" }, by) =>
  mutate(orderId, (order, d) => {
    if (!d.address?.pincode) throw new DeliveryError(409, "The buyer hasn't given an address yet.", "NO_ADDRESS");
    if ((d.shipments || []).length >= MAX_SHIPMENTS) throw new DeliveryError(409, `An order can have up to ${MAX_SHIPMENTS} shipments.`, "TOO_MANY");
    const id = nextShipmentId(d);
    const s = { id, kind, reason, source: "own", status: "pending", courierName: String(courierName || "").slice(0, 60), awb: String(awb || "").slice(0, 60), trackingUrl: String(trackingUrl || "").startsWith("https://") ? String(trackingUrl).slice(0, 500) : "", createdAt: new Date(), updatedAt: new Date(), sr: {} };
    d.shipments.push(s);
    const made = d.shipments[d.shipments.length - 1];
    addEvent(d, { shipmentId: id, status: "booked", text: "Sent with our own courier", source: "admin", by });
    setShipmentStatus(d, made, status, { force: true, source: "admin", by });
    return { id };
  }).then((r) => { mailForChange(r.order, { id: r.out.id, status }, "pending"); return r; });

/** Admin sets a shipment's status by hand (own courier, or to fix what a courier reported). */
export const setStatusByHand = async (orderId, shipmentId, status, { text = "", location = "", notify: wantMail = true } = {}, by = "") => {
  const r = await mutate(orderId, (order, d) => {
    const s = findShipment(d, shipmentId);
    const previous = s.status;
    if (!setShipmentStatus(d, s, status, { force: true, source: "admin", text, location, by })) throw new DeliveryError(409, "It already has that status.", "NO_CHANGE");
    return { previous };
  });
  if (wantMail) mailForChange(r.order, { id: shipmentId, status }, r.out.previous);
  return r;
};

/** A replacement: a new shipment for the same address, to be booked or typed in like the first. */
export const addReplacement = async (orderId, reason, by) => {
  const r = await mutate(orderId, (order, d) => {
    if (!d.address?.pincode) throw new DeliveryError(409, "The buyer hasn't given an address yet.", "NO_ADDRESS");
    if ((d.shipments || []).length >= MAX_SHIPMENTS) throw new DeliveryError(409, `An order can have up to ${MAX_SHIPMENTS} shipments.`, "TOO_MANY");
    const id = nextShipmentId(d);
    d.shipments.push({ id, kind: "replacement", reason: String(reason || "").slice(0, 200), source: "shiprocket", status: "pending", createdAt: new Date(), updatedAt: new Date(), sr: {} });
    addEvent(d, { shipmentId: id, status: "processing", text: "A replacement is being prepared", source: "admin", by });
    return { id };
  });
  void notify(orderId, "replacement", { shipmentId: r.out.id });
  return r;
};
