/* CA bookings -> the shared payment layer (services/payments). Nothing here talks to a gateway itself. */
import { BOOKING_PAYMENT_PRODUCT as PRODUCT } from "../../../config/ca/booking.js";
import { CA_PRODUCT } from "../../../config/ca/product.js";
import { gatewayPhone } from "../../../utils/phone.js";
import {
  createPayment, verifyPayment, parseWebhook, parseCallback, refundPayment, fetchRefund, pickGateway, PaymentError,
} from "../../payments/index.js";
import { CaError } from "../errors.js";
import { backendUrl } from "./urls.js";

export const asCaError = (error) => {
  if (error instanceof PaymentError) return new CaError(error.status, error.code, error.message);
  console.error("[ca booking] payment error:", error?.message || error);
  return new CaError(502, "GATEWAY_ERROR", "The payment provider couldn't process this. Please try again in a moment.");
};

/* A new order reference for every attempt: gateways refuse a repeated one. */
export const startPayment = async (booking, { orderRef }) => {
  const gateway = pickGateway(PRODUCT); // CA_PAYMENT_GATEWAY or PAYMENT_GATEWAY in .env
  const base = `${backendUrl()}/api/${CA_PRODUCT.slug}/payments`;
  const started = await createPayment({
    product: PRODUCT,
    gateway,
    orderRef,
    amountPaise: booking.amountPaise,
    currency: booking.currency,
    customer: {
      id: String(booking.user || booking._id), name: booking.name, email: booking.email,
      phone: gatewayPhone({ mobile: booking.mobile }), rawPhone: booking.mobile,
    },
    // Only our reference travels through the gateway. The private key stays in the browser and the email.
    returnUrl: `${base}/callback/${gateway}?ref=${booking.reference}`,
    webhookUrl: `${base}/webhook/${gateway}`,
    description: `Guidance session: ${booking.sessionInfo.title}`.slice(0, 100),
    merchantName: CA_PRODUCT.name,
    notes: { app: CA_PRODUCT.slug, booking: booking.reference },
  });
  return { gateway: started.gateway, mode: started.mode, gatewayOrderId: started.gatewayOrderId, checkout: started.checkout };
};

/* The gateway's own answer about one attempt, never the browser's. */
export const askGateway = (booking, attempt, proof) =>
  verifyPayment({
    product: PRODUCT, gateway: attempt.gateway, mode: attempt.mode, gatewayOrderId: attempt.gatewayOrderId,
    expectedAmountPaise: booking.amountPaise, ...(proof ? { proof } : {}),
  });

export const readWebhook = ({ gateway, rawBody, headers }) => {
  try { return parseWebhook({ product: PRODUCT, gateway, rawBody, headers }); } catch { return { valid: false }; }
};
export const readCallback = ({ gateway, body }) => {
  try { return parseCallback({ product: PRODUCT, gateway, body }); } catch { return { gatewayOrderId: null }; }
};

export const sendRefund = (refund, note) =>
  refundPayment({
    product: PRODUCT, gateway: refund.gateway, mode: refund.mode, gatewayOrderId: refund.gatewayOrderId,
    paymentId: refund.paymentId, amountPaise: refund.amountPaise, refundId: refund.refundId, note, viaApi: true,
  });

export const askRefund = (refund) =>
  fetchRefund({
    product: PRODUCT, gateway: refund.gateway, mode: refund.mode, gatewayOrderId: refund.gatewayOrderId,
    paymentId: refund.paymentId, refundId: refund.refundId, gatewayRefundId: refund.gatewayRefundId,
  });
