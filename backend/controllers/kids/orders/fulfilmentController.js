/* Admin: parcels. Every route here has already passed the admin check. */
import { LIVE_STATUSES, PARTNERS, STATUS_LABEL } from "../../../config/kidsFulfilment.js";
import KidsOrder from "../../../models/kids/KidsOrder.js";
import { getStoreSettings } from "../../../models/kids/KidsSettings.js";
import { escapeRegex } from "../../../services/kids/catalog/common.js";
import { KidsError, handle } from "../../../services/kids/errors.js";
import * as booking from "../../../services/kids/fulfilment/booking.js";
import * as parcels from "../../../services/kids/fulfilment/parcels.js";
import { buyerParcels } from "../../../services/kids/fulfilment/buyerParcels.js";
import { pickupLocations, shiprocketConfigured } from "../../../services/kids/fulfilment/shiprocketClient.js";
import { detail } from "./adminOrderController.js";
import {
  assignSchema, boardSchema, cancelParcelSchema, createParcelSchema, documentSchema, editParcelSchema, linkSchema, otpSchema,
  parcelParams, parcelStatusSchema, parcelUpdateSchema, resolveSchema, updateVisibilitySchema,
} from "./fulfilmentSchemas.js";

const find = async (orderId) => {
  const order = await KidsOrder.findOne({ orderId: String(orderId) });
  if (!order) throw new KidsError(404, "NOT_FOUND", "Order not found.");
  return order;
};

const answer = async (res, order, extra = {}) => res.json({ success: true, ...extra, order: await detail(order) });

/* One parcel action: read the ids and body, do it, send the whole order back. */
const action = (schema, run, message) =>
  handle(async (req, res) => {
    const ids = parcelParams.parse(req.params);
    const body = schema ? schema.parse(req.body || {}) : undefined;
    const result = await run(await find(ids.orderId), ids, body, req.kidsUser);
    const order = result.order?.orderId ? result.order : result;
    await answer(res, order, { ...(message ? { message } : {}), ...(result.url ? { url: result.url } : {}) });
  });

export const create = handle(async (req, res) => {
  const body = createParcelSchema.parse(req.body);
  const order = await find(req.params.orderId);
  const made = await parcels.createParcel(order, body, req.kidsUser);
  const warning = await parcels.duplicateRefWarning(order.orderId, made.parcelId, body.supplier?.orderRef);
  await answer(res, made.order, { message: "Parcel added.", parcelId: made.parcelId, warning });
});

export const edit = handle(async (req, res) => {
  const ids = parcelParams.parse(req.params);
  const body = editParcelSchema.parse(req.body);
  const order = await parcels.editParcel(await find(ids.orderId), ids.parcelId, body, req.kidsUser);
  const warning = await parcels.duplicateRefWarning(ids.orderId, ids.parcelId, body.supplier?.orderRef);
  await answer(res, order, { message: "Parcel saved.", warning });
});

export const setStatus = action(parcelStatusSchema, (o, ids, body, staff) => parcels.setParcelStatus(o, ids.parcelId, body, staff), "Parcel updated.");
export const addUpdate = action(parcelUpdateSchema, (o, ids, body, staff) => parcels.addParcelUpdate(o, ids.parcelId, body, staff), "Update added.");
export const showUpdate = action(updateVisibilitySchema, (o, ids, body, staff) => parcels.changeParcelUpdate(o, ids.parcelId, ids.updateId, body, staff), "Saved.");
export const removeUpdate = action(null, (o, ids, body, staff) => parcels.changeParcelUpdate(o, ids.parcelId, ids.updateId, { remove: true }, staff), "Update removed.");
export const setOtp = action(otpSchema, (o, ids, body, staff) => parcels.setParcelOtp(o, ids.parcelId, body, staff), "Delivery code saved.");
export const resolve = action(resolveSchema, (o, ids, body, staff) => parcels.resolveTodo(o, ids.parcelId, body, staff), "Marked done.");
export const cancel = action(cancelParcelSchema, (o, ids, body, staff) => booking.cancelParcel(o, ids.parcelId, body, staff), "Parcel cancelled.");
export const remove = action(null, (o, ids, body, staff) => parcels.removeParcel(o, ids.parcelId, staff), "Parcel removed.");

export const bookParcel = action(null, (o, ids, body, staff) => booking.book(o, ids.parcelId, staff), "Sent to Shiprocket.");
export const assignCourier = action(assignSchema, (o, ids, body, staff) => booking.assignCourier(o, ids.parcelId, body, staff), "Courier chosen.");
export const requestPickup = action(null, (o, ids, body, staff) => booking.pickup(o, ids.parcelId, staff), "Pickup requested.");
export const makeDocument = action(documentSchema, (o, ids, body, staff) => booking.document(o, ids.parcelId, body, staff), "Document ready.");
export const syncParcel = action(null, (o, ids) => booking.sync(o, ids.parcelId), "Tracking refreshed.");
export const linkParcel = action(linkSchema, (o, ids, body, staff) => booking.linkBooking(o, ids.parcelId, body, staff), "Booking linked.");

export const courierRates = handle(async (req, res) => {
  const ids = parcelParams.parse(req.params);
  res.json({ success: true, couriers: await booking.rates(await find(ids.orderId), ids.parcelId) });
});

/* Exactly what the buyer sees, so staff can check before and after an update. */
export const buyerPreview = handle(async (req, res) => {
  const order = await find(req.params.orderId);
  res.json({ success: true, parcels: buyerParcels(order, await getStoreSettings()) });
});

export const options = handle(async (req, res) => {
  const settings = await getStoreSettings();
  const configured = shiprocketConfigured();
  let pickups = [];
  let pickupError = null;
  if (configured && req.query.pickups === "1") {
    try { pickups = await pickupLocations(); } catch (error) { pickupError = error.message; }
  }
  const f = settings.fulfilment.toObject?.() || settings.fulfilment;
  res.json({
    success: true,
    options: {
      partners: [...new Set([f.defaultPartner, ...PARTNERS].filter(Boolean))],
      statuses: STATUS_LABEL,
      shiprocket: { configured, webhook: Boolean(process.env.SHIPROCKET_WEBHOOK_TOKEN?.length >= 16), webhookPath: "/api/kids/delivery/updates", pickups, pickupError },
      defaults: { package: f.package, pickupLocation: f.pickupLocation || process.env.SHIPROCKET_PICKUP_LOCATION || "" },
    },
  });
});

/* ---------------- the board: every parcel across every order ---------------- */

const PARCEL_VIEWS = {
  attention: { "shipments.todo.type": { $exists: true } },
  preparing: { "shipments.status": { $in: ["pending", "ordered", "packed"] }, "shipments.void": { $ne: true } },
  moving: { "shipments.status": { $in: ["shipped", "in_transit", "out_for_delivery", "delivery_failed", "returning"] } },
  delivered: { "shipments.status": "delivered" },
  closed: { "shipments.status": { $in: ["cancelled", "returned", "lost"] } },
  all: {},
};

/* Paid, with an address, and something not yet in any parcel. */
export const TO_ORDER = {
  status: "paid",
  "delivery.status": { $in: ["placed", "packed", "shipped"] },
  $or: [
    { "delivery.status": "placed", shipments: { $not: { $elemMatch: { status: { $in: LIVE_STATUSES }, void: { $ne: true } } } } },
    { "delivery.unassigned": { $gt: 0 } },
  ],
};

const SEARCH_FIELDS = ["orderId", "customer.name", "customer.email", "delivery.address.phone", "delivery.address.pincode"];
const PARCEL_SEARCH = ["shipments.supplier.orderRef", "shipments.supplier.name", "shipments.supplier.account", "shipments.trackingNumber", "shipments.sr.awb", "shipments.sr.orderId", "shipments.sr.ref", "shipments.lines.title"];

const count = async (match) => (await KidsOrder.aggregate([{ $match: { "shipments.0": { $exists: true } } }, { $unwind: "$shipments" }, { $match: match }, { $count: "n" }]))[0]?.n || 0;

export const board = handle(async (req, res) => {
  const { view, source, search, page } = boardSchema.parse(req.query);
  const pattern = search && new RegExp(escapeRegex(search), "i");
  const size = 20;
  const counted = Promise.all([count(PARCEL_VIEWS.attention), count(PARCEL_VIEWS.preparing), count(PARCEL_VIEWS.moving), KidsOrder.countDocuments(TO_ORDER)]);

  let rows;
  let total;
  if (view === "to_order") {
    const filter = pattern ? { $and: [TO_ORDER, { $or: [...SEARCH_FIELDS, "items.title"].map((f) => ({ [f]: pattern })) }] } : TO_ORDER;
    const [orders, n] = await Promise.all([
      KidsOrder.find(filter).sort({ "payment.paidAt": 1, _id: 1 }).skip((page - 1) * size).limit(size),
      KidsOrder.countDocuments(filter),
    ]);
    total = n;
    rows = orders.map((o) => ({
      orderId: o.orderId, customer: o.customer.name, city: o.delivery.address?.city || "", pincode: o.delivery.address?.pincode || "", paidAt: o.payment.paidAt, parcel: null,
      items: o.items.filter((i) => i.format !== "digital").map((i) => ({ title: i.title, quantity: i.quantity - (i.cancelledQuantity || 0) })).filter((i) => i.quantity > 0),
    }));
  } else {
    const match = { $and: [PARCEL_VIEWS[view], source ? { "shipments.source": source } : {}, pattern ? { $or: [...SEARCH_FIELDS, ...PARCEL_SEARCH].map((f) => ({ [f]: pattern })) } : {}] };
    const [found] = await KidsOrder.aggregate([
      { $match: { "shipments.0": { $exists: true } } }, { $unwind: "$shipments" }, { $match: match },
      { $sort: view === "attention" ? { "shipments.todo.at": 1, _id: 1 } : { "shipments.updatedAt": -1, _id: 1 } },
      { $facet: { rows: [{ $skip: (page - 1) * size }, { $limit: size }, { $project: { orderId: 1, shipments: 1, "customer.name": 1, "delivery.address.city": 1, "delivery.address.pincode": 1, "payment.paidAt": 1 } }], total: [{ $count: "n" }] } },
    ]);
    total = found.total[0]?.n || 0;
    rows = found.rows.map((r) => {
      const p = r.shipments;
      return {
        orderId: r.orderId, customer: r.customer.name, city: r.delivery?.address?.city || "", pincode: r.delivery?.address?.pincode || "", paidAt: r.payment?.paidAt,
        items: p.lines.map((l) => ({ title: l.title, quantity: l.quantity })),
        parcel: {
          id: p.id, source: p.source, status: p.status, void: Boolean(p.void), partner: p.partner, trackingNumber: p.trackingNumber, expectedBy: p.expectedBy || null, updatedAt: p.updatedAt,
          supplier: p.supplier ? { platform: p.supplier.platform, orderRef: p.supplier.orderRef, account: p.supplier.account } : null,
          todo: p.todo?.type ? { type: p.todo.type, message: p.todo.message } : null,
          hasCode: Boolean(p.otp?.code),
        },
      };
    });
  }
  const [attention, preparing, moving, toOrder] = await counted;
  res.json({ success: true, rows, total, page, pages: Math.ceil(total / size), counts: { attention, preparing, moving, to_order: toOrder } });
});
