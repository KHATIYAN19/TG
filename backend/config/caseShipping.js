/*
  HOME DELIVERY OF A CASE (physical kit). See CASES_DELIVERY.md.
  An order is either "digital" (PDF download only) or "physical" (a printed kit is shipped, after the buyer gives an address).
  A physical order's stage is worked out from its shipments: see services/caseFiles/delivery.js.
*/
export const DELIVERY_MODES = ["digital", "physical"];

export const STAGES = [
  "awaiting_address", // paid, waiting for the buyer's address
  "confirmed", // address given: the order is confirmed
  "processing", // being prepared / booked with the courier
  "packed",
  "shipped",
  "in_transit",
  "out_for_delivery",
  "delivery_failed",
  "delivered",
  "returning",
  "returned",
  "on_hold",
  "cancelled",
];

/* A shipment's own status. "pending" = made here, "booked" = on the courier's system but not collected. */
export const SHIPMENT_STATUSES = ["pending", "booked", "packed", "shipped", "in_transit", "out_for_delivery", "delivery_failed", "delivered", "returning", "returned", "lost", "cancelled"];
export const DEAD_SHIPMENT = ["cancelled", "returned", "lost"];
/* Still travelling: worth asking the courier about. */
export const ACTIVE_SHIPMENT = ["booked", "packed", "shipped", "in_transit", "out_for_delivery", "delivery_failed", "returning"];

/* How far along. A courier's late message can't pull a parcel back (an admin's can). */
export const RANK = Object.freeze({ pending: 0, booked: 1, packed: 2, shipped: 3, in_transit: 4, out_for_delivery: 5, delivery_failed: 5, returning: 6, delivered: 9, returned: 9, lost: 9, cancelled: 9 });

/* What the buyer reads. Several inside states look the same from outside. */
export const BUYER_LABEL = Object.freeze({
  awaiting_address: "Add your delivery address",
  confirmed: "Order confirmed",
  processing: "Getting your kit ready",
  packed: "Packed",
  shipped: "Shipped",
  in_transit: "On the way",
  out_for_delivery: "Out for delivery",
  delivery_failed: "Delivery attempt missed",
  delivered: "Delivered",
  returning: "Coming back to us",
  returned: "Came back to us",
  lost: "Delayed: we're sorting it out",
  on_hold: "On hold",
  cancelled: "Cancelled",
});

/* The five steps of the buyer's progress bar. */
export const PROGRESS = ["confirmed", "packed", "shipped", "out_for_delivery", "delivered"];

export const STATES = [
  "Andaman and Nicobar Islands", "Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chandigarh", "Chhattisgarh",
  "Dadra and Nagar Haveli and Daman and Diu", "Delhi", "Goa", "Gujarat", "Haryana", "Himachal Pradesh", "Jammu and Kashmir", "Jharkhand",
  "Karnataka", "Kerala", "Ladakh", "Lakshadweep", "Madhya Pradesh", "Maharashtra", "Manipur", "Meghalaya", "Mizoram", "Nagaland", "Odisha",
  "Puducherry", "Punjab", "Rajasthan", "Sikkim", "Tamil Nadu", "Telangana", "Tripura", "Uttar Pradesh", "Uttarakhand", "West Bengal",
];

/* Never shown to a buyer, whatever a courier sends. */
export const HIDDEN_WORDS = /shiprocket|kartrocket|\bsr[-_ ]?\d+/gi;

export const DEFAULT_DELIVERY = Object.freeze({
  mode: "digital",
  shippingPaise: 0, // flat delivery charge added to physical orders (0 = free)
  freeAbovePaise: 0, // delivery is free when the order (after the offer) reaches this (0 = never)
  includePdf: true, // a physical order also keeps its PDF downloads
  autoBook: false, // true: once the address is confirmed, book the courier by itself
  pickupLocation: "", // the Shiprocket pickup place; empty = SHIPROCKET_PICKUP_LOCATION
  pickupPincode: "", // where parcels leave from, for the buyer's delivery-time check; empty = the pickup place's own pincode from Shiprocket
  package: { weightKg: 0.5, lengthCm: 30, breadthCm: 22, heightCm: 3 },
  emailBuyer: true, // send the status emails
  remindAfterHours: 24, // remind a buyer who has not sent an address (0 = never)
});

export const MAX_EVENTS = 200;
export const MAX_SHIPMENTS = 6;
export const MAX_NOTES = 50;

/** A tracking link a buyer may see: https, and not one that names the booking platform. */
export const publicUrl = (url) => (/^https:\/\//i.test(String(url || "")) && !/shiprocket|kartrocket/i.test(String(url)) ? String(url).slice(0, 500) : "");
