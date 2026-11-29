/*
  An order has one refund being worked on at a time (`refund`), so the careful never-pay-twice steps in
  cancellation.js stay exactly as they are. Money owed from a later cancellation or return:
    refund not sent yet      added to it
    refund finished          it moves to `refundHistory`, and a new one starts
    refund on its way        waits in `refundQueuedPaise`, and starts when that one finishes
  Returns the database changes: { set, inc, push }.
*/
export const refundChange = (order, amount, full, now) => {
  const slot = order.refund?.status ? order.refund.toObject?.() || order.refund : null;
  const fresh = (value) => ({ status: value ? "requested" : "not_required", amountPaise: value, requestedAt: now, attempt: slot?.attempt || 0 });
  if (!amount) return full && !slot ? { set: { refund: fresh(0) } } : { set: {} };
  if (!slot || slot.status === "not_required") return { set: { refund: fresh(amount) } };
  if (slot.status === "requested" && !slot.refundId) return { set: { "refund.amountPaise": slot.amountPaise + amount, "refund.requestedAt": now } };
  if (slot.status === "refunded") {
    return { set: { refund: fresh(amount) }, inc: { refundedBeforePaise: slot.amountPaise }, push: { refundHistory: slot } };
  }
  return { set: {}, inc: { refundQueuedPaise: amount } };
};

/* "Only if the refund is still what we read": part of every write that uses refundChange. */
export const sameRefund = (order) => ({
  refundQueuedPaise: order.refundQueuedPaise || 0,
  "refund.status": order.refund?.status ?? null,
  "refund.amountPaise": order.refund?.amountPaise ?? null,
});
