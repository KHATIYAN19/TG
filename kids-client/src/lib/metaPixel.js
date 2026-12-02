/*
  META PIXEL (kids store). Off unless VITE_META_PIXEL_ID is set, so it is safe to ship before the pixel exists.

  Events: PageView, ViewContent, AddToCart, InitiateCheckout, Purchase.
  content_ids are always the item's SLUG (a book, a printable, a product or a bundle), the same ids the server sends.
  Purchase uses event id `purchase_<orderId>`, the same as the server's Conversions API send
  (backend/services/kids/metaPurchase.js), so Meta counts each sale once. Never throws: tracking must not break a page.
*/
import { campaignParams } from "./attribution.js";

const PIXEL_ID = String(import.meta.env.VITE_META_PIXEL_ID || "").trim();
const SENT = "kids.pixel.purchases";

let ready = false;
const start = () => {
  if (ready || !PIXEL_ID || typeof window === "undefined") return;
  ready = true;
  /* eslint-disable */
  !function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');
  /* eslint-enable */
  window.fbq("init", PIXEL_ID);
};

const fire = (kind, name, data, options) => {
  try {
    if (!PIXEL_ID) return;
    start();
    window.fbq(kind, name, data, options);
  } catch { /* tracking must never break the page */ }
};

const num = (v) => Math.round(Number(v) * 100) / 100;
// value is optional (an AddToCart tap may not know the price); Meta still counts the event
const valued = (value, currency) => (Number.isFinite(Number(value)) && value !== null && value !== undefined && value !== "" ? { value: num(value), currency } : {});
const body = ({ ids, title, value, currency = "INR" }) => ({
  content_ids: ids, content_type: "product", ...(title && { content_name: title }),
  ...valued(value, currency),
  contents: ids.map((id) => ({ id, quantity: 1 })),
  ...campaignParams(),
});

export const initMetaPixel = () => start();
export const trackPageView = () => fire("track", "PageView");

/* item: { id (slug), title, price (rupees) } */
export const trackViewContent = ({ id, title, price }) => {
  if (id) fire("track", "ViewContent", body({ ids: [id], title, value: price }));
};
export const trackAddToCart = ({ id, title, price }) => {
  if (id) fire("track", "AddToCart", body({ ids: [id], title, value: price }));
};
/* ids: slugs of everything being bought; value in rupees */
export const trackInitiateCheckout = ({ ids, title, value }) => {
  if (ids?.length) fire("track", "InitiateCheckout", { ...body({ ids, title, value }), num_items: ids.length });
};

/* Called with the order the server confirmed as paid (order.track says if it came from a Meta ad). Once per order. */
export const trackPurchase = (order) => {
  try {
    const t = order?.track;
    if (!PIXEL_ID || !t || t.platform !== "meta" || t.consent === false || !(order.amountPaise > 0)) return;
    const done = JSON.parse(localStorage.getItem(SENT) || "[]");
    if (done.includes(order.orderId)) return;
    const ids = order.isBundle && order.bundleSlug ? [order.bundleSlug] : order.items.map((i) => i.bookSlug).filter(Boolean);
    const data = {
      content_ids: ids, content_type: "product", content_name: order.title,
      value: num(order.amountPaise / 100), currency: order.currency || "INR",
      contents: ids.map((id) => ({ id, quantity: 1 })), num_items: ids.length || 1,
      ...(t.campaignId && { campaign_id: t.campaignId }), ...(t.adsetId && { adset_id: t.adsetId }), ...(t.adId && { ad_id: t.adId }),
      ...(t.utmCampaign && { utm_campaign: t.utmCampaign }),
    };
    fire("track", "Purchase", data, { eventID: `purchase_${order.orderId}` });
    localStorage.setItem(SENT, JSON.stringify([...done, order.orderId].slice(-50)));
  } catch { /* tracking must never break the page */ }
};
