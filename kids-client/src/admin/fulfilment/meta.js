/* Words, colours and next steps for parcels. Admin only: buyers never see where a parcel comes from. */
export const SOURCE = {
  supplier: ["Supplier order", "purple"],
  shiprocket: ["Shiprocket", "accent"],
  own: ["Own courier", "gray"],
};
export const PLATFORM = { meesho: "Meesho", other: "Other supplier" };
export const sourceName = (p) => (p.source === "supplier" ? PLATFORM[p.supplier?.platform] || "Supplier order" : SOURCE[p.source][0]);

export const STATUS = {
  pending: ["Not ordered yet", "amber"], ordered: ["Ordered / booked", "purple"], packed: ["Packed", "blue"], shipped: ["Shipped", "blue"],
  in_transit: ["In transit", "blue"], out_for_delivery: ["Out for delivery", "accent"], delivery_failed: ["Delivery failed", "red"],
  delivered: ["Delivered", "green"], returning: ["Returning", "red"], returned: ["Returned", "red"], lost: ["Lost or damaged", "red"], cancelled: ["Cancelled", "gray"],
};
export const FINISHED = ["delivered", "cancelled", "returned", "lost"];

/* The usual next step for a parcel updated by hand. */
export const NEXT = {
  pending: ["ordered", "Mark ordered"], ordered: ["shipped", "Mark shipped"], packed: ["shipped", "Mark shipped"],
  shipped: ["out_for_delivery", "Mark out for delivery"], in_transit: ["out_for_delivery", "Mark out for delivery"],
  out_for_delivery: ["delivered", "Mark delivered"], delivery_failed: ["out_for_delivery", "Out for delivery again"], returning: ["returned", "Mark returned"],
};

export const TODO_TITLE = {
  cancel_supplier: "Cancel with the supplier", cancel_courier: "Courier booking still to cancel", change_quantity: "Change the booked quantity",
  recall: "Get this parcel back", address_changed: "Address changed", check_booking: "Check the booking", delivery_failed: "Delivery failed",
  returning: "Parcel coming back", returned: "Parcel returned", lost: "Lost or damaged", courier_cancelled: "Courier cancelled it",
  pickup_problem: "Pickup problem", partial: "Part delivery",
};

export const addressText = (a) =>
  a ? [a.fullName, a.phone, a.altPhone, a.line1, a.line2, a.landmark && `Near ${a.landmark}`, `${a.city}, ${a.state} - ${a.pincode}`].filter(Boolean).join("\n") : "";
