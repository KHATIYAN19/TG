/*
  BOOKING A PARCEL WITH SHIPROCKET, one step at a time, each started by staff:
    book (creates their order) ─▶ choose courier (tracking number) ─▶ request pickup ─▶ label, manifest, invoice
  Each step first takes a short lock on the parcel, so two clicks can't book it twice.
*/
import KidsOrder from "../../../models/kids/KidsOrder.js";
import { KidsError } from "../errors.js";
import * as shiprocket from "./shiprocketClient.js";
import { stillOutThere } from "./rules.js";
import { addEvent, applyStatus, findParcel, saveParcels } from "./store.js";
import { applyTracking, courierTime } from "./tracking.js";
import { markParcelCancelled } from "./parcels.js";

const LOCK_MS = 60_000;
const MAX_CANCEL_TRIES = 5;
const refuse = (message, code = "INVALID_STATE") => new KidsError(409, code, message);
const gatewayError = (error) =>
  error instanceof shiprocket.ShiprocketError ? new KidsError(502, "COURIER_ERROR", error.sure ? `Shiprocket said: ${error.message}` : `${error.message} Nothing is confirmed.`) : error;

/* Runs one step on a locked parcel. check() refuses early; done() writes the answer. */
const step = async (order, parcelId, staff, { check, run, done, failed }) => {
  const { order: locked } = await saveParcels(order, (parcels, fresh) => {
    const parcel = findParcel(parcels, parcelId);
    if (parcel.source !== "shiprocket") throw refuse("This parcel isn't sent through Shiprocket.");
    if (parcel.sr.lockedUntil && new Date(parcel.sr.lockedUntil) > new Date()) throw refuse("Another action on this parcel is still running. Try again in a minute.", "BUSY");
    check(parcel, fresh);
    parcel.sr.lockedUntil = new Date(Date.now() + LOCK_MS);
    return {};
  });
  const parcel = locked.shipments.find((p) => p.id === parcelId).toObject();

  let answer;
  try {
    answer = await run(parcel, locked);
  } catch (error) {
    await saveParcels(order, (parcels) => {
      const current = findParcel(parcels, parcelId);
      current.sr.lockedUntil = undefined;
      current.sr.error = String(error.message).slice(0, 300);
      failed?.(current, error);
      return {};
    });
    throw gatewayError(error);
  }
  const { order: saved } = await saveParcels(order, (parcels) => {
    const current = findParcel(parcels, parcelId);
    current.sr.lockedUntil = undefined;
    current.sr.error = "";
    current.updatedAt = new Date();
    return { history: done(current, answer) };
  }, { staff });
  return { order: saved, answer };
};

const open = (parcel, order) => {
  if (parcel.void || parcel.status === "cancelled") throw refuse("This parcel is cancelled.");
  if (order.delivery?.status === "cancelled") throw refuse("This order is cancelled.", "ORDER_CANCELLED");
};
const booked = (parcel) => { if (!parcel.sr.orderId) throw refuse("Send this parcel to Shiprocket first."); };
const hasAwb = (parcel) => { if (!parcel.sr.awb) throw refuse("Choose a courier first."); };

export const orderPayload = (order, parcel) => {
  const a = order.delivery.address;
  const [first, ...rest] = a.fullName.split(" ");
  const items = parcel.lines.map((l) => {
    const item = order.items.find((i) => (i.lineId || "L1") === l.lineId);
    return { name: l.title, sku: item?.sku || `${order.orderId}-${l.lineId}`.slice(-50), units: l.quantity, selling_price: (item?.pricePaise || 0) / 100 };
  });
  const box = parcel.sr.package;
  return {
    order_id: parcel.sr.ref,
    order_date: new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Kolkata", dateStyle: "short", timeStyle: "short" }).format(order.payment.paidAt || order.createdAt),
    pickup_location: parcel.sr.pickupLocation,
    billing_customer_name: first,
    billing_last_name: rest.join(" "),
    billing_address: a.line1,
    billing_address_2: [a.line2, a.landmark && `Near ${a.landmark}`].filter(Boolean).join(", "),
    billing_city: a.city,
    billing_pincode: a.pincode,
    billing_state: a.state,
    billing_country: a.country || "India",
    billing_email: order.customer.email,
    billing_phone: a.phone,
    shipping_is_billing: true,
    order_items: items,
    payment_method: "Prepaid", // the buyer has already paid on the website
    sub_total: items.reduce((t, i) => t + i.units * i.selling_price, 0),
    length: box.lengthCm,
    breadth: box.breadthCm,
    height: box.heightCm,
    weight: box.weightKg,
  };
};

export const book = async (order, parcelId, staff) => {
  const { order: saved } = await step(order, parcelId, staff, {
    check: (parcel, fresh) => {
      open(parcel, fresh);
      if (parcel.sr.orderId) throw refuse("This parcel is already on Shiprocket.");
      if (!parcel.sr.pickupLocation) throw refuse("Choose the pickup place first (edit the parcel).", "PICKUP_NEEDED");
      if (!parcel.sr.package?.weightKg) throw refuse("Enter the box size and weight first.");
      // The same reference is reused after an unclear answer, so Shiprocket can spot a repeat.
      if (!parcel.sr.ref || parcel.todo?.type !== "check_booking") {
        parcel.sr.attempt = (parcel.sr.attempt || 0) + 1;
        parcel.sr.ref = `${fresh.orderId}-${parcel.id}${parcel.sr.attempt > 1 ? `-${parcel.sr.attempt}` : ""}`;
      }
      parcel.address = fresh.delivery.address.toObject?.() || fresh.delivery.address;
    },
    run: (parcel, fresh) => shiprocket.createOrder(orderPayload(fresh, parcel)),
    done: (parcel, answer) => {
      Object.assign(parcel.sr, answer);
      // Cancelled while we were booking: it exists at Shiprocket now, so it must be cancelled there.
      if (parcel.status === "pending" || parcel.void) applyStatus(parcel, "ordered");
      parcel.todo = parcel.void ? { type: "cancel_courier", at: new Date(), message: "Cancelled while being booked." } : undefined;
      addEvent(parcel, { status: "ordered", text: "", source: "courier" });
      return `Parcel ${parcel.id} sent to Shiprocket (order ${answer.orderId})`;
    },
    failed: (parcel, error) => {
      if (error.sure) return;
      parcel.todo = { type: "check_booking", at: new Date(), message: `Not sure Shiprocket got it. Look for reference ${parcel.sr.ref} in the Shiprocket dashboard. If it is there, use “Link existing booking”; if not, book again.` };
    },
  });
  const after = saved.shipments.find((p) => p.id === parcelId);
  if (after.todo?.type === "cancel_courier") return cancelAtCourier(saved, parcelId);
  return saved;
};

export const rates = async (order, parcelId) => {
  const parcel = (order.shipments || []).find((p) => p.id === parcelId);
  if (!parcel?.sr?.orderId) throw refuse("Send this parcel to Shiprocket first.");
  try {
    const list = await shiprocket.ratesForOrder(parcel.sr.orderId);
    return list.sort((a, b) => a.ratePaise - b.ratePaise);
  } catch (error) {
    throw gatewayError(error);
  }
};

export const assignCourier = async (order, parcelId, { courierId }, staff) =>
  (await step(order, parcelId, staff, {
    check: (parcel, fresh) => { open(parcel, fresh); booked(parcel); if (parcel.sr.awb) throw refuse("A courier is already chosen. To change it, cancel this parcel and make a new one."); },
    run: (parcel) => shiprocket.assignAwb({ shipmentId: parcel.sr.shipmentId, courierId }),
    done: (parcel, answer) => {
      Object.assign(parcel.sr, { awb: answer.awb, courierName: answer.courierName, courierId: answer.courierId });
      parcel.trackingNumber = answer.awb;
      parcel.partner ||= answer.courierName || "Delivery partner";
      return `Parcel ${parcel.id}: ${answer.courierName || "courier"} chosen, tracking ${answer.awb}`;
    },
  })).order;

export const pickup = async (order, parcelId, staff) =>
  (await step(order, parcelId, staff, {
    check: (parcel, fresh) => { open(parcel, fresh); hasAwb(parcel); },
    run: (parcel) => shiprocket.requestPickup(parcel.sr.shipmentId),
    done: (parcel, answer) => {
      parcel.sr.pickupRequestedAt = new Date();
      parcel.sr.pickupScheduledFor = answer.scheduledFor;
      if (["pending", "ordered"].includes(parcel.status)) { applyStatus(parcel, "packed"); addEvent(parcel, { status: "packed", text: "", source: "courier" }); }
      if (parcel.todo?.type === "pickup_problem") parcel.todo = undefined;
      return `Parcel ${parcel.id}: pickup requested`;
    },
  })).order;

export const document = async (order, parcelId, { type }, staff) => {
  const { order: saved, answer } = await step(order, parcelId, staff, {
    check: (parcel) => { booked(parcel); if (type !== "invoice") hasAwb(parcel); },
    run: (parcel) => shiprocket.getDocument(type, parcel.sr),
    done: (parcel, url) => { parcel.sr[`${type}Url`] = url; return `Parcel ${parcel.id}: ${type} made`; },
  });
  return { order: saved, url: answer };
};

export const sync = async (order, parcelId) => {
  const parcel = (order.shipments || []).find((p) => p.id === parcelId);
  if (!parcel?.sr?.awb) throw refuse("There is no tracking number to ask about yet.");
  let found;
  try {
    found = await shiprocket.trackAwb(parcel.sr.awb);
  } catch (error) {
    throw gatewayError(error);
  }
  // The time of the newest scan, whichever way round they list them. No readable time = now.
  const times = (found.scans || []).map((s) => courierTime(s.at)?.getTime()).filter(Boolean);
  return applyTracking(order, parcelId, { ...found, statusAt: times.length ? new Date(Math.max(...times)).toISOString() : "" });
};

/* For a booking made in their dashboard, or one whose answer we never got. */
export const linkBooking = async (order, parcelId, { shiprocketOrderId, shipmentId, awb = "", courierName = "" }, staff) => {
  const { order: saved } = await saveParcels(order, (parcels, fresh) => {
    const parcel = findParcel(parcels, parcelId);
    if (parcel.source !== "shiprocket") throw refuse("This parcel isn't sent through Shiprocket.");
    open(parcel, fresh);
    Object.assign(parcel.sr, { orderId: shiprocketOrderId, shipmentId, error: "", lockedUntil: undefined });
    if (awb) { parcel.sr.awb = awb; parcel.trackingNumber = awb; }
    if (courierName) { parcel.sr.courierName = courierName; parcel.partner ||= courierName; }
    if (parcel.status === "pending") applyStatus(parcel, "ordered");
    if (parcel.todo?.type === "check_booking") parcel.todo = undefined;
    return { history: `Parcel ${parcel.id} linked to Shiprocket order ${shiprocketOrderId}` };
  }, { staff });
  return saved;
};

const cancelCalls = async (sr) => {
  if (sr.awb) await shiprocket.cancelAwbs([sr.awb]);
  await shiprocket.cancelOrders([sr.orderId]);
};

/* Cancels one parcel. localOnly = staff already cancelled it in the Shiprocket dashboard. */
export const cancelParcel = async (order, parcelId, { reason, localOnly = false }, staff) => {
  const parcel = findParcel(order.shipments || [], parcelId);
  if (parcel.source !== "shiprocket" || !parcel.sr?.orderId || localOnly || parcel.status === "cancelled") {
    return markParcelCancelled(order, parcelId, { reason }, staff);
  }
  if (parcel.status === "delivered") throw refuse("A delivered parcel can't be cancelled.");
  await step(order, parcelId, staff, {
    check: () => {},
    run: (current) => cancelCalls(current.sr),
    done: (current) => { current.sr.cancelledAt = new Date(); return `Parcel ${current.id} cancelled at Shiprocket`; },
  });
  return markParcelCancelled(await KidsOrder.findById(order._id), parcelId, { reason }, staff);
};

/* After the order's items were cancelled: stop the booking. A failure stays on the parcel and is retried. */
export const cancelAtCourier = async (order, parcelId) => {
  try {
    const { order: saved } = await step(order, parcelId, null, {
      check: (parcel) => { if (parcel.todo?.type !== "cancel_courier" || !stillOutThere(parcel)) throw refuse("Nothing to cancel."); },
      run: (parcel) => cancelCalls(parcel.sr),
      done: (parcel) => {
        parcel.sr.cancelledAt = new Date();
        parcel.todo = undefined;
        applyStatus(parcel, "cancelled");
        parcel.cancelReason = "Items cancelled from the order";
        return "";
      },
      failed: (parcel, error) => {
        parcel.todo = { type: "cancel_courier", at: new Date(), tries: (parcel.todo?.tries || 0) + 1, message: `Couldn't cancel at Shiprocket: ${String(error.message).slice(0, 150)} Retry, or cancel it in their dashboard and mark it done.` };
      },
    });
    return saved;
  } catch (error) {
    console.error("[kids parcels] courier cancel:", order.orderId, parcelId, error.message);
    return KidsOrder.findById(order._id);
  }
};

/* Background: retry cancellations that failed, and catch up on parcels whose webhook went missing. */
export const checkOpenParcels = async ({ staleMs = 3 * 3600_000, limit = 10 } = {}) => {
  if (!shiprocket.shiprocketConfigured()) return 0;
  const waiting = await KidsOrder.find({ shipments: { $elemMatch: { "todo.type": "cancel_courier", "todo.tries": { $not: { $gte: MAX_CANCEL_TRIES } } } } }).limit(limit);
  for (const order of waiting) {
    for (const p of order.shipments.filter((x) => x.todo?.type === "cancel_courier" && (x.todo.tries || 0) < MAX_CANCEL_TRIES)) await cancelAtCourier(order, p.id);
  }
  const cutoff = new Date(Date.now() - staleMs);
  const stale = { source: "shiprocket", autoUpdate: true, "sr.awb": { $gt: "" }, status: { $in: ["ordered", "packed", "shipped", "in_transit", "out_for_delivery", "delivery_failed", "returning"] }, "sr.checkedAt": { $not: { $gt: cutoff } } };
  const quiet = await KidsOrder.find({ shipments: { $elemMatch: stale } }).sort({ updatedAt: 1 }).limit(limit);
  for (const order of quiet) {
    for (const p of order.shipments.filter((x) => x.sr?.awb && x.autoUpdate && stale.status.$in.includes(x.status) && !(x.sr.checkedAt > cutoff))) {
      await sync(await KidsOrder.findById(order._id), p.id).catch(async (error) => {
        console.error("[kids parcels] sync:", order.orderId, p.id, error.message);
        await KidsOrder.updateOne({ _id: order._id, "shipments.id": p.id }, { $set: { "shipments.$.sr.checkedAt": new Date() } });
      });
    }
  }
  return waiting.length + quiet.length;
};
