import express from "express";
import multer from "multer";
import { auth, isAdmin } from "../../Middleware/auth.js";
import * as PB from "../../Middleware/publicBudgets.js";
import * as shop from "../../controllers/caseFiles/shopController.js";
import * as admin from "../../controllers/caseFiles/adminController.js";
import * as ops from "../../controllers/caseFiles/adminOpsController.js";
import * as reviews from "../../controllers/caseFiles/reviewController.js";
import * as videos from "../../controllers/caseFiles/videoController.js";
import * as delivery from "../../controllers/caseFiles/deliveryController.js";
import * as deliveryAdmin from "../../controllers/caseFiles/deliveryAdminController.js";
import os from "node:os";
import { MAX_VIDEO_BYTES } from "../../services/caseFiles/video.js";
import { MAX_IMAGE_BYTES } from "../../services/caseFiles/files.js";

/* Mounted at /api/case-files. The webhook (raw body) is mounted separately in index.js, above express.json(). */
export const shopRouter = express.Router();
shopRouter.all("/payments/return", PB.payVerifyHourly, shop.paymentReturn);
shopRouter.post("/orders", PB.payCreateHourly, PB.payCreateDaily, shop.createOrder);
shopRouter.post("/orders/:orderId/status", PB.payStatusTenMin, shop.orderStatus);
shopRouter.post("/orders/:orderId/retry", PB.payVerifyHourly, shop.retryPayment);
shopRouter.post("/orders/:orderId/download", PB.payStatusTenMin, shop.downloadFile);
shopRouter.post("/orders/:orderId/address", PB.payStatusTenMin, delivery.submitAddress);
shopRouter.post("/track", PB.orderLookup, delivery.lookup);
shopRouter.post("/track/resend", PB.orderLookup, delivery.resendLink);
shopRouter.get("/pincode/:pin", PB.pincodeLookup, delivery.pincode);
shopRouter.get("/delivery-time/:pin", PB.pincodeLookup, delivery.estimate);
shopRouter.get("/media/:name", shop.mediaFile);
shopRouter.get("/reviews", reviews.listPublic);
shopRouter.post("/reviews", reviews.submit);
shopRouter.get("/videos", videos.listPublic);
shopRouter.get("/videos/:id/file/:name", videos.videoFile);
shopRouter.get("/videos/:id/file/:dir/:name", videos.videoFile);
shopRouter.get("/", shop.listCases);
shopRouter.get("/:slug", shop.getCase);

/* Mounted at /api/admin/case-files */
export const adminRouter = express.Router();
adminRouter.use(auth, isAdmin);
// any change made by an admin (case, price, offer, gateway) clears the public cache once it has been saved
adminRouter.use((req, res, next) => {
  if (req.method !== "GET") {
    shop.dropShopCache(); // now, so this very request reads fresh settings...
    res.on("finish", shop.dropShopCache); // ...and again once saved, so nothing read in between stays
  }
  next();
});

const image = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_IMAGE_BYTES, files: 1 } }).single("image");
const oneImage = (req, res, next) =>
  image(req, res, (error) => (error ? res.status(400).json({ success: false, message: error.code === "LIMIT_FILE_SIZE" ? "Pictures can be up to 8 MB." : "That upload couldn't be read." }) : next()));

const videoUpload = multer({ storage: multer.diskStorage({ destination: os.tmpdir() }), limits: { fileSize: MAX_VIDEO_BYTES, files: 2 } }).fields([{ name: "video", maxCount: 1 }, { name: "cover", maxCount: 1 }]);
const twoFiles = (req, res, next) =>
  videoUpload(req, res, (error) => (error ? res.status(400).json({ success: false, message: error.code === "LIMIT_FILE_SIZE" ? "Videos can be up to 500 MB." : "That upload couldn't be read." }) : next()));
adminRouter.get("/reviews", reviews.listAdmin);
adminRouter.put("/reviews/reorder", reviews.reorderReviews);
adminRouter.put("/reviews/settings", reviews.saveSettings);
adminRouter.put("/reviews/:id", reviews.updateReview);
adminRouter.delete("/reviews/:id", reviews.deleteReview);
adminRouter.get("/videos", videos.listAdmin);
adminRouter.post("/videos", twoFiles, videos.uploadVideo);
adminRouter.put("/videos/reorder", videos.reorderVideos);
adminRouter.put("/videos/:id", videos.updateVideo);
adminRouter.delete("/videos/:id", videos.deleteVideo);
/* home delivery: settings, the shipping list, and everything an admin can do to one order (booking, status, replacement, mail) */
adminRouter.get("/delivery/settings", deliveryAdmin.getSettings);
adminRouter.put("/delivery/settings", deliveryAdmin.saveSettings);
adminRouter.post("/delivery/settings/test", deliveryAdmin.testShiprocket);
adminRouter.get("/delivery/orders", deliveryAdmin.listOrders);
adminRouter.get("/delivery/orders/:orderId", deliveryAdmin.getOrder);
adminRouter.put("/delivery/orders/:orderId/address", deliveryAdmin.putAddress);
adminRouter.post("/delivery/orders/:orderId/convert", deliveryAdmin.convert);
adminRouter.post("/delivery/orders/:orderId/hold", deliveryAdmin.hold);
adminRouter.post("/delivery/orders/:orderId/note", deliveryAdmin.note);
adminRouter.post("/delivery/orders/:orderId/email", deliveryAdmin.email);
adminRouter.post("/delivery/orders/:orderId/replacement", deliveryAdmin.replacement);
adminRouter.post("/delivery/orders/:orderId/shipments/book", deliveryAdmin.bookShipment);
adminRouter.post("/delivery/orders/:orderId/shipments/manual", deliveryAdmin.manualShipment);
adminRouter.get("/delivery/orders/:orderId/shipments/:sid/rates", deliveryAdmin.shipmentRates);
adminRouter.post("/delivery/orders/:orderId/shipments/:sid/courier", deliveryAdmin.chooseCourier);
adminRouter.post("/delivery/orders/:orderId/shipments/:sid/pickup", deliveryAdmin.pickup);
adminRouter.get("/delivery/orders/:orderId/shipments/:sid/document/:type", deliveryAdmin.documentLink);
adminRouter.post("/delivery/orders/:orderId/shipments/:sid/sync", deliveryAdmin.sync);
adminRouter.post("/delivery/orders/:orderId/shipments/:sid/status", deliveryAdmin.setStatus);
adminRouter.post("/delivery/orders/:orderId/shipments/:sid/cancel", deliveryAdmin.cancel);
adminRouter.get("/", admin.adminListCases);
adminRouter.post("/", admin.createCase);
adminRouter.get("/:id/files/:fileId/download", admin.caseFileLink);
adminRouter.post("/samples", admin.addSamples);
adminRouter.post("/uploads/pdf", admin.presignPdf);
adminRouter.post("/uploads/image", oneImage, admin.uploadImage);
adminRouter.get("/settings", admin.getSettings);
adminRouter.put("/settings", admin.saveSettings);
adminRouter.put("/settings/offer", admin.saveOffer);
adminRouter.put("/settings/price", admin.savePrice);
adminRouter.get("/overview", admin.overview);
adminRouter.get("/customers", admin.listCustomers);
adminRouter.get("/orders", admin.listOrders);
adminRouter.get("/orders/export.csv", admin.exportOrders);
adminRouter.post("/orders/gift", admin.giftCase);
adminRouter.post("/orders/bulk-delete", admin.deleteOrders);
adminRouter.get("/mail", admin.mailOverview);
adminRouter.post("/mail/test", admin.testMail);
adminRouter.post("/mail/retry-stuck", admin.retryStuckMail);
adminRouter.get("/storage", ops.storageOverview);
adminRouter.put("/storage", ops.chooseStorage);
adminRouter.post("/storage/check", ops.checkStorage);
adminRouter.get("/storage/moves", ops.listMoves);
adminRouter.post("/storage/moves/plan", ops.planMove);
adminRouter.get("/storage/moves/:id", ops.getMove);
adminRouter.post("/storage/moves/:id/start", ops.startMove);
adminRouter.post("/storage/moves/:id/stop", ops.stopMove);
adminRouter.post("/storage/moves/:id/undo", ops.undoMove);
adminRouter.delete("/storage/moves/:id", ops.deleteMove);
adminRouter.get("/mail/settings", ops.mailSettings);
adminRouter.put("/mail/settings", ops.saveMailSettings);
adminRouter.get("/mail/log", ops.listMailLog);
adminRouter.post("/mail/log/bulk", ops.bulkMail);
adminRouter.post("/mail/log/:id/retry", ops.retryMail);
adminRouter.post("/mail/log/:id/restore", ops.restoreMail);
adminRouter.delete("/mail/log/:id", ops.deleteMail);
adminRouter.get("/orders/:orderId/link", admin.getOrderLink);
adminRouter.post("/orders/:orderId/check", admin.recheckOrder);
adminRouter.post("/orders/:orderId/resend", admin.resendEmail);
adminRouter.post("/orders/:orderId/send", admin.resendEmail);
adminRouter.post("/orders/:orderId/preview", admin.previewEmail);
adminRouter.delete("/orders/:orderId", admin.deleteOrder);
adminRouter.patch("/orders/:orderId/access", admin.setBlocked);
adminRouter.put("/:id", admin.updateCase);
adminRouter.delete("/:id", admin.deleteCase);
