/* Where the payment gateways talk to us. Neither trusts what it receives: both ask the gateway again. */
import CaBooking from "../../../models/ca/CaBooking.js";
import { readWebhook, readCallback } from "../../../services/ca/booking/gateway.js";
import { checkPayment } from "../../../services/ca/booking/service.js";
import { siteUrl } from "../../../services/ca/booking/urls.js";

const byAttempt = (gateway, gatewayOrderId) =>
  CaBooking.findOne({ "payment.attempts": { $elemMatch: { gateway, gatewayOrderId: String(gatewayOrderId) } } });

/* The student's browser coming back (PayU posts a form, Cashfree redirects). Always ends on the website. */
export const paymentReturn = async (req, res) => {
  const gateway = String(req.params.gateway || "");
  let reference = typeof req.query.ref === "string" ? req.query.ref.slice(0, 20) : "";
  try {
    let booking = /^CAB[A-Z0-9]{8}$/.test(reference) ? await CaBooking.findOne({ reference }) : null;
    if (!booking) {
      const { gatewayOrderId } = readCallback({ gateway, body: req.body || {} });
      if (gatewayOrderId) booking = await byAttempt(gateway, gatewayOrderId);
    }
    if (booking) {
      reference = booking.reference;
      if (!booking.payment.paidAt) await checkPayment(booking, { confirmedBy: "return" });
    } else reference = "";
  } catch (error) {
    console.error("[ca booking] payment return:", error.message);
  }
  try {
    res.redirect(303, `${siteUrl()}/booking/status${/^CAB[A-Z0-9]{8}$/.test(reference) ? `?ref=${reference}` : ""}`);
  } catch {
    res.status(200).send("Payment received. Please return to the website to see your booking.");
  }
};

export const paymentWebhook = async (req, res) => {
  const gateway = String(req.params.gateway || "");
  if (!Buffer.isBuffer(req.body)) return res.status(404).json({ success: false });
  const parsed = readWebhook({ gateway, rawBody: req.body.toString("utf8"), headers: req.headers });
  if (parsed.reason === "WEBHOOK_SECRET_MISSING") {
    console.error("[ca booking] the Razorpay webhook secret is not set");
    return res.status(503).json({ success: false, message: "Webhook configuration unavailable" });
  }
  if (!parsed.valid) return res.status(400).json({ success: false, message: "Invalid signature" });
  if (parsed.ignore) return res.json({ success: true });
  try {
    const booking = await byAttempt(gateway, parsed.gatewayOrderId);
    if (booking) await checkPayment(booking, { confirmedBy: "webhook" });
    return res.json({ success: true }); // another product's order: nothing to do
  } catch (error) {
    console.error("[ca booking] webhook:", error.message);
    return res.status(500).json({ success: false }); // the gateway will try again
  }
};
