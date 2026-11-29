/* Mounted inside /api/ca/admin (already signed in). Money actions need bookings:refund. */
import express from "express";

import { CA_PERMISSIONS as P } from "../../config/ca/roles.js";
import { requireCaPermission as needs } from "../../Middleware/caAuth.js";
import {
  getStats, list, getOne, cancel, refund, manualRefund, checkRefundStatus, retry, mark, checkPaymentNow, resendEmail,
  getSettings, updateSettings,
} from "../../controllers/ca/booking/adminController.js";

const router = express.Router();
const manage = needs(P.BOOKINGS_MANAGE);
const money = needs(P.BOOKINGS_REFUND);

router.get("/booking-settings", manage, getSettings);
router.put("/booking-settings", manage, updateSettings);

router.get("/bookings/stats", manage, getStats);
router.get("/bookings", manage, list);
router.get("/bookings/:id", manage, getOne);
router.post("/bookings/:id/cancel", manage, cancel);
router.post("/bookings/:id/check-payment", manage, checkPaymentNow);
router.post("/bookings/:id/resend-email", manage, resendEmail);

router.post("/bookings/:id/refunds", money, refund);
router.post("/bookings/:id/refunds/manual", money, manualRefund);
router.post("/bookings/:id/refunds/:refundId/check", money, checkRefundStatus);
router.post("/bookings/:id/refunds/:refundId/retry", money, retry);
router.post("/bookings/:id/refunds/:refundId/mark", money, mark);

export default router;
