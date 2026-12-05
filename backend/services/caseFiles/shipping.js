/*
  BOOKING A SHIPMENT WITH SHIPROCKET, one step at a time, each started by an admin (or by "auto-book" once the address is confirmed):
    book (their order) -> choose courier (tracking number) -> request pickup -> label / manifest / invoice
  Every step first takes a short lock on the shipment, so two clicks can't book it twice. The calls themselves are in
  services/kids/fulfilment/shiprocketClient.js (shared with the kids store).
*/
import * as sr from "../kids/fulfilment/shiprocketClient.js";
import { itemsOf } from "../../models/caseFiles/CaseOrder.js";
import { deliverySettings } from "./settings.js";
import { DeliveryError, loadPhysical, addEvent, findShipment, mutate, nextShipmentId, setShipmentStatus, mailForChange, applyCourierUpdate } from "./delivery.js";
import { MAX_SHIPMENTS } from "../../config/caseShipping.js";
import { clog, errorFields } from "./logger.js";

const LOCK_MS = 60_000;
const refuse = (message, code = "INVALID_STATE") => new DeliveryError(409, message, code);
const courierError = (error) =>
  error instanceof sr.ShiprocketError ? new DeliveryError(502, error.sure ? `Shiprocket said: ${error.message}` : `${error.message} Nothing is confirmed.`, "COURIER_ERROR") : error;

export const shiprocketReady = () => sr.shiprocketConfigured();

/* Runs one step on a locked shipment. check() refuses early; done() writes the answer. */
const step = async (orderId, shipmentId, by, { check, run, done, failed }) => {
  const { out: snapshot } = await mutate(orderId, (order, d) => {
    const s = findShipment(d, shipmentId);
    if (s.source !== "shiprocket") throw refuse("This shipment isn't sent through Shiprocket.");
    if (s.status === "cancelled") throw refuse("This shipment is cancelled.");
    if (s.sr?.lockedUntil && new Date(s.sr.lockedUntil) > new Date()) throw refuse("Another action on this shipment is still running. Try again in a minute.", "BUSY");
    if (order.status !== "PAID" || order.blocked) throw refuse("This order isn't paid or has been turned off.");
    s.sr ||= {};
    check(s, d, order);
    s.sr.lockedUntil = new Date(Date.now() + LOCK_MS);
    return { shipment: JSON.parse(JSON.stringify(s)), address: JSON.parse(JSON.stringify(d.address || {})), items: itemsOf(order), orderPlain: { orderId: order.orderId, email: order.buyer?.email, paidAt: order.paidAt, createdAt: order.createdAt, amountPaise: order.amountPaise } };
  });

  let answer;
  try {
    answer = await run(snapshot);
  } catch (error) {
    await mutate(orderId, (order, d) => {
      const s = findShipment(d, shipmentId);
      s.sr.lockedUntil = undefined;
      s.sr.error = String(error.message).slice(0, 300);
      failed?.(s, error);
    }).catch(() => {});
    clog.warn("shipping_step_failed", { orderId, shipmentId, ...errorFields(error) });
    throw courierError(error);
  }
  const { order, out } = await mutate(orderId, (order, d) => {
    const s = findShipment(d, shipmentId);
    s.sr.lockedUntil = undefined;
    s.sr.error = "";
    s.updatedAt = new Date();
    return done(s, d, answer, by);
  });
  return { order, answer, out };
};

const payload = ({ shipment, address, items, orderPlain }) => {
  const [first, ...rest] = String(address.name || "").split(" ");
  const box = shipment.package;
  const lines = items.map((i, n) => ({ name: i.title, sku: `${orderPlain.orderId}-${n + 1}`.slice(-50), units: 1, selling_price: (i.pricePaise || 0) / 100 }));
  return {
    order_id: shipment.sr.ref,
    order_date: new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Kolkata", dateStyle: "short", timeStyle: "short" }).format(new Date(orderPlain.paidAt || orderPlain.createdAt)),
    pickup_location: shipment.pickupLocation,
    billing_customer_name: first || "Customer",
    billing_last_name: rest.join(" "),
    billing_address: address.line1,
    billing_address_2: [address.line2, address.landmark && `Near ${address.landmark}`].filter(Boolean).join(", "),
    billing_city: address.city,
    billing_pincode: address.pincode,
    billing_state: address.state,
    billing_country: "India",
    billing_email: orderPlain.email,
    billing_phone: address.phone,
    shipping_is_billing: true,
    order_items: lines,
    payment_method: "Prepaid", // paid on the website
    sub_total: lines.reduce((t, i) => t + i.selling_price, 0) || orderPlain.amountPaise / 100,
    length: box.lengthCm, breadth: box.breadthCm, height: box.heightCm, weight: box.weightKg,
  };
};

/** Makes a shipment (if `shipmentId` is not given, the first pending one, or a new one) and books it with Shiprocket. */
export const book = async (orderId, { shipmentId, package: box, pickupLocation } = {}, by = "") => {
  const defaults = await deliverySettings();
  let pickup = String(pickupLocation || defaults.pickupLocation || process.env.SHIPROCKET_PICKUP_LOCATION || "").trim();
  if (!pickup) {
    // nothing chosen: an account with exactly one pickup place has nothing to choose between
    const places = await sr.pickupLocations().catch(() => []);
    if (places.length === 1) pickup = places[0].name;
  }
  if (!pickup) throw refuse("Choose the Shiprocket pickup place first: Shipping > Settings > Shiprocket pickup place (the exact name from Shiprocket > Settings > Pickup addresses).", "PICKUP_NEEDED");

  // find or make the shipment first
  let id = shipmentId;
  if (!id) {
    const made = await mutate(orderId, (order, d) => {
      if (!d.address?.pincode) throw refuse("The buyer hasn't given an address yet.", "NO_ADDRESS");
      const waiting = (d.shipments || []).find((s) => s.source === "shiprocket" && s.status === "pending" && !s.sr?.orderId);
      if (waiting) return { id: waiting.id };
      if ((d.shipments || []).filter((s) => s.status !== "cancelled").length >= MAX_SHIPMENTS) throw refuse(`An order can have up to ${MAX_SHIPMENTS} shipments.`);
      const next = nextShipmentId(d);
      d.shipments.push({ id: next, kind: "original", source: "shiprocket", status: "pending", createdAt: new Date(), updatedAt: new Date(), sr: {} });
      return { id: next };
    });
    id = made.out.id;
  }

  const { order } = await step(orderId, id, by, {
    check: (s, d, o) => {
      if (s.sr.orderId) throw refuse("This shipment is already on Shiprocket.");
      if (!d.address?.pincode) throw refuse("The buyer hasn't given an address yet.", "NO_ADDRESS");
      s.pickupLocation = pickup;
      s.package = { ...defaults.package, ...(s.package?.weightKg ? s.package : {}), ...(box || {}) };
      // the same reference is reused after an unclear answer, so Shiprocket can spot a repeat
      if (!s.sr.ref || !s.sr.error) {
        s.sr.attempt = (s.sr.attempt || 0) + 1;
        s.sr.ref = `${o.orderId}-${s.id}${s.sr.attempt > 1 ? `-${s.sr.attempt}` : ""}`;
      }
    },
    run: (snap) => sr.createOrder(payload(snap)),
    done: (s, d, answer, who) => {
      Object.assign(s.sr, answer);
      setShipmentStatus(d, s, "booked", { force: true, source: "admin", by: who, text: "Order created with the courier" });
    },
  });
  clog.info("shipment_booked", { orderId, shipmentId: id, by });
  return { order, shipmentId: id };
};

export const rates = async (orderId, shipmentId) => {
  const order = await loadPhysical(orderId);
  const s = findShipment(order.delivery, shipmentId);
  if (!s.sr?.orderId) throw refuse("Send this shipment to Shiprocket first.");
  try {
    return (await sr.ratesForOrder(s.sr.orderId)).sort((a, b) => a.ratePaise - b.ratePaise);
  } catch (error) {
    throw courierError(error);
  }
};

/** Chooses the courier (or lets Shiprocket choose when courierId is empty). Gives the tracking number. */
export const assignCourier = async (orderId, shipmentId, { courierId } = {}, by = "") => {
  const { order } = await step(orderId, shipmentId, by, {
    check: (s) => {
      if (!s.sr.orderId) throw refuse("Send this shipment to Shiprocket first.");
      if (s.awb && ["shipped", "in_transit", "out_for_delivery", "delivered"].includes(s.status)) throw refuse("This parcel has already left.");
    },
    run: (snap) => sr.assignAwb({ shipmentId: snap.shipment.sr.shipmentId, courierId }),
    done: (s, d, answer, who) => {
      s.awb = answer.awb;
      s.courierName = answer.courierName || s.courierName;
      s.sr.courierId = answer.courierId;
      addEvent(d, { shipmentId: s.id, status: "booked", text: `Courier chosen${s.courierName ? `: ${s.courierName}` : ""}`, source: "admin", by: who });
    },
  });
  return { order };
};

export const requestPickup = async (orderId, shipmentId, by = "") => {
  const { order } = await step(orderId, shipmentId, by, {
    check: (s) => { if (!s.awb) throw refuse("Choose a courier first."); },
    run: (snap) => sr.requestPickup(snap.shipment.sr.shipmentId),
    done: (s, d, answer, who) => {
      s.sr.pickupAt = answer.scheduledFor || "";
      setShipmentStatus(d, s, "packed", { force: s.status === "booked", source: "admin", by: who, text: answer.scheduledFor ? `Pickup booked for ${answer.scheduledFor}` : "Pickup booked" });
    },
  });
  return { order };
};

export const document = async (orderId, shipmentId, type) => {
  if (!["label", "manifest", "invoice"].includes(type)) throw new DeliveryError(400, "Choose label, manifest or invoice.");
  const order = await loadPhysical(orderId);
  const s = findShipment(order.delivery, shipmentId);
  if (!s.sr?.orderId) throw refuse("Send this shipment to Shiprocket first.");
  if (type !== "invoice" && !s.awb) throw refuse("Choose a courier first.");
  try {
    return await sr.getDocument(type, { shipmentId: s.sr.shipmentId, orderId: s.sr.orderId });
  } catch (error) {
    throw courierError(error);
  }
};

/** Asks Shiprocket where the parcel is now (the webhook does this by itself; this is "Sync now" and the backup job). */
export const syncShipment = async (orderId, shipmentId) => {
  const order = await loadPhysical(orderId);
  const s = findShipment(order.delivery, shipmentId);
  if (!s.awb) throw refuse("There's no tracking number yet.");
  let t;
  try {
    t = await sr.trackAwb(s.awb);
  } catch (error) {
    throw courierError(error);
  }
  const result = await applyCourierUpdate(orderId, shipmentId, { awb: t.awb, courierName: t.courierName, status: t.status, statusAt: t.scans?.[0]?.at, etd: t.etd, trackingUrl: t.trackingUrl, scans: t.scans });
  return result;
};

export const cancelShipment = async (orderId, shipmentId, by = "") => {
  const current = await loadPhysical(orderId);
  const s = findShipment(current.delivery, shipmentId);
  if (["delivered", "cancelled"].includes(s.status)) throw refuse("This shipment is already closed.");
  if (["shipped", "in_transit", "out_for_delivery"].includes(s.status)) throw refuse("The parcel has already left. Ask the courier to return it, then close it here.");
  let warning = "";
  if (s.source === "shiprocket" && s.sr?.orderId) {
    try {
      if (s.awb) await sr.cancelAwbs([s.awb]);
      else await sr.cancelOrders([s.sr.orderId]);
    } catch (error) {
      if (!(error instanceof sr.ShiprocketError) || !error.sure) throw courierError(error);
      warning = `Shiprocket refused to cancel it (${error.message}). It is closed here: cancel it in their dashboard too.`;
    }
  }
  const { order } = await mutate(orderId, (o, d) => {
    const x = findShipment(d, shipmentId);
    setShipmentStatus(d, x, "cancelled", { force: true, source: "admin", by, text: "Shipment cancelled" });
  });
  return { order, warning };
};

/** "Auto-book": book, let Shiprocket choose the courier, ask for the pickup. Stops at the first step that fails (the admin sees why). Never throws. */
export const autoBook = async (orderId) => {
  try {
    if (!sr.shiprocketConfigured()) return false;
    const { shipmentId } = await book(orderId, {}, "auto");
    await assignCourier(orderId, shipmentId, {}, "auto");
    await requestPickup(orderId, shipmentId, "auto");
    clog.info("shipment_auto_booked", { orderId, shipmentId });
    return true;
  } catch (error) {
    clog.warn("shipment_auto_book_stopped", { orderId, ...errorFields(error) });
    return false;
  }
};
