import sendMail from "../../utils/MailSender.js";
import { esc, supportEmail } from "../mail/templates.js";
import { itemsOf } from "../../models/caseFiles/CaseOrder.js";

const rupees = (paise) => `₹${(paise / 100).toLocaleString("en-IN")}`;

export const caseOrderEmail = ({ order, link }) => {
  const titles = itemsOf(order).map((i) => i.title);
  const many = titles.length > 1;
  const subject = many ? `Your ${titles.length} cases are ready | Target Trek Cases` : `Your case is ready: ${titles[0]} | Target Trek Cases`;
  const saved = order.discountPaise ? ` You saved ${rupees(order.discountPaise)} with the offer.` : "";
  const text = `Hi ${order.buyer.name},\n\nWe received your payment of ${rupees(order.amountPaise)} for:\n${titles.map((t) => `- ${t}`).join("\n")}\n${saved}\n\nDownload your printable files here:\n${link}\n\nThis link is private to you. Please don't forward it.\nOrder: ${order.orderId}\nNeed help? ${supportEmail()}\n\nTarget Trek Cases`;
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:0 auto;padding:24px 16px;color:#211c17;line-height:1.6">
  <p style="margin:0 0 4px;color:#a3261d;font-weight:700;letter-spacing:1px;font-size:12px">TARGET TREK CASES</p>
  <h1 style="margin:0 0 16px;font-size:22px">${many ? "The cases are yours" : "The case is yours"}, ${esc(order.buyer.name)}</h1>
  <p>We received your payment of <b>${esc(rupees(order.amountPaise))}</b> for:</p>
  <ul style="padding-left:20px">${titles.map((t) => `<li><b>${esc(t)}</b></li>`).join("")}</ul>${saved ? `<p style="color:#1c6b34;font-weight:700">${esc(saved.trim())}</p>` : ""}
  <p style="margin:24px 0"><a href="${esc(link)}" style="background:#a3261d;color:#ffffff;text-decoration:none;font-weight:700;padding:14px 26px;border-radius:8px;display:inline-block">Download your files</a></p>
  <p>Print the case file. Open the hints and solution only when you are stuck or finished. This link is private to you, so please don't forward it.</p>
  <p style="font-size:13px;color:#5f564b">Order ${esc(order.orderId)}<br>Need help? Write to ${esc(supportEmail())}.</p>
</div>`;
  return { subject, text, html };
};

/*
  Sent straight to the email provider, NOT through the shared SQS queue (`sync`).
  Queueing only proves the message was stored: the order was marked "sent" while a worker (possibly on another
  machine sharing the queue) could still fail and drop it. The order is already its own retry queue.
*/
export const sendCaseOrderMail = async ({ order, link }) => {
  const mail = caseOrderEmail({ order, link });
  const info = await sendMail(order.buyer.email, mail.subject, mail.text, mail.html, { sync: true });
  return { provider: info?.provider || "", messageId: String(info?.messageId || info?.message_ids?.[0] || "") };
};
