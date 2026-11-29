import express from "express";

import { CA_PRODUCT } from "../../config/ca/product.js";
import { caAuth } from "../../Middleware/caAuth.js";
import { budget } from "../../Middleware/budget.js";
import {
  meta, signup, verifySignup, resendSignup, login, verifyLogin, resendLogin, refresh, logout, logoutAll, me,
} from "../../controllers/ca/authController.js";
import { forgotPassword, resendReset, resetPassword, changePassword } from "../../controllers/ca/passwordController.js";
import { googleAuth, googleComplete } from "../../controllers/ca/googleController.js";
import adminRouter from "./caAdminRoutes.js";
import { bookingRouter, paymentRouter, meRouter } from "./caBookingRoutes.js";
import { publicRouter as guidancePublicRouter, hostRouter } from "./caGuidanceRoutes.js";

/* Per-IP caps (per-email caps live in services/ca). All fail closed. */
const perIp = (name, limit, windowSec) =>
  budget({ name: `${CA_PRODUCT.slug}-${name}`, limit, windowSec, failClosed: true, message: "Too many requests." });

const codeEmail = perIp("code-email", 20, 3600); // anything that sends an email
const codeCheck = perIp("code-check", 30, 600); // anything that checks a code
const loginCap = perIp("login", 30, 900);
const refreshCap = perIp("refresh", 120, 60);
const passwordCap = perIp("password-change", 10, 900);
const googleCap = perIp("google", 30, 900);

/* ---------- /api/ca/auth ---------- */
const authRouter = express.Router();

// Answers contain tokens and personal data: never cache them.
authRouter.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

authRouter.post("/signup", codeEmail, signup);
authRouter.post("/signup/verify", codeCheck, verifySignup);
authRouter.post("/signup/resend", codeEmail, resendSignup);

authRouter.post("/login", loginCap, login);
authRouter.post("/login/verify", codeCheck, verifyLogin);
authRouter.post("/login/resend", codeEmail, resendLogin);

authRouter.post("/google", googleCap, googleAuth);
authRouter.post("/google/complete", googleCap, googleComplete);

authRouter.post("/password/forgot", codeEmail, forgotPassword);
authRouter.post("/password/resend", codeEmail, resendReset);
authRouter.post("/password/reset", codeCheck, resetPassword);
authRouter.post("/password/change", caAuth, passwordCap, changePassword);

authRouter.post("/refresh", refreshCap, refresh);
authRouter.post("/logout", logout);
authRouter.post("/logout-all", caAuth, logoutAll);
authRouter.get("/me", caAuth, me);

const router = express.Router();
router.get("/meta", meta);
router.use("/auth", authRouter);
router.use("/admin", adminRouter);
router.use("/guidance-sessions", guidancePublicRouter);
router.use("/host", hostRouter);
router.use("/bookings", bookingRouter);
router.use("/payments", paymentRouter);
router.use("/me", meRouter);

export default router;
