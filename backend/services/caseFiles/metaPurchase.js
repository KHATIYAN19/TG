import CaseOrder, { itemsOf } from "../../models/caseFiles/CaseOrder.js";
import { FRONTEND_URL } from "../../config/urls.js";
import { capiEnabled, isMetaAttributed, phoneDigits, sendPurchaseEvent } from "../metaCapi.js";

/*
  CASE FILES: server side Meta Purchase, sent when an order is marked PAID (every gateway, webhook included).
  Same idea as books (services/books/metaPurchase.js): uses the attribution saved on the order at checkout and the same
  event_id as the browser pixel (`purchase_<orderId>`, CaseOrderPage), so Meta counts the sale once.
  Only Meta-ad sales are sent (?aff=meta, fbclid, or paid utm). Gifts and test payments are never sent.
*/
export const sendCasePurchase = async (order) => {
  try {
    if (!capiEnabled() || !order || order.metaPurchaseSentAt || order.gateway === "manual" || order.mode === "test") return false;
    if (!isMetaAttributed(order.attribution)) return false;

    const items = itemsOf(order);
    const landing = order.attribution?.landingPath;
    const sent = await sendPurchaseEvent({
      eventId: `purchase_${order.orderId}`,
      value: Number(order.amountPaise) / 100,
      currency: order.currency || "INR",
      contentIds: items.map((i) => i.slug).filter(Boolean),
      contentName: items.map((i) => i.title).join(" + ").slice(0, 200),
      paidAt: order.paidAt,
      attribution: order.attribution,
      ip: order.ipAddress,
      userAgent: order.userAgent,
      url: `${FRONTEND_URL}${landing && landing.startsWith("/") ? landing : "/cases"}`,
      user: { email: order.buyer?.email, phone: phoneDigits(order.buyer?.phone), name: order.buyer?.name, externalId: order.buyer?.email },
    });
    if (sent) await CaseOrder.updateOne({ _id: order._id }, { $set: { metaPurchaseSentAt: new Date() } });
    return sent;
  } catch (e) {
    console.error(`[case-files] Meta CAPI Purchase error for order ${order?.orderId}:`, e?.message || e);
    return false;
  }
};
