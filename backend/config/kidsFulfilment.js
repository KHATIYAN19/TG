/*
  PARCELS. One order can be sent as several parcels, each from its own place:
    supplier    ordered by hand from a reselling site (e.g. Meesho); staff type the updates
    shiprocket  booked through the Shiprocket API; the courier's updates arrive by themselves
    own         sent with any other courier; staff type the updates
  Buyers never learn which of these a parcel is. See backend/KIDS_FULFILMENT.md.
*/
export const PARCEL_SOURCES = ["supplier", "shiprocket", "own"];
export const SUPPLIER_PLATFORMS = ["meesho", "other"];

export const PARCEL_STATUSES = [
  "pending", // made here, nothing ordered or booked yet
  "ordered", // ordered from the supplier, or booked with the courier
  "packed", // waiting for the courier to collect it
  "shipped",
  "in_transit",
  "out_for_delivery",
  "delivery_failed",
  "delivered",
  "returning",
  "returned",
  "lost",
  "cancelled",
];

/* How far along. Courier updates can't pull a parcel that has left back to "packed". */
export const PARCEL_RANK = Object.freeze({
  pending: 0, ordered: 1, packed: 2, shipped: 3, in_transit: 4, out_for_delivery: 5, delivery_failed: 5, returning: 6, delivered: 9, returned: 9, lost: 9, cancelled: 9,
});
export const LEFT_STATUSES = ["shipped", "in_transit", "out_for_delivery", "delivery_failed", "delivered", "returning"];
/* A dead parcel no longer carries its items, so they can go in a new one. */
export const DEAD_STATUSES = ["cancelled", "returned", "lost"];
export const LIVE_STATUSES = PARCEL_STATUSES.filter((s) => !DEAD_STATUSES.includes(s));

export const STATUS_LABEL = Object.freeze({
  pending: "Not ordered yet", ordered: "Ordered / booked", packed: "Packed", shipped: "Shipped", in_transit: "In transit",
  out_for_delivery: "Out for delivery", delivery_failed: "Delivery attempt failed", delivered: "Delivered",
  returning: "Returning to sender", returned: "Returned to sender", lost: "Lost or damaged", cancelled: "Cancelled",
});

/* What a buyer is told. Several internal states look the same from outside. */
export const BUYER_STATUS = Object.freeze({
  pending: ["preparing", "Preparing your parcel"], ordered: ["preparing", "Preparing your parcel"], packed: ["packed", "Packed"],
  shipped: ["shipped", "Shipped"], in_transit: ["in_transit", "On the way"], out_for_delivery: ["out_for_delivery", "Out for delivery"],
  delivery_failed: ["delivery_failed", "Delivery attempt missed"], delivered: ["delivered", "Delivered"],
  returning: ["returning", "Coming back to us"], returned: ["returned", "Came back to us"], lost: ["delayed", "Delayed: we're sorting it out"],
});

export const PARTNERS = ["Delivery partner", "Delhivery", "Xpressbees", "Shadowfax", "Ecom Express", "Blue Dart", "DTDC", "Ekart", "India Post", "Amazon Shipping"];

/* Never shown to a buyer, whatever staff type or a courier sends. Staff can add more in Settings. */
export const ALWAYS_HIDDEN = ["meesho", "valmo", "shiprocket", "kartrocket"];

export const MAX_PARCELS = 30;
export const MAX_EVENTS = 150;
