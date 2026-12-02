import KidsOrder from "../../models/kids/KidsOrder.js";
import { kidsFrontendUrl } from "../../config/kids.js";
import { capiEnabled, isMetaAttributed, phoneDigits, sendPurchaseEvent } from "../metaCapi.js";

/*
  KIDS STORE: server side Meta Purchase, sent when settleOrder marks an order paid (every gateway, webhook included).
  Same idea as books (services/books/metaPurchase.js): uses the attribution, IP and browser saved on the order at checkout, and
  the same event_id as the browser pixel (`purchase_<orderId>`, kids-client/src/lib/metaPixel.js), so Meta counts the sale once.
  Only Meta-ad sales are sent. Free orders and gateway test payments never are.
  KIDS_META_PIXEL_ID sets the kids store's own pixel; without it the shared META_PIXEL_ID is used.
*/
export const sendKidsPurchase = async (order) => {
  try {
    if (!capiEnabled() || !order || order.metaPurchaseSentAt || order.status !== "paid" || order.payment?.mode === "test") return false;
    if (!(order.amountPaise > 0) || !isMetaAttributed(order.attribution)) return false;

    // same ids the browser sends: the bundle's own slug, else every book / product in the order
    const ids = order.bundle?.slug ? [order.bundle.slug] : order.items.map((i) => i.slug).filter(Boolean);
    const landing = order.attribution?.landingPath;
    const front = kidsFrontendUrl() || "";
    const sent = await sendPurchaseEvent({
      pixelId: process.env.KIDS_META_PIXEL_ID || undefined,
      eventId: `purchase_${order.orderId}`,
      value: Number(order.amountPaise) / 100,
      currency: order.currency || "INR",
      contentIds: ids,
      contentName: (order.bundle?.title || order.items.map((i) => i.title).join(" + ")).slice(0, 200),
      paidAt: order.payment?.paidAt,
      attribution: order.attribution,
      ip: order.ipAddress,
      userAgent: order.userAgent,
      url: `${front}${landing && landing.startsWith("/") ? landing : "/"}`,
      user: { email: order.customer?.email, phone: phoneDigits(order.customer?.phone, order.customer?.countryCode), name: order.customer?.name, externalId: order.customer?.email },
    });
    if (sent) await KidsOrder.updateOne({ _id: order._id }, { $set: { metaPurchaseSentAt: new Date() } });
    return sent;
  } catch (e) {
    console.error(`[kids] Meta CAPI Purchase error for order ${order?.orderId}:`, e?.message || e);
    return false;
  }
};
