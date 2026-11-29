/* Booking (guest), gateway return, and "My bookings". Admin routes: caAdminBookingRoutes.js */
import express from "express";

import { CA_PRODUCT } from "../../config/ca/product.js";
import { caAuth, optionalCaAuth } from "../../Middleware/caAuth.js";
import { budget } from "../../Middleware/budget.js";
import { getBookingOptions, create, status, pay, release } from "../../controllers/ca/booking/publicController.js";
import { paymentReturn } from "../../controllers/ca/booking/paymentController.js";
import { listMine, getMine, getQuote, cancelMine, updateQuestions } from "../../controllers/ca/booking/myController.js";

const perIp = (name, limit, windowSec) =>
  budget({ name: `${CA_PRODUCT.slug}-${name}`, limit, windowSec, failClosed: true, message: "Too many requests." });

const creating = perIp("booking-create", 12, 3600); // each one can hold a seat and send email
const checking = perIp("booking-check", 90, 600);
const paying = perIp("booking-pay", 20, 600);

const noStore = (req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
};

/* ---------- /api/ca/bookings ---------- */
export const bookingRouter = express.Router();
bookingRouter.use(noStore);
bookingRouter.get("/options", getBookingOptions);
bookingRouter.post("/", creating, optionalCaAuth, create);
bookingRouter.post("/:reference/status", checking, status);
bookingRouter.post("/:reference/pay", paying, pay);
bookingRouter.post("/:reference/release", paying, release);

/* ---------- /api/ca/payments : the browser coming back from a gateway ---------- */
export const paymentRouter = express.Router();
paymentRouter.all("/callback/:gateway", perIp("booking-return", 60, 600), paymentReturn);

/* ---------- /api/ca/me : signed in ---------- */
export const meRouter = express.Router();
meRouter.use(noStore, caAuth);
meRouter.get("/bookings", listMine);
meRouter.get("/bookings/:id", getMine);
meRouter.get("/bookings/:id/cancel-quote", getQuote);
meRouter.post("/bookings/:id/cancel", perIp("booking-cancel", 20, 600), cancelMine);
meRouter.patch("/bookings/:id/questions", perIp("booking-questions", 30, 600), updateQuestions);
