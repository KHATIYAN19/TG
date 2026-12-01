/*
  ORDER EMAILS. One email per order at a time; what it says follows where the order is when it is sent.
  `order.email.about` says why it was asked for when the delivery step alone can't tell:
  "refund" (a refund moved), "items_cancelled", or "return:<id>".
*/
import { KIDS, kidsFrontendUrl } from "../../../config/kids.js";
import { buildEmail, firstName, longDate, rupees } from "../emails/kit.js";
import { buyerParcels } from "../fulfilment/buyerParcels.js";
import { activeQuantity, itemsTitle } from "./itemRef.js";
import { orderKey } from "./orderKey.js";

/* A buyer without an account gets a private link to this order; the part after "#" never reaches a server log. */
const privatePart = (order) => (order.guest ? `#key=${orderKey(order.orderId)}` : "");
const orderLink = (order) =>
  order.guest
    ? `${kidsFrontendUrl()}/payment/result?order=${encodeURIComponent(order.orderId)}${privatePart(order)}`
    : `${kidsFrontendUrl()}/library`;
/* The page made for fetching files. An account buyer is asked to log in there, then lands on it. */
const downloadsLink = (order) => `${kidsFrontendUrl()}/downloads?order=${encodeURIComponent(order.orderId)}${privatePart(order)}`;

const addressLines = (a) =>
  [a.fullName, a.line1, a.line2, a.landmark && `Near ${a.landmark}`, `${a.city}, ${a.state} ${a.pincode}`, `Mobile ${a.phone}${a.altPhone ? `, ${a.altPhone}` : ""}`].filter(Boolean);

const REFUND_DAYS = "Banks usually take 5 to 7 working days.";

/* ---------------- cancellations and refunds ---------------- */

/* [subject, title, first line] for a cancelled order, following the refund. */
const cancelledText = (order, byStore) => {
  const r = order.refund;
  const amount = rupees(r?.amountPaise || 0);
  const opening = byStore ? "We had to cancel your order. We're sorry for the trouble." : "Your order has been cancelled.";
  const subject = byStore ? "We cancelled your order" : "Your order was cancelled";
  if (order.cart && order.refundQueuedPaise > 0) return [subject, subject, `${opening} We'll email you as each part of your refund is sent.`];
  if (r?.status === "refunded") return ["Your refund is complete", "Your refund is complete", `We have refunded ${amount} to the way you paid. Your bank may take a few working days to show it.`];
  if (r?.status === "processing") return ["Your refund has started", "Your refund has started", `Your refund of ${amount} is on its way to the way you paid. ${REFUND_DAYS}`];
  const next = r && r.status !== "not_required" && r.amountPaise > 0 ? `We'll refund ${amount} to the way you paid, and email you when the refund starts.` : "There is nothing to refund.";
  return [subject, subject, `${opening} ${next}`];
};

/* A refund on an order that carries on: after a return, or after some items were cancelled. */
const refundUpdate = (order) => {
  const r = order.refund;
  const amount = rupees(r?.amountPaise || 0);
  const done = r?.status === "refunded";
  const title = done ? "Your refund is complete" : "Your refund has started";
  return [title, title, done
    ? `We have refunded ${amount} to the way you paid. Your bank may take a few working days to show it.`
    : `Your refund of ${amount} is on its way to the way you paid. ${REFUND_DAYS}`];
};

const partlyCancelled = (order) => {
  const last = order.cancellations.at(-1);
  const who = last.by === "store" ? "We had to cancel some items from your order." : "We've cancelled the items you chose.";
  const money = last.refundPaise ? `We'll refund ${rupees(last.refundPaise)} to the way you paid, and email you when the refund starts.` : "There is nothing to refund for this.";
  return ["Items cancelled from your order", "Items cancelled", `${who} The rest of your order carries on. ${money}`];
};

/* What was deducted and what comes back, for the latest cancellation of a cart or the whole of a single-book order. */
const refundRows = (order, partial) => {
  const row = (label, value) => [label, value];
  if (order.cart) {
    const list = partial ? [order.cancellations.at(-1)] : order.cancellations || [];
    if (!list.length) return [];
    const total = (field) => list.reduce((t, c) => t + (c[field] || 0), 0);
    return [
      ...(total("couponTakenBackPaise") ? [row("Coupon taken back", rupees(total("couponTakenBackPaise")))] : []),
      ...(total("deliveryChargedPaise") ? [row("Delivery now charged", rupees(total("deliveryChargedPaise")))] : []),
      row("Cancellation fees", total("feePaise") ? rupees(total("feePaise")) : "None"),
      [partial ? "Refund for this" : "Total refund", total("refundPaise") ? rupees(total("refundPaise")) : "Nothing to refund", true],
    ];
  }
  const c = order.cancellation;
  return c ? [row("Cancellation fee", c.feePaise ? rupees(c.feePaise) : "None"), ["Refund", c.refundPaise ? rupees(c.refundPaise) : "Nothing to refund", true]] : [];
};

/* ---------------- returns and replacements ---------------- */

/* [title, first line, tag tone] about one request. */
const returnText = (r) => {
  const what = r.type === "refund" ? "refund" : "replacement";
  const fee = r.fee?.status === "due" ? ` Please pay the replacement fee of ${rupees(r.fee.amountPaise)} from your order page, so we can send it.` : "";
  const paidBack = r.fee?.status === "refund_due" ? ` We'll pay back your replacement fee of ${rupees(r.fee.amountPaise)}.` : "";
  return {
    requested: [`We received your ${what} request`, `We have your ${what} request. We'll check it and email you our answer.`, "blue"],
    approved: [`Your ${what} request is approved`, `Your ${what} request is approved.${fee}${paidBack}`, "green"],
    received: ["We received your items", `We have received the items you sent back.${paidBack}`, "blue"],
    replacement_shipped: ["Your replacement is on its way", `We've sent your replacement with ${r.shipment?.courier}. Tracking number: ${r.shipment?.trackingNumber}.`, "blue"],
    completed: r.type === "refund"
      ? ["Your return is complete", r.result?.refundPaise ? `We'll refund ${rupees(r.result.refundPaise)} to the way you paid, and email you when the refund starts.` : "There is nothing to refund for this return.", "green"]
      : ["Your replacement has arrived", "Your replacement is marked as delivered.", "green"],
    rejected: [`About your ${what} request`, `We couldn't accept your ${what} request.${paidBack}`, "red"],
    withdrawn: [`Your ${what} request was withdrawn`, "Your request was withdrawn.", "amber"],
  }[r.status];
};

/* ---------------- parcels ---------------- */

/* [subject and title, first line, tag] about one parcel, from what the buyer may know of it. */
const parcelText = (p) =>
  ({
    preparing: ["Your parcel is being prepared", "We're getting this parcel ready.", ["Preparing", "blue"]],
    packed: ["Your parcel is packed", "This parcel is packed and will be collected soon.", ["Packed", "blue"]],
    shipped: ["A parcel is on its way", "We've handed this parcel to the delivery partner.", ["Shipped", "blue"]],
    in_transit: ["A parcel is on its way", "This parcel is on the way to you.", ["On the way", "blue"]],
    out_for_delivery: ["Your parcel is out for delivery", "This parcel should reach you today. Please keep your phone nearby.", ["Out for delivery", "green"]],
    delivery_failed: ["We missed you", "The delivery partner couldn't deliver this parcel. Please keep your phone reachable.", ["Delivery missed", "amber"]],
    delivered: ["Your parcel has arrived", "This parcel is marked as delivered.", ["Delivered", "green"]],
    returning: ["About your parcel", "This parcel is coming back to us. We'll be in touch about what happens next.", ["Returning", "amber"]],
    returned: ["About your parcel", "This parcel came back to us. We'll be in touch about what happens next.", ["Returned", "amber"]],
    delayed: ["Your parcel is delayed", "This parcel is delayed. We're sorting it out and will update you.", ["Delayed", "amber"]],
  })[p.status];

const parcelBlocks = (p, many) => [
  {
    type: "box", tone: "blue", title: many ? `Parcel ${p.number}: ${p.label}` : "Delivery partner",
    lines: [p.partner, p.trackingNumber && `Tracking number: ${p.trackingNumber}`, p.note, p.deliveryCode && "A delivery code is on your order page. Share it only with the delivery person at your door."].filter(Boolean),
  },
  p.trackingUrl && { type: "link", label: many ? `Track parcel ${p.number}` : "Tracking page", url: p.trackingUrl },
];

/* ---------------- printed and cart orders ---------------- */

/* ---------------- the files ---------------- */

const fileSize = (bytes) => (bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

/* files: [{ item, name, size, attached }], in the order they were bought. */
const fileGroups = (files) => {
  const lines = new Map();
  for (const file of files) {
    if (!lines.has(file.item)) lines.set(file.item, []);
    lines.get(file.item).push({ name: file.name, attached: file.attached, detail: `${fileSize(file.size)} · ${file.attached ? "Attached to this email" : "Get it from the download button"}` });
  }
  return [...lines].map(([item, list]) => ({ title: lines.size > 1 ? item.title : "", files: list }));
};

/* One sentence on where the files are, true for any mix of attached and not. */
const whereFiles = (files) => {
  const attached = files.filter((f) => f.attached).length;
  const one = files.length === 1;
  if (!attached) return one ? "Your file is ready to download: tap the button below." : `Your ${files.length} files are ready to download: tap the button below to get them all.`;
  if (attached === files.length) return one ? "Your file is attached to this email." : `All ${files.length} files are attached to this email.`;
  return `${attached} of your ${files.length} files ${attached === 1 ? "is" : "are"} attached. The rest are too big to email: the button below gets you all ${files.length}.`;
};

/* What a parent needs to know about limits, only when there are any. */
const accessLines = (files) => {
  const items = [...new Set(files.map((f) => f.item))];
  const ends = items.map((i) => i.expiresAt).filter(Boolean).sort((a, b) => a - b)[0];
  const limits = [...new Set(items.map((i) => i.maxDownloads).filter(Boolean))];
  return [
    ends && `Download your files by ${longDate(ends)}.`,
    limits.length > 0 && `${limits.length === 1 ? `Each file can be downloaded ${plural(limits[0], "time")} from our website` : "Some files can only be downloaded a few times from our website"}, so keep a copy once you have it.`,
  ].filter(Boolean);
};

const SAVE_STEPS = [
  "Tap the download button. If this email opened inside another app, open the link in Chrome or Safari.",
  "iPhone or iPad: tap Download, then look in the Files app, under Downloads.",
  "Android: open the Files or Downloads app.",
  "To print, open the file and choose Print. A4 paper, \"Fit to page\", works best.",
];

const downloadBlocks = (order, files) => {
  const access = accessLines(files);
  return [
    { type: "button", label: files.length > 1 ? `Download all ${files.length} files` : "Download my file", url: downloadsLink(order) },
    { type: "files", title: `Your ${plural(files.length, "file")}`, groups: fileGroups(files) },
    access.length > 0 && { type: "box", tone: "amber", lines: access },
    { type: "list", title: "Saving and printing", lines: SAVE_STEPS },
  ];
};

const orderedItems = (order) =>
  order.items.filter((i) => !order.cart || activeQuantity(i) > 0).map((i) => ({
    title: i.title,
    detail: `${i.format === "digital" ? "Printable book · Qty" : i.product ? "Qty" : i.bundle ? "Printed bundle · Qty" : "Printed book · Qty"} ${order.cart ? activeQuantity(i) : i.quantity}`,
    amount: rupees(i.pricePaise * (order.cart ? activeQuantity(i) : i.quantity)),
  }));

const paymentRows = (order) => [
  ["Order ID", order.orderId],
  ...(order.coupon?.discountPaise ? [[`Coupon ${order.coupon.code}`, `- ${rupees(order.coupon.discountPaise)}`]] : []),
  ...(order.shippingPaise ? [["Delivery charge", rupees(order.shippingPaise)]] : []),
  ["Paid", rupees(order.amountPaise), true],
  ["Date", longDate(order.payment.paidAt)],
];

const STEP_AT = { awaiting_address: 0, placed: 1, packed: 1, shipped: 2, delivered: 3 };

const printedEmail = ({ order, supportEmail, settings, files = [] }) => {
  const physical = order.kind === "physical";
  const d = order.delivery || { status: physical ? "awaiting_address" : "none" };
  const about = order.email?.about || "";
  const parcel = order.cart || !physical ? "order" : "book";
  // The parcel can be cancelled while printable books stay: that is a part cancellation, not the whole order.
  const cancelled = d.status === "cancelled" && Boolean(order.cancellation);
  const asked = about.startsWith("return:") ? order.returns?.find((r) => r.id === about.slice(7)) : null;
  const partial = !asked && !cancelled && about === "items_cancelled" && Boolean(order.cart && order.cancellations?.length);
  const refunding = !asked && !cancelled && about === "refund" && ["processing", "refunded"].includes(order.refund?.status);
  const byStore = order.cancellation?.by === "store";
  const parcels = order.shipments?.length ? buyerParcels(order, settings) : [];
  // News about one parcel; if it has since been cancelled, the mail speaks of the whole order.
  const one = !cancelled && about.startsWith("parcel:") ? parcels.find((p) => p.id === about.slice(7)) : null;

  let subject; let title; let intro; let tag; let button = "View my order";
  if (asked) {
    [title, intro, tag] = returnText(asked);
    subject = title;
    tag = [asked.type === "refund" ? "Return" : "Replacement", tag];
  } else if (one) {
    [title, intro, tag] = parcelText(one);
    [subject, button] = [title, "Track my order"];
  } else if (refunding) {
    [subject, title, intro] = refundUpdate(order);
    tag = ["Refund", "green"];
  } else if (partial) {
    [subject, title, intro] = partlyCancelled(order);
    tag = ["Items cancelled", "amber"];
  } else if (cancelled) {
    [subject, title, intro] = cancelledText(order, byStore);
    tag = ["refunded", "processing"].includes(order.refund?.status) ? ["Refund", "green"] : ["Cancelled", "red"];
  } else if (d.status === "awaiting_address") {
    [subject, title, intro, button] = ["Add your delivery address", "Payment received: one step left", `We have your payment. Add your delivery address to place the order. We can't send your ${parcel} without it.`, "Add delivery address"];
    tag = ["Action needed", "amber"];
  } else if (d.status === "shipped") {
    [subject, title, intro, button] = [`Your ${parcel} is on its way`, `Your ${parcel} is on its way`, "We've handed your parcel to the courier.", "Track my order"];
    tag = ["Shipped", "blue"];
  } else if (d.status === "delivered") {
    [subject, title, intro] = [`Your ${parcel} has arrived`, `Your ${parcel} has arrived`, `Your order is marked as delivered. We hope your child enjoys it.${order.cart ? " You can now rate each item." : ""}`];
    tag = ["Delivered", "green"];
  } else {
    [subject, title, intro] = ["Order placed", "Your order is placed", `Thank you! Your ${parcel} usually ships in 3 days and arrives in 5–10 days. We'll email you again when it is sent.`];
    tag = ["Order placed", "green"];
  }

  const waiting = d.status === "awaiting_address";
  const track = physical && !asked && !refunding && !partial && !cancelled && d.status !== "cancelled";
  const downloads = order.items.some((i) => i.format === "digital" && activeQuantity(i) - (i.returnedQuantity || 0) > 0);
  const cancelledItems = (partial ? order.cancellations.at(-1).lines : cancelled && order.cart ? order.items.filter((i) => i.cancelledQuantity > 0).map((i) => ({ title: i.title, quantity: i.cancelledQuantity })) : [])
    .map((l) => ({ title: l.title, detail: `Cancelled · Qty ${l.quantity}` }));
  const money = cancelled || partial ? refundRows(order, partial) : [];
  if (refunding || (cancelled && ["processing", "refunded"].includes(order.refund?.status))) {
    if (!money.length) money.push(["Refund amount", rupees(order.refund.amountPaise), true]);
    if (order.refund.gatewayRefundId) money.push(["Refund reference", order.refund.gatewayRefundId]);
  }
  const kept = partial ? orderedItems(order) : cancelled ? [] : orderedItems(order);
  // The files are set out in full when they travel with this email, and in the one right after paying.
  const withFiles = files.length > 0 && !asked && !cancelled && (files.some((f) => f.attached) || (!about && waiting));

  return buildEmail({
    subject: `${subject} (${order.orderId}) | ${KIDS.name}`,
    preheader: intro, tag, title, supportEmail,
    hello: `Hi ${firstName(order.customer.name)},`,
    why: order.guest ? "The button above is your private link: don't forward this email." : "Log in and open My orders to see this order.",
    blocks: [
      track && !one && { type: "steps", at: STEP_AT[d.status] ?? 1 },
      { type: "text", text: intro },
      asked?.messageToBuyer && { type: "box", tone: "blue", title: "Message from us", lines: [asked.messageToBuyer] },
      { type: "button", label: button, url: orderLink(order) },
      physical && downloads && !asked && !cancelled && { type: "box", tone: "blue", title: "Your printable books are ready", lines: [withFiles ? `${whereFiles(files)} No need to wait for the parcel.` : "Download and print them now. No need to wait for the parcel."] },
      ...(withFiles ? downloadBlocks(order, files) : physical && downloads && !asked && !cancelled ? [{ type: "link", label: "Download my printable books", url: downloadsLink(order) }] : []),
      waiting && order.guest && { type: "text", muted: true, text: `You can also log in (or create an account) with ${order.customer.email}, open My orders and add the address there.` },
      !parcels.length && d.status === "shipped" && d.courier && track && { type: "box", tone: "blue", title: "Courier", lines: [`${d.courier}`, `Tracking number: ${d.trackingNumber}`] },
      !parcels.length && d.status === "shipped" && d.trackingUrl && track && { type: "link", label: "Courier tracking page", url: d.trackingUrl },
      ...(one ? parcelBlocks(one, parcels.length > 1) : d.status === "shipped" && track ? parcels.filter((p) => p.status !== "preparing").flatMap((p) => parcelBlocks(p, parcels.length > 1)) : []),
      one && { type: "items", title: "In this parcel", items: one.items.map((i) => ({ title: i.title, detail: `Qty ${i.quantity}` })) },
      asked && { type: "items", title: "In this request", items: asked.lines.map((l) => ({ title: l.title, detail: `Qty ${l.quantity}` })) },
      cancelledItems.length && { type: "items", title: "Cancelled", items: cancelledItems },
      money.length && { type: "rows", title: "Your refund", rows: money },
      !asked && !one && kept.length && { type: "items", title: partial ? "Still coming to you" : "Your items", items: kept },
      { type: "rows", title: "Order", rows: paymentRows(order) },
      d.address && !cancelled && !asked && !refunding && { type: "box", title: "Deliver to", lines: addressLines(d.address) },
    ],
  });
};

/* ---------------- digital purchases ---------------- */

/* files: every file the buyer can have now, each marked `attached` if it travels with this email. */
export const purchaseEmail = ({ order, files = [], supportEmail, settings }) => {
  // News about a refund or a request reads the same for every kind of order.
  const about = order.email?.about || "";
  if (order.kind === "physical" || about === "refund" || about.startsWith("return:")) return printedEmail({ order, supportEmail, settings, files });
  const title = itemsTitle(order);
  const bundle = Boolean(order.bundle?.title);
  const many = order.items.length > 1;
  const noun = many ? "books" : "book";
  const ready = files.length > 0;
  const intro = ready
    ? `Thank you for your order of "${title}". ${whereFiles(files)}`
    : `Thank you for your order of "${title}". Open your order to see its downloads.`;

  return buildEmail({
    subject: `Your printable ${noun}: ${title} | ${KIDS.name}`,
    preheader: ready ? whereFiles(files) : intro,
    tag: [bundle ? `Bundle of ${order.items.length} books` : "Purchase complete", "green"],
    title: bundle ? "Your bundle is ready to print" : `Your ${noun} ${many ? "are" : "is"} ready to print`,
    hello: `Hi ${firstName(order.customer.name)},`,
    supportEmail,
    why: order.guest
      ? "The buttons in this email are your private link to these files: please don't forward it."
      : `The download button asks you to log in with ${order.customer.email}.`,
    blocks: [
      { type: "text", text: intro },
      ...(ready ? downloadBlocks(order, files) : [{ type: "button", label: "View my order", url: orderLink(order) }]),
      // With files, the list above already names every book.
      !ready && { type: "items", title: bundle ? "In your bundle" : "Your purchase", items: order.items.map((i) => ({ title: i.title, detail: "Printable book" })) },
      {
        type: "rows", title: "Receipt", rows: [
          ["Order ID", order.orderId],
          ...(order.coupon?.discountPaise ? [[`Coupon ${order.coupon.code}`, `- ${rupees(order.coupon.discountPaise)}`]] : []),
          ["Paid", rupees(order.amountPaise), true],
          ["Date", longDate(order.payment.paidAt)],
        ],
      },
      { type: "link", label: order.guest ? "View my order" : "Open My orders", url: orderLink(order) },
      { type: "text", muted: true, text: "These files are for your family's personal use. Please don't share or resell them. Printable books can't be cancelled, returned or refunded. If you were charged twice, or didn't get your files, write to us." },
    ],
  });
};
