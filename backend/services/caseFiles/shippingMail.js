/*
  THE DELIVERY EMAILS of a physical case order, in the same look as the order email (orderMail.js).
    payment          paid: "add your address to confirm the order" (the mail sent straight after the payment)
    address_reminder the buyer hasn't sent an address yet
    confirmed        address received, order confirmed
    shipped / out_for_delivery / delivered / delivery_failed / returning / returned / delayed   courier updates
    replacement      a replacement is being sent
    update           a message from the admin
  Every one ends with the same policy: no cancellation, no refund, replacement only for a wrong item (with an unboxing video).
*/
import { esc } from "../mail/templates.js";
import { itemsOf } from "../../models/caseFiles/CaseOrder.js";
import { MAIL_STYLE, CASES_FROM, CASES_REPLY_TO } from "./orderMail.js";
import { deliverCaseMail, openMailLog } from "./mailService.js";
import { publicUrl } from "../../config/caseShipping.js";
import { clog } from "./logger.js";

const { C, HEAD, TYPE, BODY, FONT_LINK, rupees, siteUrl, logoUrl, supportMail, when } = MAIL_STYLE;

export const MAIL_FOR_STATUS = { shipped: "shipped", out_for_delivery: "out_for_delivery", delivered: "delivered", delivery_failed: "delivery_failed", returning: "returning", returned: "returned", lost: "delayed" };

export const POLICY = "No cancellations and no refunds. If the item you receive is wrong or damaged, we send a replacement: reply to this email with a video of you opening the parcel (an unboxing video) and your order ID.";

const replacementMail = (order) => `mailto:${supportMail()}?subject=${encodeURIComponent(`Replacement: order ${order.orderId}`)}&body=${encodeURIComponent(`Order ID: ${order.orderId}\n\nWhat is wrong with the item:\n\n(Please attach the unboxing video.)`)}`;

const addressLines = (a = {}) => [a.name, a.line1, a.line2, a.landmark && `Near ${a.landmark}`, [a.city, a.state].filter(Boolean).join(", "), a.pincode && `PIN ${a.pincode}`, a.phone && `Mobile ${a.phone}`].filter(Boolean);

/* kind -> the words and the button */
const copy = ({ kind, order, shipment, note, links }) => {
  const first = String(order.buyer?.name || "").trim().split(/\s+/)[0] || "detective";
  const courier = shipment?.courierName || "our delivery partner";
  const awb = shipment?.awb;
  const eta = shipment?.etd ? new Date(shipment.etd).toLocaleDateString("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" }) : "";
  const pdf = order.delivery?.includePdf !== false;
  const track = { label: "Track my order", url: publicUrl(shipment?.trackingUrl) || links.track };
  const table = {
    payment: {
      subject: "Payment received: add your address to confirm your order | Target Trek Cases",
      tag: "Payment received", pre: "One last step: tell us where to send your case kit.",
      heading: `Thank you, ${first}! One last step`,
      intro: `Your payment of <b>${esc(rupees(order.amountPaise))}</b> is received. Now tell us where to send your case kit. Your order is <b>confirmed</b> as soon as you add your address.`,
      text: `Your payment of ${rupees(order.amountPaise)} is received. Add your delivery address to confirm your order.`,
      cta: { label: "Add address & confirm order", url: links.address }, steps: true, showItems: true, showReceipt: true,
      after: pdf ? "Your PDF files are ready on the same page, so you can start reading while the kit is on its way." : "",
    },
    address_reminder: {
      subject: "Your case kit is waiting for an address | Target Trek Cases",
      tag: "Reminder", pre: "We can't ship until you add your address.", heading: `${first}, where should we send it?`,
      intro: "You paid for your case kit, but we don't have a delivery address yet, so we can't ship it. It takes a minute.",
      text: "We don't have your delivery address yet, so we can't ship your order.",
      cta: { label: "Add address & confirm order", url: links.address }, showItems: true,
    },
    confirmed: {
      subject: `Order confirmed: ${order.orderId} | Target Trek Cases`,
      tag: "Order confirmed", pre: "We have your address. Packing starts soon.", heading: `Order confirmed, ${first}`,
      intro: "We have your address and your order is confirmed. We'll pack it and email you the tracking details the moment it ships.",
      text: "Your order is confirmed. We will email you the tracking details when it ships.",
      cta: { label: "Check order details", url: links.track }, showItems: true, showAddress: true, showReceipt: true,
    },
    shipped: {
      subject: `Your case kit has shipped | Target Trek Cases`,
      tag: "Shipped", pre: "Your parcel is on its way.", heading: "It's on its way!",
      intro: `Your case kit has been handed to <b>${esc(courier)}</b>.${eta ? ` Expected by <b>${esc(eta)}</b>.` : ""}`,
      text: `Your case kit has shipped with ${courier}${awb ? `, tracking number ${awb}` : ""}${eta ? `, expected by ${eta}` : ""}.`,
      cta: track, showTracking: true, showAddress: true,
    },
    out_for_delivery: {
      subject: "Out for delivery today | Target Trek Cases", tag: "Out for delivery", pre: "Keep your phone close.",
      heading: "Arriving today", intro: "Your case kit is out for delivery. Please keep your phone nearby: the delivery partner may call you.",
      text: "Your case kit is out for delivery today. Keep your phone nearby.", cta: track, showTracking: true,
    },
    delivered: {
      subject: "Delivered: your case kit has arrived | Target Trek Cases", tag: "Delivered", pre: "Open it, investigate, and tell us who did it.",
      heading: `Delivered, ${first}!`, intro: "Your case kit has arrived. Time to open the file and find the culprit.",
      text: "Your case kit has been delivered. Enjoy!", cta: { label: "Tell us how it went", url: `${siteUrl()}/cases/reviews` }, showReplacement: true,
    },
    delivery_failed: {
      subject: "We couldn't deliver your parcel | Target Trek Cases", tag: "Delivery missed", pre: "The delivery partner will try again.",
      heading: "We missed you", intro: "The delivery partner couldn't hand over your parcel. They usually try again the next working day. Please keep your phone on and check that the address below is right. If it isn't, reply to this email and we'll fix it.",
      text: "The delivery partner couldn't deliver your parcel. They will try again. Reply to this email if the address needs a fix.", cta: track, showTracking: true, showAddress: true,
    },
    returning: {
      subject: "Your parcel is coming back to us | Target Trek Cases", tag: "Coming back", pre: "We'll sort it out with you.",
      heading: "Your parcel is on its way back", intro: "The delivery partner couldn't deliver it, so it is returning to us. Reply to this email and we'll arrange to send it again.",
      text: "Your parcel is returning to us. Reply to this email and we'll arrange to send it again.", cta: { label: "Check order details", url: links.track }, showAddress: true,
    },
    returned: {
      subject: "Your parcel came back to us | Target Trek Cases", tag: "Returned", pre: "Reply and we'll send it again.",
      heading: "Your parcel is back with us", intro: "It couldn't be delivered and has reached us. Reply to this email with the right address or time and we'll send it again.",
      text: "Your parcel is back with us. Reply to this email and we will send it again.", cta: { label: "Check order details", url: links.track },
    },
    delayed: {
      subject: "A delay with your parcel | Target Trek Cases", tag: "Delayed", pre: "We're on it.", heading: "Your parcel is delayed",
      intro: "Your parcel hasn't moved as it should. We're sorting it out with the delivery partner and will update you. You don't need to do anything.",
      text: "Your parcel is delayed. We're sorting it out and will update you.", cta: { label: "Check order details", url: links.track },
    },
    replacement: {
      subject: "Your replacement is on its way | Target Trek Cases", tag: "Replacement", pre: "We're sending a new one.",
      heading: "A replacement is coming", intro: `We're sending you a replacement${shipment?.reason ? ` (${esc(shipment.reason)})` : ""}. We'll email the tracking details when it ships.`,
      text: "We are sending you a replacement. We will email the tracking details when it ships.", cta: { label: "Check order details", url: links.track }, showAddress: true,
    },
    update: {
      subject: `An update on your order ${order.orderId} | Target Trek Cases`, tag: "Order update", pre: "A message about your order.",
      heading: "An update on your order", intro: "", text: "", cta: { label: "Check order details", url: links.track },
    },
  };
  const c = table[kind] || table.update;
  return { ...c, note: note ? String(note).trim() : "" };
};

const block = (inner) => `<tr><td style="padding:12px 20px 0">${inner}</td></tr>`;
const label = (t) => `<div style="font-family:${TYPE};font-size:12px;letter-spacing:2px;text-transform:uppercase;color:${C.red};padding-bottom:6px">${esc(t)}</div>`;

export const shippingEmail = ({ order, kind, links, shipment, note = "" }) => {
  const c = copy({ kind, order, shipment, note, links });
  const items = itemsOf(order);
  const d = order.delivery || {};
  const site = siteUrl();

  const itemsHtml = c.showItems
    ? block(`${label("Your order")}<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${items.map((i) => `<tr><td style="padding:5px 0;border-bottom:1px dashed ${C.line};font-family:${BODY};font-size:14px;color:${C.ink}"><b>${esc(i.title)}</b>${i.caseNumber ? ` <span style="font-family:${TYPE};font-size:11px;color:${C.kraft}">${esc(i.caseNumber)}</span>` : ""}</td><td align="right" style="padding:5px 0;border-bottom:1px dashed ${C.line};font-family:${BODY};font-size:14px;color:${C.ink};white-space:nowrap">${i.pricePaise ? esc(rupees(i.pricePaise)) : ""}</td></tr>`).join("")}</table>`)
    : "";

  const receiptHtml = c.showReceipt
    ? block(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${[
        order.discountPaise ? ["Offer discount", `−${rupees(order.discountPaise)}`] : null,
        d.shippingPaise ? ["Delivery", rupees(d.shippingPaise)] : ["Delivery", "Free"],
        ["Total paid", rupees(order.amountPaise)],
        ["Order ID", order.orderId],
        ["Paid on", when(order.paidAt || order.createdAt)],
      ].filter(Boolean).map(([k, v]) => `<tr><td style="padding:3px 0;font-family:${BODY};font-size:13px;color:${C.muted};width:120px">${esc(k)}</td><td style="padding:3px 0;font-family:${BODY};font-size:13px;font-weight:600;color:${C.ink};word-break:break-all">${esc(v)}</td></tr>`).join("")}</table>`)
    : "";

  const addrHtml = c.showAddress && d.address?.pincode
    ? block(`${label("Delivering to")}<div style="padding:10px 14px;border:1px solid ${C.line};border-radius:8px;background:${C.paper};font-family:${BODY};font-size:14px;line-height:21px;color:${C.ink}">${addressLines(d.address).map(esc).join("<br>")}</div>`)
    : "";

  const trackHtml = c.showTracking && shipment
    ? block(`${label("Tracking")}<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${[
        shipment.courierName ? ["Delivery partner", shipment.courierName] : null,
        shipment.awb ? ["Tracking number", shipment.awb] : null,
        shipment.etd ? ["Expected by", new Date(shipment.etd).toLocaleDateString("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" })] : null,
      ].filter(Boolean).map(([k, v]) => `<tr><td style="padding:3px 0;font-family:${BODY};font-size:13px;color:${C.muted};width:130px">${esc(k)}</td><td style="padding:3px 0;font-family:${BODY};font-size:13px;font-weight:600;color:${C.ink}">${esc(v)}</td></tr>`).join("")}</table>`)
    : "";

  const stepsHtml = c.steps
    ? block(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>${[["1", "Add your address", "Takes a minute. This confirms your order."], ["2", "We pack and ship", "You get an email with the tracking details."], ["3", "Track it here", "Follow it live, any time."]].map(([n, h, t]) => `<td width="33%" valign="top" style="padding:4px 6px 4px 0"><div style="font-family:${HEAD};font-size:24px;line-height:26px;font-weight:700;color:${C.red}">${n}</div><div style="font-family:${HEAD};font-size:14px;font-weight:700;text-transform:uppercase;color:${C.ink}">${esc(h)}</div><div style="font-family:${BODY};font-size:12px;line-height:17px;color:${C.muted}">${esc(t)}</div></td>`).join("")}</tr></table>`)
    : "";

  const noteHtml = c.note ? block(`<p style="margin:0;padding:10px 12px;border-left:4px solid ${C.kraft};background:${C.paper};font-family:${BODY};font-size:14px;line-height:22px;color:${C.ink}">${esc(c.note).replace(/\n/g, "<br>")}</p>`) : "";
  const afterHtml = c.after ? block(`<p style="margin:0;font-family:${BODY};font-size:13px;line-height:20px;color:${C.muted}">${esc(c.after)}</p>`) : "";
  const replaceHtml = c.showReplacement
    ? block(`<div style="padding:12px 14px;border:1px solid ${C.line};border-radius:8px;background:#fff9ea;font-family:${BODY};font-size:13px;line-height:20px;color:${C.ink}"><b>Something wrong with the item?</b> Reply with a video of you opening the parcel and we'll send a replacement. <a href="${esc(replacementMail(order))}" style="color:${C.redDark};font-weight:700">Email us the video</a></div>`)
    : "";

  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light only">
<title>${esc(c.subject)}</title><link href="${FONT_LINK}" rel="stylesheet">
<style>@media only screen and (max-width:520px){.px{padding-left:10px!important;padding-right:10px!important}}</style></head>
<body style="margin:0;padding:0;background:${C.paper};-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(c.pre)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.paper}"><tr><td align="center" style="padding:14px 8px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px">
  <tr><td class="px" style="padding:6px 14px 14px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
    <td valign="middle" width="54"><a href="${esc(site)}/cases"><img src="${esc(logoUrl())}" width="44" height="44" alt="Target Trek Cases" style="display:block;border:0;border-radius:10px"></a></td>
    <td valign="middle"><div style="font-family:${HEAD};font-size:19px;line-height:20px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;color:${C.ink}">Target Trek</div><div style="margin-top:3px;font-family:${TYPE};font-size:11px;letter-spacing:4px;text-transform:uppercase;color:${C.red}">Cases</div></td>
    <td valign="middle" align="right" style="font-family:${TYPE};font-size:11px;letter-spacing:2px;text-transform:uppercase;color:${C.kraft}">${esc(c.tag)}</td></tr></table></td></tr>
  <tr><td class="px" style="padding:0 6px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.card};border:1px solid ${C.line};border-radius:10px;border-top:5px solid ${C.red}">
    <tr><td style="padding:22px 20px 6px"><h1 style="margin:0 0 8px;font-family:${HEAD};font-size:28px;line-height:32px;font-weight:700;text-transform:uppercase;letter-spacing:.4px;color:${C.ink}">${esc(c.heading)}</h1>
      ${c.intro ? `<p style="margin:0;font-family:${BODY};font-size:15px;line-height:24px;color:${C.ink}">${c.intro}</p>` : ""}</td></tr>
    ${noteHtml}${itemsHtml}${stepsHtml}${trackHtml}${addrHtml}${receiptHtml}
    <tr><td align="center" style="padding:20px 20px 8px"><a href="${esc(c.cta.url)}" style="display:inline-block;padding:15px 30px;background:${C.red};background-image:linear-gradient(180deg,#dc3c36,${C.red} 55%,#a3221e);border:1.5px solid ${C.red};border-radius:12px;font-family:${BODY};font-size:16px;font-weight:700;color:#ffffff;text-decoration:none">${esc(c.cta.label)}</a>
      <div style="margin-top:8px;font-family:${BODY};font-size:12px;color:${C.muted}">Button not working? <a href="${esc(c.cta.url)}" style="color:${C.redDark};word-break:break-all">Open this link</a></div></td></tr>
    ${afterHtml}${replaceHtml}
    <tr><td style="padding:14px 20px 22px"><div style="padding:12px 14px;border-left:4px solid ${C.red};background:${C.paper};font-family:${TYPE};font-size:12px;line-height:19px;color:${C.ink}">${esc(POLICY)}</div></td></tr>
  </table></td></tr>
  <tr><td class="px" style="padding:14px 14px 4px;text-align:center"><div style="font-family:${BODY};font-size:13px;line-height:20px;color:${C.muted}">Questions? Reply to this email or write to <a href="mailto:${esc(supportMail())}" style="color:${C.redDark};font-weight:700">${esc(supportMail())}</a><br>You can also <a href="${esc(links.track)}" style="color:${C.redDark};font-weight:700">check your order details</a> any time with your order ID and email or mobile number.</div>
    <div style="margin-top:10px;font-family:${TYPE};font-size:11px;letter-spacing:3px;text-transform:uppercase;color:${C.kraft}">Target Trek Cases &middot; <a href="${esc(site)}/cases" style="color:${C.kraft}">targettrek.in/cases</a></div></td></tr>
</table></td></tr></table></body></html>`;

  const text = [
    `Hi ${order.buyer?.name || "there"},`, "",
    c.text || "", c.note ? `\n${c.note}` : "",
    ...(c.showItems ? ["", ...items.map((i) => `- ${i.title}`)] : []),
    ...(c.showTracking && shipment ? ["", shipment.courierName && `Delivery partner: ${shipment.courierName}`, shipment.awb && `Tracking number: ${shipment.awb}`].filter(Boolean) : []),
    ...(c.showAddress && d.address?.pincode ? ["", "Delivering to:", ...addressLines(d.address)] : []),
    "", `${c.cta.label}: ${c.cta.url}`, "", POLICY, "", `Order ID: ${order.orderId}`, `Need help? ${supportMail()}`,
  ].filter((l, i, a) => l !== undefined && l !== false && !(l === "" && a[i - 1] === "")).join("\n");

  return { subject: c.subject, html, text };
};

/** Builds and sends one delivery email, and writes it to the mail log. Throws when no mail service accepted it. */
export const sendShippingMail = async ({ order, kind, link, addressLink, trackLink, shipment, note = "", by = "", to }) => {
  const mail = shippingEmail({ order, kind, shipment, note, links: { order: link, address: addressLink, track: trackLink } });
  const recipient = to || order.buyer.email;
  const log = await openMailLog({ orderId: order.orderId, kind: `delivery_${kind}`, by, to: recipient, subject: mail.subject, cases: itemsOf(order).map((i) => i.title), attached: [], skipped: "" });
  const info = await deliverCaseMail({ mail: { to: recipient, subject: mail.subject, text: mail.text, html: mail.html, options: { from: CASES_FROM, replyTo: CASES_REPLY_TO } }, log, context: { orderId: order.orderId, kind: `delivery_${kind}` } });
  clog.info("delivery_mail_sent", { orderId: order.orderId, kind, provider: info?.provider });
  return { provider: info?.provider || "", messageId: info.messageId, tries: info.tries, attached: [], skipped: "", titles: itemsOf(order).map((i) => i.title), to: recipient, logId: log?._id };
};
