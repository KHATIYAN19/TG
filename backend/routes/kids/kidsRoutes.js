import express from "express";

import { KIDS, KIDS_ROLES } from "../../config/kids.js";
import { kidsAuth, requireKidsRole } from "../../Middleware/kidsAuth.js";
import { budget } from "../../Middleware/budget.js";
import { clearStoreCache } from "../../services/kids/catalog/storeCache.js";
import {
  signup, verifySignup, resendSignup, login, verifyLogin, resendLogin, refresh, logout, logoutAll, me, setMobile,
} from "../../controllers/kids/authController.js";
import { forgotPassword, resendReset, resetPassword, changePassword } from "../../controllers/kids/passwordController.js";
import { googleAuth, googleComplete } from "../../controllers/kids/googleController.js";
import catalogRoutes from "./kidsCatalogRoutes.js";
import mediaRoutes from "./kidsMediaRoutes.js";
import storeRoutes from "./kidsStoreRoutes.js";
import orderRoutes from "./kidsOrderRoutes.js";
import {
  listOrders, recheckOrder, resendEmail, setAccess, resetDownloads, setDelivery, startRefund, refundStatus, getOrder, updateOrder, removeOrder, removeOrders, cancelItems, listReturns, returnAction, returnRefundPreview, listPayments, getSettings, updateSettings, sendTestEmail,
} from "../../controllers/kids/orders/adminOrderController.js";
import * as parcel from "../../controllers/kids/orders/fulfilmentController.js";
import { createCoupon, deleteCoupon, listCoupons, updateCoupon } from "../../controllers/kids/orders/couponController.js";
import { adminBookRatings, adminBookSummary, adminReviews, updateReview } from "../../controllers/kids/reviewController.js";
import { adminAttention, adminDashboard } from "../../controllers/kids/adminDashboardController.js";
import * as finance from "../../controllers/kids/financeController.js";
import * as emails from "../../controllers/kids/emailController.js";
import { getUser, listUsers, setUserStatus, signOutUser, updateUser } from "../../controllers/kids/adminUserController.js";

/* Per-IP caps (per-email caps live in services/kids). All fail closed. */
const perIp = (name, limit, windowSec) =>
  budget({ name: `${KIDS.slug}-${name}`, limit, windowSec, failClosed: true, message: "Too many requests." });

const codeEmail = perIp("code-email", 20, 3600); // anything that sends an email
const codeCheck = perIp("code-check", 30, 600); // anything that checks a code
const loginCap = perIp("login", 30, 900);
const refreshCap = perIp("refresh", 120, 60);
const passwordCap = perIp("password-change", 10, 900);
const googleCap = perIp("google", 30, 900);

/* ---------- /api/kids/auth ---------- */
const authRouter = express.Router();

// Answers contain tokens and personal data: never cache them.
authRouter.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

authRouter.post("/signup", codeEmail, signup);
authRouter.post("/signup/verify", codeCheck, verifySignup);
authRouter.post("/signup/resend", codeEmail, resendSignup);

authRouter.post("/google", googleCap, googleAuth);
authRouter.post("/google/complete", googleCap, googleComplete);

authRouter.post("/login", loginCap, login);
authRouter.post("/login/verify", codeCheck, verifyLogin);
authRouter.post("/login/resend", codeEmail, resendLogin);

authRouter.post("/password/forgot", codeEmail, forgotPassword);
authRouter.post("/password/resend", codeEmail, resendReset);
authRouter.post("/password/reset", codeCheck, resetPassword);
authRouter.post("/password/change", kidsAuth, passwordCap, changePassword);

authRouter.post("/refresh", refreshCap, refresh);
authRouter.post("/logout", logout);
authRouter.post("/logout-all", kidsAuth, logoutAll);
authRouter.get("/me", kidsAuth, me);
authRouter.patch("/mobile", kidsAuth, passwordCap, setMobile);

/* ---------- /api/kids/admin ---------- */
const adminRouter = express.Router();
adminRouter.use(kidsAuth, requireKidsRole(KIDS_ROLES.ADMIN));
adminRouter.get("/dashboard", adminDashboard);
adminRouter.get("/attention", adminAttention);
adminRouter.get("/users", listUsers);
adminRouter.get("/users/:id", getUser);
adminRouter.patch("/users/:id", updateUser);
adminRouter.post("/users/:id/sign-out", signOutUser);
adminRouter.patch("/users/:id/status", setUserStatus);
/* Every email the store sent or tried to send. */
adminRouter.get("/emails", emails.listEmails);
adminRouter.post("/emails/bulk", emails.bulkEmails);
adminRouter.get("/emails/:id", emails.getEmail);
adminRouter.post("/emails/:id/retry", emails.retryEmail);
adminRouter.post("/emails/:id/stop", emails.stopRetries);
adminRouter.post("/emails/:id/handled", emails.setHandled);

adminRouter.get("/orders", listOrders);
adminRouter.post("/orders/bulk-delete", removeOrders);
adminRouter.get("/orders/:orderId", getOrder);
adminRouter.patch("/orders/:orderId", updateOrder);
adminRouter.delete("/orders/:orderId", removeOrder);
adminRouter.get("/payments", listPayments);
adminRouter.post("/orders/:orderId/recheck", recheckOrder);
adminRouter.post("/orders/:orderId/resend-email", resendEmail);
adminRouter.patch("/orders/:orderId/access", setAccess);
adminRouter.post("/orders/:orderId/reset-downloads", resetDownloads);
adminRouter.patch("/orders/:orderId/delivery", setDelivery);
adminRouter.post("/orders/:orderId/refund", startRefund);
adminRouter.post("/orders/:orderId/cancel-items", cancelItems);
/* Parcels: supplier orders, courier bookings and own deliveries. */
adminRouter.get("/fulfilment", parcel.board);
adminRouter.get("/fulfilment/options", parcel.options);
adminRouter.post("/orders/:orderId/parcels", parcel.create);
adminRouter.get("/orders/:orderId/parcels/preview", parcel.buyerPreview);
const one = "/orders/:orderId/parcels/:parcelId";
adminRouter.patch(one, parcel.edit);
adminRouter.delete(one, parcel.remove);
adminRouter.post(`${one}/status`, parcel.setStatus);
adminRouter.post(`${one}/updates`, parcel.addUpdate);
adminRouter.patch(`${one}/updates/:updateId`, parcel.showUpdate);
adminRouter.delete(`${one}/updates/:updateId`, parcel.removeUpdate);
adminRouter.put(`${one}/code`, parcel.setOtp);
adminRouter.post(`${one}/resolve`, parcel.resolve);
adminRouter.post(`${one}/cancel`, parcel.cancel);
adminRouter.post(`${one}/courier/book`, parcel.bookParcel);
adminRouter.get(`${one}/courier/rates`, parcel.courierRates);
adminRouter.post(`${one}/courier/assign`, parcel.assignCourier);
adminRouter.post(`${one}/courier/pickup`, parcel.requestPickup);
adminRouter.post(`${one}/courier/document`, parcel.makeDocument);
adminRouter.post(`${one}/courier/sync`, parcel.syncParcel);
adminRouter.post(`${one}/courier/link`, parcel.linkParcel);
adminRouter.get("/returns", listReturns);
adminRouter.get("/orders/:orderId/returns/:returnId/refund-preview", returnRefundPreview);
adminRouter.post("/orders/:orderId/returns/:returnId/:action", returnAction);
adminRouter.post("/orders/:orderId/refund/check", refundStatus);
adminRouter.get("/settings", getSettings);
adminRouter.post("/settings/email/test", sendTestEmail);
adminRouter.patch("/settings", updateSettings);
adminRouter.get("/coupons", listCoupons);
adminRouter.post("/coupons", createCoupon);
adminRouter.patch("/coupons/:id", updateCoupon);
adminRouter.delete("/coupons/:id", deleteCoupon);
adminRouter.get("/reviews", adminReviews);
adminRouter.get("/reviews/books", adminBookRatings);
adminRouter.get("/reviews/books/:bookId", adminBookSummary);
adminRouter.patch("/reviews/:id", updateReview);
/* The books: costs, other income, each order's spend, profit and the balance sheet. */
adminRouter.get("/finance/report", finance.report);
adminRouter.get("/finance/options", finance.options);
adminRouter.get("/finance/orders", finance.orderProfit);
adminRouter.get("/finance/entries", finance.listEntries);
adminRouter.post("/finance/entries", finance.createEntry);
adminRouter.patch("/finance/entries/:id", finance.updateEntry);
adminRouter.delete("/finance/entries/:id", finance.trashEntry);
adminRouter.post("/finance/entries/:id/restore", finance.restoreEntry);
adminRouter.delete("/finance/entries/:id/permanent", finance.deleteEntry);
adminRouter.put("/orders/:orderId/spend", finance.setSpend);
adminRouter.delete("/orders/:orderId/spend", finance.clearSpend);
adminRouter.use(catalogRoutes);

const router = express.Router();
// A change to the catalogue, settings, offers, reviews or an order (stock) makes the store's lists be read again.
router.use((req, res, next) => {
  if (!["GET", "HEAD", "OPTIONS"].includes(req.method) && !req.path.startsWith("/auth/")) {
    res.on("finish", () => { if (res.statusCode < 400) clearStoreCache(); });
  }
  next();
});
router.use("/auth", authRouter);
router.use("/store", storeRoutes); // public: published books only
router.use("/media", mediaRoutes); // video playlists: guarded by a per-video pass, not by sign-in
router.use("/admin", adminRouter);
router.use(orderRoutes); // buyers: /orders and /library (sign-in required on each route)

export default router;
