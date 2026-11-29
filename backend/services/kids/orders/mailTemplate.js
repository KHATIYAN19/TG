import { KIDS, kidsFrontendUrl } from "../../../config/kids.js";
import { esc } from "../../mail/templates.js";
import { emailHeader } from "../brandMail.js";
import { activeQuantity, itemsTitle } from "./itemRef.js";
import { orderKey } from "./orderKey.js";

const rupees = (paise) => (paise ? `Rs ${(paise / 100).toLocaleString("en-IN", { minimumFractionDigits: paise % 100 ? 2 : 0 })}` : "Free");

const frame = (heading, inner) => `<!doctype html><html><body style="margin:0;padding:24px 12px;background:#fff8ee;font-family:Arial,Helvetica,sans-serif;color:#231f4e;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #f1e2cc;border-radius:14px;"><tr><td style="padding:26px 22px;">
${emailHeader()}
<h1 style="margin:0 0 16px;font-size:21px;line-height:28px;">${esc(heading)}</h1>
${inner}
</td></tr></table></body></html>`;

const para = (t) => (t ? `<p style="margin:0 0 14px;font-size:15px;line-height:23px;">${esc(t)}</p>` : "");

const table = (rows) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 16px;background:#fff3df;border-radius:10px;">${rows
  .map(([k, v]) => `<tr><td style="padding:7px 14px;font-size:13px;color:#5a5680;vertical-align:top;">${esc(k)}</td><td style="padding:7px 14px;font-size:14px;font-weight:700;text-align:right;">${esc(v)}</td></tr>`)
  .join("")}</table>`;

/* A buyer without an account gets a private link to this order; the part after "#" never reaches a server log. */
const orderLink = (order) =>
  order.guest
    ? `${kidsFrontendUrl()}/payment/result?order=${encodeURIComponent(order.orderId)}#key=${orderKey(order.orderId)}`
    : `${kidsFrontendUrl()}/library`;

export const addressText = (a) =>
  [a.fullName, a.line1, a.line2, a.landmark && `Near ${a.landmark}`, `${a.city}, ${a.state} ${a.pincode}`, `Mobile ${a.phone}${a.altPhone ? `, ${a.altPhone}` : ""}`].filter(Boolean).join(", ");

/* [subject, heading, opening line, button] for a cancelled order, following the refund. */
const cancelledText = (order) => {
  const r = order.refund;
  const amount = rupees(r?.amountPaise || 0);
  if (order.cart && order.refundQueuedPaise > 0) return ["Your order was cancelled", "Your order was cancelled", "Your order has been cancelled. We'll email you as each part of your refund is sent.", "View my order"];
  if (r?.status === "refunded") return ["Your refund is complete", "Your refund is complete", `We have refunded ${amount} to the way you paid. Your bank may take a few working days to show it.`, "View my order"];
  if (r?.status === "processing") return ["Your refund has started", "Your refund has started", `Your refund of ${amount} is on its way to the way you paid. Banks usually take 5 to 7 working days.`, "View my order"];
  const next = r && r.status !== "not_required" ? `We'll refund ${amount} to the way you paid, and email you when the refund starts.` : "There is nothing to refund.";
  return ["Your order was cancelled", "Your order was cancelled", `Your order has been cancelled. ${next}`, "View my order"];
};

/* After part of a cart order is cancelled. */
const partlyCancelled = (order) => {
  const last = order.cancellations.at(-1);
  const money = last.refundPaise ? `We'll refund ${rupees(last.refundPaise)} to the way you paid, and email you when the refund starts.` : "There is nothing to refund for this.";
  return ["Items cancelled from your order", "Items cancelled", `We've cancelled the items listed below. The rest of your order carries on. ${money}`, "View my order"];
};

/* [subject, heading, opening line, button] about one refund or replacement request. */
const returnText = (r) => {
  const what = r.type === "refund" ? "refund" : "replacement";
  const note = r.messageToBuyer ? ` Message from us: ${r.messageToBuyer}` : "";
  const fee = r.fee?.status === "due" ? ` Please pay the replacement fee of ${rupees(r.fee.amountPaise)} from your order page, so we can send it.` : "";
  const paidBack = r.fee?.status === "refund_due" ? ` We'll pay back your replacement fee of ${rupees(r.fee.amountPaise)}.` : "";
  const lines = {
    requested: [`We received your ${what} request`, `We have your ${what} request. We'll check it and email you our answer.`],
    approved: [`Your ${what} request is approved`, `Your ${what} request is approved.${fee}${paidBack}${note}`],
    received: [`We received your items`, `We have received the items you sent back.${paidBack}${note}`],
    replacement_shipped: ["Your replacement is on its way", `We've sent your replacement with ${r.shipment?.courier}. Tracking number: ${r.shipment?.trackingNumber}.`],
    completed: r.type === "refund"
      ? ["Your return is complete", r.result?.refundPaise ? `We'll refund ${rupees(r.result.refundPaise)} to the way you paid, and email you when the refund starts.` : "There is nothing to refund for this return."]
      : ["Your replacement has arrived", "Your replacement is marked as delivered."],
    rejected: [`About your ${what} request`, `We couldn't accept your ${what} request.${note}${paidBack}`],
    withdrawn: [`Your ${what} request was withdrawn`, "Your request was withdrawn."],
  }[r.status];
  return [lines[0], lines[0], lines[1], "View my order"];
};

/* A printed or cart order. What the mail says follows where the order is at the moment it is sent. */
const printedEmail = ({ order, supportEmail }) => {
  const d = order.delivery || { status: "awaiting_address" };
  const link = orderLink(order);
  const first = String(order.customer.name || "there").trim().split(/\s+/)[0];
  const waiting = d.status === "awaiting_address";
  const parcel = order.cart ? "order" : "book";
  const last = order.cart ? order.cancellations?.at(-1) : null;
  const asked = order.email?.about?.startsWith("return:") ? order.returns?.find((r) => r.id === order.email.about.slice(7)) : null;
  const [subject, heading, intro, button] = asked ? returnText(asked) : order.email?.about === "items_cancelled" && last && d.status !== "cancelled" ? partlyCancelled(order) : {
    awaiting_address: ["Add your delivery address", "Payment received: one step left", `We have your payment. Add your delivery address to place the order. We can't send your ${parcel} without it.`, "Add delivery address"],
    shipped: [`Your ${parcel} is on its way`, `Your ${parcel} is on its way`, "We've handed your parcel to the courier.", "Track my order"],
    delivered: [`Your ${parcel} has arrived`, `Your ${parcel} has arrived`, `Your order is marked as delivered. We hope your child enjoys it.${order.cart ? " You can now rate each item." : ""}`, "View my order"],
    cancelled: cancelledText(order),
  }[d.status] || ["Order placed", "Your order is placed", `Thank you! We'll email you again when your ${parcel} is sent.`, "View my order"];

  const itemRows = order.cart
    ? [
        ...order.items.filter((i) => activeQuantity(i) > 0).map((i) => ["Item", `${i.title} × ${activeQuantity(i)}`]),
        ...order.items.filter((i) => i.cancelledQuantity > 0).map((i) => ["Cancelled", `${i.title} × ${i.cancelledQuantity}`]),
      ]
    : [["Book", `${order.items[0].title} (printed) × ${order.items[0].quantity}`]];
  const total = (field) => order.cancellations.reduce((t, c) => t + c[field], 0);
  const cancelRows = order.cart
    ? (order.cancellations?.length
        ? [["Cancellation fees", total("feePaise") ? rupees(total("feePaise")) : "None"], ["Total refund", total("refundPaise") ? rupees(total("refundPaise")) : "Nothing to refund"]]
        : [])
    : d.status === "cancelled" && order.cancellation
      ? [["Cancellation fee", order.cancellation.feePaise ? rupees(order.cancellation.feePaise) : "None"], ["Refund", order.cancellation.refundPaise ? rupees(order.cancellation.refundPaise) : "Nothing to refund"]]
      : [];

  const rows = [
    ["Order ID", order.orderId],
    ...itemRows,
    ...(order.cart && order.coupon?.discountPaise ? [[`Coupon ${order.coupon.code}`, `- ${rupees(order.coupon.discountPaise)}`]] : []),
    ...(order.shippingPaise ? [["Delivery charge", rupees(order.shippingPaise)]] : []),
    ["Paid", rupees(order.amountPaise)],
    ["Date", new Date(order.payment.paidAt).toLocaleDateString("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" })],
    ...cancelRows,
    ...(asked ? [["Request", `${asked.type === "refund" ? "Refund" : "Replacement"}: ${asked.lines.map((l) => `${l.title} × ${l.quantity}`).join(", ")}`]] : []),
    ...(d.address ? [["Deliver to", addressText(d.address)]] : []),
    ...(d.status === "shipped" && d.courier ? [["Courier", d.courier], ["Tracking number", d.trackingNumber]] : []),
  ];
  const tracking = d.status === "shipped" && d.trackingUrl ? d.trackingUrl : "";
  const how = order.guest
    ? `The button above is your private link: don't forward this email.${waiting ? ` You can also log in (or create an account) with ${order.customer.email}, open My orders and add the address there.` : ""}`
    : "Log in and open My orders to see this order.";
  const help = supportEmail ? `Need help? Reply to this email or write to ${supportEmail}.` : "Need help? Reply to this email with your order ID.";

  const html = frame(heading, `${para(`Hi ${first},`)}${para(intro)}
<p style="margin:0 0 20px;"><a href="${esc(link)}" style="display:inline-block;padding:13px 26px;background:#752670;color:#ffffff;text-decoration:none;border-radius:999px;font-weight:700;">${button}</a></p>
${table(rows)}${tracking ? `<p style="margin:0 0 14px;font-size:15px;"><a href="${esc(tracking)}">Courier tracking page</a></p>` : ""}${para(how)}${para(help)}`);
  const text = [`Hi ${first},`, intro, `${button}: ${link}`, rows.map(([k, v]) => `${k}: ${v}`).join("\n"), tracking && `Courier tracking page: ${tracking}`, how, help].filter(Boolean).join("\n\n");
  return { subject: `${subject} (${order.orderId}) | ${KIDS.name}`, text, html };
};

/* attached: file names in THIS email. later: names only available from the website. */
export const purchaseEmail = ({ order, attached, later, part, parts, supportEmail }) => {
  if (order.kind === "physical") return printedEmail({ order, supportEmail });
  const title = itemsTitle(order);
  const many = order.items.length > 1;
  const library = orderLink(order);
  const button = order.guest ? "Download my books" : "Open my library";
  const first = String(order.customer.name || "there").trim().split(/\s+/)[0];
  const intro = attached.length
    ? `Your copy of "${title}" is attached to this email.`
    : `Your copy of "${title}" is ready to download.`;
  const rows = [
    ["Order", order.orderId],
    [many ? "Books" : "Book", many ? order.items.map((i) => i.title).join(", ") : title],
    ["Paid", rupees(order.amountPaise)],
    ["Date", new Date(order.payment.paidAt).toLocaleDateString("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" })],
  ];
  const partNote = parts > 1 ? `This is email ${part} of ${parts}: the files are split because of their size.` : "";
  const laterNote = later.length ? `Too large to email, so download these from your library: ${later.join(", ")}.` : "";
  const keep = `These files are for your family's personal use. Please don't share or resell them.${order.guest ? " The button above is your private link: don't forward this email." : ""}`;
  const help = supportEmail ? `Need help? Reply to this email or write to ${supportEmail}.` : "Need help? Reply to this email with your order number.";

  const p = (t) => (t ? `<p style="margin:0 0 14px;font-size:15px;line-height:23px;">${esc(t)}</p>` : "");
  const html = `<!doctype html><html><body style="margin:0;padding:24px 12px;background:#fff8ee;font-family:Arial,Helvetica,sans-serif;color:#231f4e;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #f1e2cc;border-radius:14px;"><tr><td style="padding:26px 22px;">
${emailHeader()}
<h1 style="margin:0 0 16px;font-size:21px;line-height:28px;">Thank you! Your book is ready</h1>
${p(`Hi ${first},`)}${p(intro)}${p(partNote)}
${attached.length ? `<ul style="margin:0 0 16px;padding-left:20px;font-size:15px;line-height:24px;">${attached.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>` : ""}
${p(laterNote)}
<p style="margin:0 0 20px;"><a href="${esc(library)}" style="display:inline-block;padding:13px 26px;background:#752670;color:#ffffff;text-decoration:none;border-radius:999px;font-weight:700;">${button}</a></p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 16px;background:#fff3df;border-radius:10px;">${rows
    .map(([k, v]) => `<tr><td style="padding:7px 14px;font-size:13px;color:#5a5680;">${esc(k)}</td><td style="padding:7px 14px;font-size:14px;font-weight:700;text-align:right;">${esc(v)}</td></tr>`)
    .join("")}</table>
${p(keep)}${p(help)}
</td></tr></table></body></html>`;

  const text = [
    `Hi ${first},`, intro, partNote, attached.map((n) => `- ${n}`).join("\n"), laterNote,
    `${button}: ${library}`, rows.map(([k, v]) => `${k}: ${v}`).join("\n"), keep, help,
  ].filter(Boolean).join("\n\n");

  const subject = `Your ${many ? "books" : "book"}: ${title}${parts > 1 ? ` (${part}/${parts})` : ""} | ${KIDS.name}`;
  return { subject, text, html };
};
