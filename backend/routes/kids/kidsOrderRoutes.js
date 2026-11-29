import express from "express";

import { KIDS } from "../../config/kids.js";
import { kidsAuth, kidsOptionalAuth } from "../../Middleware/kidsAuth.js";
import { budget } from "../../Middleware/budget.js";
import {
  checkoutStart, download, guestDownload, guestReview, guestVerify, library, owned, purchasedBooks, quote, startOrder, verifyOrder, payOrder, guestPay, setAddress, guestAddress,
  quoteCancel, guestQuoteCancel, cancelOrder, guestCancel, cartQuote, cartCheckout,
  returnQuote, returnCreate, returnWithdraw, returnPay, returnVerify,
} from "../../controllers/kids/orders/buyerController.js";
import { myReview, writeReview } from "../../controllers/kids/reviewController.js";

/* Per signed-in buyer. */
const perBuyer = (name, limit, windowSec) =>
  budget({ name: `${KIDS.slug}-${name}`, limit, windowSec, key: (req) => String(req.kidsUser._id), message: "Too many requests." });

/* Without an account there is only the IP (and the email typed) to count by. These fail closed. */
const perIp = (name, limit, windowSec) =>
  budget({ name: `${KIDS.slug}-${name}`, limit, windowSec, failClosed: true, message: "Too many requests." });
// Every order can send an email to the address typed, so one address can't be flooded.
const perEmail = budget({
  name: `${KIDS.slug}-checkout-email`, limit: 8, windowSec: 3600, failClosed: true, message: "Too many orders for this email.",
  key: (req) => String(req.body?.email || "").trim().toLowerCase().slice(0, 120) || null,
});

const router = express.Router();
const noStore = (req, res, next) => { res.set("Cache-Control", "no-store"); next(); };

router.post("/orders", noStore, kidsAuth, perBuyer("order-create", 10, 600), startOrder);
router.post("/orders/:orderId/verify", noStore, kidsAuth, perBuyer("order-verify", 60, 600), verifyOrder);

router.post("/orders/:orderId/pay", noStore, kidsAuth, perBuyer("order-pay", 20, 600), payOrder);
router.post("/orders/:orderId/address", noStore, kidsAuth, perBuyer("order-address", 20, 3600), setAddress);

router.post("/orders/:orderId/cancel-quote", noStore, kidsAuth, perBuyer("cancel-quote", 40, 3600), quoteCancel);
router.post("/orders/:orderId/cancel", noStore, kidsAuth, perBuyer("cancel", 20, 3600), cancelOrder);

/* Refunds and replacements after delivery. */
const returnPaths = [["quote", returnQuote, 60], ["", returnCreate, 15], [":returnId/withdraw", returnWithdraw, 15], [":returnId/pay", returnPay, 20], [":returnId/verify", returnVerify, 90]];
for (const [path, handlers, limit] of returnPaths) {
  const tail = path ? `returns/${path}` : "returns";
  const name = `return-${path.split("/").pop() || "create"}`;
  router.post(`/orders/:orderId/${tail}`, noStore, kidsAuth, perBuyer(name, limit, 3600), handlers.signedIn);
  router.post(`/checkout/orders/:orderId/${tail}`, noStore, perIp(`key-${name}`, limit, 3600), handlers.byKey);
}

router.get("/library", noStore, kidsAuth, library);
router.get("/library/owned", noStore, kidsAuth, owned);
router.get("/library/books", noStore, kidsAuth, purchasedBooks);
router.post("/library/:orderId/files/:fileId/download", noStore, kidsAuth, perBuyer("download", 40, 3600), download);

/* Checkout form: no login needed. */
router.post("/checkout/quote", noStore, perIp("quote", 60, 600), kidsOptionalAuth, quote);
/* The cart is priced again on every change, so its limit is roomier. */
router.post("/checkout/cart/quote", noStore, perIp("cart-quote", 150, 600), kidsOptionalAuth, cartQuote);
router.post("/checkout/cart/orders", noStore, perIp("checkout", 15, 600), perEmail, kidsOptionalAuth, cartCheckout);

router.post("/checkout/orders", noStore, perIp("checkout", 15, 600), perEmail, kidsOptionalAuth, checkoutStart);

/* One order, opened with its private key (header X-Order-Key). */
router.post("/checkout/orders/:orderId/verify", noStore, perIp("key-verify", 90, 600), guestVerify);
router.post("/checkout/orders/:orderId/pay", noStore, perIp("key-pay", 20, 600), guestPay);
router.post("/checkout/orders/:orderId/address", noStore, perIp("key-address", 30, 3600), guestAddress);
router.post("/checkout/orders/:orderId/cancel-quote", noStore, perIp("key-cancel-quote", 60, 3600), guestQuoteCancel);
router.post("/checkout/orders/:orderId/cancel", noStore, perIp("key-cancel", 30, 3600), guestCancel);
router.post("/checkout/orders/:orderId/files/:fileId/download", noStore, perIp("key-download", 60, 3600), guestDownload);
router.post("/checkout/orders/:orderId/reviews", noStore, perIp("key-review", 30, 3600), guestReview);

/* Reviews by signed-in parents. */
router.get("/reviews/mine", noStore, kidsAuth, myReview);
router.post("/reviews", noStore, kidsAuth, perBuyer("review", 20, 3600), writeReview);

export default router;
