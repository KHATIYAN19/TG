/* Everything staff can do to a parcel by hand. */
import { DEAD_STATUSES, LEFT_STATUSES, MAX_PARCELS, PARCEL_STATUSES, STATUS_LABEL } from "../../../config/kidsFulfilment.js";
import KidsOrder from "../../../models/kids/KidsOrder.js";
import { KidsError } from "../errors.js";
import { assertSafe, hiddenWords } from "./privacy.js";
import { bookedOutside, counts, lineKey, unassigned } from "./rules.js";
import { addEvent, applyStatus, findParcel, mailParcel, saveParcels } from "./store.js";

const refuse = (message, code = "INVALID_STATE") => new KidsError(409, code, message);
const invalid = (path, message) => new KidsError(400, "VALIDATION_ERROR", message, { issues: [{ path, message }] });

const canSend = (order) => {
  if (order.kind !== "physical" || order.status !== "paid" || !order.delivery) throw refuse("Only a paid order with something to post can have parcels.");
  if (order.delivery.status === "cancelled") throw refuse("This order is cancelled.", "ORDER_CANCELLED");
  if (!order.delivery.address?.pincode) throw refuse("Add the delivery address first.", "ADDRESS_NEEDED");
  if (order.access?.revokedAt) throw refuse("This order was closed.");
};

/* Checks the items asked for against what is still free, and copies their titles. */
const linesFor = (order, parcels, lines, except) => {
  const free = unassigned(order, parcels, except);
  const wanted = new Map();
  for (const { lineId, quantity } of lines) wanted.set(lineId, (wanted.get(lineId) || 0) + quantity);
  return [...wanted].map(([lineId, quantity]) => {
    const item = order.items.find((i) => lineKey(i) === lineId);
    if (!item || !free.has(lineId)) throw invalid("lines", "That item can't be posted.");
    if (quantity > free.get(lineId)) throw invalid("lines", `Only ${free.get(lineId)} of "${item.title}" is not in a parcel yet.`);
    return { lineId, title: item.title, quantity };
  });
};

const notBusy = (parcel) => {
  if (parcel.sr?.lockedUntil && new Date(parcel.sr.lockedUntil) > new Date()) throw refuse("Another action on this parcel is still running. Try again in a minute.", "BUSY");
};

const SUPPLIER_FIELDS = ["platform", "name", "account", "orderRef", "productUrl", "costPaise"];
const TEXT_FIELDS = ["partner", "trackingNumber", "trackingUrl", "buyerNote", "adminNote"];
/* Always shown to buyers, so they are refused if unsafe. Tracking details may name the supplier: staff keep them, and buyerParcels.js hides any that do. */
const BUYER_FIELDS = ["partner", "buyerNote"];

/* Copies the sent fields onto the parcel and returns what changed, in words. */
const assign = (parcel, body) => {
  const changed = [];
  for (const field of TEXT_FIELDS) {
    if (body[field] === undefined || body[field] === (parcel[field] || "")) continue;
    parcel[field] = body[field];
    changed.push(field);
  }
  for (const field of ["showTracking", "autoUpdate"]) {
    if (body[field] === undefined || body[field] === parcel[field]) continue;
    parcel[field] = body[field];
    changed.push(field);
  }
  if (body.expectedBy !== undefined) {
    const next = body.expectedBy ? new Date(`${body.expectedBy}T12:00:00+05:30`) : undefined;
    if (String(next || "") !== String(parcel.expectedBy || "")) { parcel.expectedBy = next; changed.push("expected date"); }
  }
  if (body.supplier && parcel.source === "supplier") {
    parcel.supplier ||= {};
    for (const field of SUPPLIER_FIELDS) {
      if (body.supplier[field] === undefined || body.supplier[field] === parcel.supplier[field]) continue;
      parcel.supplier[field] = body.supplier[field];
      changed.push(`supplier ${field}`);
    }
  }
  if (parcel.source === "shiprocket" && (body.package || body.pickupLocation !== undefined)) {
    parcel.sr ||= {};
    if (parcel.sr.orderId) throw refuse("It is already booked. To change the box or pickup place, cancel this parcel and make a new one.");
    const size = (box) => JSON.stringify(["weightKg", "lengthCm", "breadthCm", "heightCm"].map((k) => box?.[k]));
    if (body.package && size(body.package) !== size(parcel.sr.package)) { parcel.sr.package = body.package; changed.push("box size"); }
    if (body.pickupLocation !== undefined && body.pickupLocation !== (parcel.sr.pickupLocation || "")) { parcel.sr.pickupLocation = body.pickupLocation; changed.push("pickup place"); }
  }
  return changed;
};

/* The same supplier order number on another parcel is usually a typing mistake. */
export const duplicateRefWarning = async (orderId, parcelId, ref) => {
  if (!ref) return null;
  const others = await KidsOrder.find({ "shipments.supplier.orderRef": ref }).select("orderId shipments.id shipments.status shipments.supplier.orderRef").limit(5);
  const found = others.flatMap((o) => o.shipments.filter((p) => p.supplier?.orderRef === ref && p.status !== "cancelled" && !(o.orderId === orderId && p.id === parcelId)).map((p) => `${o.orderId} (${p.id})`));
  return found.length ? `Check the supplier order number: it is also on ${found.join(", ")}.` : null;
};

export const createParcel = async (order, body, staff) => {
  const { order: saved, result } = await saveParcels(order, (parcels, fresh, settings) => {
    canSend(fresh);
    if (parcels.length >= MAX_PARCELS) throw refuse("This order has too many parcels already.");
    const number = parcels.reduce((n, p) => Math.max(n, Number(p.id.slice(1)) || 0), 0) + 1;
    const viaApi = body.source === "shiprocket";
    const parcel = {
      id: `S${number}`, source: body.source, status: "pending", lines: linesFor(fresh, parcels, body.lines),
      partner: "", trackingNumber: "", trackingUrl: "", buyerNote: "", adminNote: "",
      // A supplier's tracking page can say who the supplier is, so it stays hidden until staff say otherwise.
      showTracking: body.source !== "supplier", autoUpdate: true, void: false, events: [],
      address: fresh.delivery.address?.toObject?.() || fresh.delivery.address,
      createdAt: new Date(), createdByName: staff.name,
      ...(body.source === "supplier" ? { supplier: { platform: "meesho", name: "", account: "", orderRef: "", productUrl: "", costPaise: 0 } } : {}),
      ...(viaApi ? { sr: { package: settings.fulfilment.package?.toObject?.() || settings.fulfilment.package, pickupLocation: settings.fulfilment.pickupLocation || process.env.SHIPROCKET_PICKUP_LOCATION || "", attempt: 0 } } : {}),
    };
    assign(parcel, body);
    if (!parcel.partner && !viaApi) parcel.partner = settings.fulfilment.defaultPartner || "Delivery partner";
    assertSafe(Object.fromEntries(BUYER_FIELDS.map((f) => [f, parcel[f]])), hiddenWords(settings, parcel));
    if (body.status && !viaApi) {
      applyStatus(parcel, body.status);
      if (parcel.supplier && body.status !== "pending") parcel.supplier.orderedAt = new Date();
    }
    addEvent(parcel, { status: parcel.status, text: "", visible: true });
    parcels.push(parcel);
    return { history: `Parcel ${parcel.id} added (${body.source}): ${parcel.lines.map((l) => `${l.title} × ${l.quantity}`).join(", ")}`, parcelId: parcel.id };
  }, { staff });
  return { order: saved, parcelId: result.parcelId };
};

export const editParcel = async (order, parcelId, body, staff) => {
  const { order: saved } = await saveParcels(order, (parcels, fresh, settings) => {
    const parcel = findParcel(parcels, parcelId);
    const changed = assign(parcel, body);
    if (body.lines) {
      notBusy(parcel);
      if (parcel.sr?.orderId) throw refuse("It is already booked, so its items can't change. Cancel this parcel and make a new one.");
      if (["delivered", ...DEAD_STATUSES].includes(parcel.status)) throw refuse("This parcel is finished, so its items can't change.");
      const next = linesFor(fresh, parcels, body.lines, parcel.id);
      if (JSON.stringify(next) !== JSON.stringify(parcel.lines.map(({ lineId, title, quantity }) => ({ lineId, title, quantity })))) {
        parcel.lines = next;
        parcel.void = false;
        if (["change_quantity", "cancel_supplier", "cancel_courier", "recall"].includes(parcel.todo?.type)) parcel.todo = undefined;
        changed.push("items");
      }
    }
    // Checked as a whole: a new supplier name can make an older note give it away.
    assertSafe(Object.fromEntries(BUYER_FIELDS.map((f) => [f, parcel[f]])), hiddenWords(settings, parcel));
    if (!changed.length) return { skip: true };
    parcel.updatedAt = new Date();
    return { history: `Parcel ${parcel.id} changed: ${changed.join(", ")}` };
  }, { staff });
  return saved;
};

/* Any step, forwards or back: staff may be correcting a mistake. */
export const setParcelStatus = async (order, parcelId, { status, text = "", location = "", visible = true, notifyBuyer = false }, staff) => {
  if (!PARCEL_STATUSES.includes(status) || status === "cancelled") throw invalid("status", "Use “Cancel parcel” to cancel it.");
  const { order: saved } = await saveParcels(order, (parcels, fresh, settings) => {
    const parcel = findParcel(parcels, parcelId);
    if (fresh.delivery?.status === "cancelled" && !["returning", "returned", "lost", "delivered"].includes(status)) throw refuse("This order is cancelled.", "ORDER_CANCELLED");
    if (parcel.status === "cancelled") throw refuse("This parcel is cancelled. Make a new one.");
    if (parcel.source === "shiprocket" && !parcel.sr?.awb && LEFT_STATUSES.includes(status)) throw refuse("Choose a courier first, so the parcel has a tracking number.");
    // Bringing back a lost or returned parcel needs its items to still be free.
    if (DEAD_STATUSES.includes(parcel.status) && !DEAD_STATUSES.includes(status)) linesFor(fresh, parcels, parcel.lines, parcel.id);
    if (fresh.delivery?.status === "delivered" && fresh.returns?.length && status !== "delivered") throw refuse("This order has refund or replacement requests, so a delivered parcel can't go back.");
    assertSafe({ text, location }, hiddenWords(settings, parcel));
    const was = parcel.status;
    applyStatus(parcel, status);
    if (parcel.source === "supplier" && status !== "pending") parcel.supplier.orderedAt ||= new Date();
    if (["delivery_failed", "courier_cancelled", "returning", "lost", "returned", "pickup_problem"].includes(parcel.todo?.type)) parcel.todo = undefined;
    if (["delivery_failed", "returning", "returned", "lost"].includes(status)) {
      parcel.todo = { type: status, message: `${STATUS_LABEL[status]}. Decide what happens next, then mark this done.`, at: new Date() };
    }
    addEvent(parcel, { status, text, location, visible });
    parcel.updatedAt = new Date();
    return { history: `Parcel ${parcel.id}: ${STATUS_LABEL[was]} → ${STATUS_LABEL[status]}` };
  }, { staff });
  if (notifyBuyer) await mailParcel(saved, parcelId);
  return saved;
};

/* A line on the buyer's timeline, without moving the parcel. */
export const addParcelUpdate = async (order, parcelId, { text, location = "", visible = true }, staff) => {
  const { order: saved } = await saveParcels(order, (parcels, fresh, settings) => {
    const parcel = findParcel(parcels, parcelId);
    assertSafe(visible ? { text, location } : {}, hiddenWords(settings, parcel));
    addEvent(parcel, { status: parcel.status, text, location, visible });
    return { history: `Parcel ${parcel.id}: update added` };
  }, { staff });
  return saved;
};

export const changeParcelUpdate = async (order, parcelId, updateId, { visible, remove }, staff) => {
  const { order: saved } = await saveParcels(order, (parcels, fresh, settings) => {
    const parcel = findParcel(parcels, parcelId);
    const entry = parcel.events.find((e) => e.id === updateId);
    if (!entry) throw new KidsError(404, "NOT_FOUND", "Update not found.");
    if (remove) parcel.events = parcel.events.filter((e) => e.id !== updateId);
    else {
      if (visible) assertSafe({ text: entry.text, location: entry.location }, hiddenWords(settings, parcel));
      entry.visible = visible;
    }
    return { history: `Parcel ${parcel.id}: update ${remove ? "removed" : visible ? "shown to buyer" : "hidden from buyer"}` };
  }, { staff });
  return saved;
};

/* The delivery code staff want the buyer to see. The code itself is never written into the history. */
export const setParcelOtp = async (order, parcelId, { code = "", visible = true, notifyBuyer = false }, staff) => {
  const { order: saved } = await saveParcels(order, (parcels) => {
    const parcel = findParcel(parcels, parcelId);
    if (code && ["delivered", ...DEAD_STATUSES].includes(parcel.status)) throw refuse("This parcel is finished, so it needs no delivery code.");
    parcel.otp = code ? { code, visible, updatedAt: new Date() } : undefined;
    return { history: `Parcel ${parcel.id}: delivery code ${!code ? "removed" : visible ? "set and shown to buyer" : "saved, hidden from buyer"}` };
  }, { staff });
  if (notifyBuyer && code && visible) await mailParcel(saved, parcelId);
  return saved;
};

/* "I've dealt with it." If the parcel's items were cancelled from the order, the parcel closes too. */
export const resolveTodo = async (order, parcelId, { note = "" }, staff) => {
  const { order: saved } = await saveParcels(order, (parcels) => {
    const parcel = findParcel(parcels, parcelId);
    if (!parcel.todo?.type) return { skip: true };
    const { type } = parcel.todo;
    if (parcel.void && !["delivered", "returned", "lost"].includes(parcel.status)) {
      applyStatus(parcel, "cancelled");
      parcel.cancelReason ||= note || "Items cancelled from the order";
    }
    parcel.todo = undefined;
    return { history: `Parcel ${parcel.id}: marked done (${type.replace(/_/g, " ")})${note ? `: ${note}` : ""}` };
  }, { staff });
  return saved;
};

/* Closes one parcel; the order carries on and its items can be sent again. No money moves. */
export const markParcelCancelled = async (order, parcelId, { reason }, staff) => {
  const { order: saved } = await saveParcels(order, (parcels) => {
    const parcel = findParcel(parcels, parcelId);
    if (parcel.status === "cancelled") return { skip: true };
    if (parcel.status === "delivered") throw refuse("A delivered parcel can't be cancelled.");
    notBusy(parcel);
    applyStatus(parcel, "cancelled");
    parcel.cancelReason = reason;
    parcel.todo = undefined;
    addEvent(parcel, { status: "cancelled", text: "", visible: false });
    return { history: `Parcel ${parcel.id} cancelled: ${reason}` };
  }, { staff });
  return saved;
};

/* Only a parcel nothing outside knows about, or a closed one, can be removed. */
export const removeParcel = async (order, parcelId, staff) => {
  const { order: saved } = await saveParcels(order, (parcels) => {
    const parcel = findParcel(parcels, parcelId);
    notBusy(parcel);
    const unused = parcel.status === "pending" && !bookedOutside(parcel);
    if (!unused && parcel.status !== "cancelled") throw refuse("Cancel this parcel first.");
    if (parcel.todo?.type) throw refuse("Finish what is waiting on this parcel first.");
    parcels.splice(parcels.indexOf(parcel), 1);
    return { history: `Parcel ${parcel.id} removed` };
  }, { staff });
  return saved;
};

/* The address changed after parcels were made: whoever is sending them still has the old one. */
export const flagAddressChange = async (order, staff) => {
  await saveParcels(order, (parcels) => {
    const open = parcels.filter((p) => counts(p) && p.status !== "delivered");
    if (!open.length) return { skip: true };
    for (const parcel of open) {
      parcel.todo = {
        type: "address_changed", at: new Date(),
        message: bookedOutside(parcel) ? "The address changed after this was booked. Change it with the supplier or courier, or cancel and make a new parcel." : "The address changed. Check the new one before you order or book.",
      };
    }
    return {};
  }, { staff });
};
