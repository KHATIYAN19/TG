/*
  Kids catalogue ADMIN API. Mounted inside the admin router, so every route here has already
  passed kidsAuth + requireKidsRole(admin).
*/
import express from "express";

import { clearHomeHero } from "../../services/kids/catalog/homeHero.js";

import {
  createBook, listBooks, getBook, updateBook, toggleFormat, updateStock, duplicateBook,
  checklist, downloadFile, bookLifecycle,
} from "../../controllers/kids/catalog/bookController.js";
import {
  createBundle, previewBundle, listBundles, getBundle, updateBundle, toggleBundleFormat,
  bundleChecklist, bundleLifecycle, duplicateBundle,
} from "../../controllers/kids/catalog/bundleController.js";
import {
  createVideo, getVideoUpload, completeVideo, listVideos, getVideo, updateVideo, retryVideo, deleteVideo,
} from "../../controllers/kids/catalog/videoController.js";
import {
  createProduct, listProducts, getProduct, updateProduct, updateProductStock, duplicateProduct, productChecklist, productLifecycle,
} from "../../controllers/kids/catalog/productController.js";
import { catalogMeta, catalogSummary, presignCatalogUpload, presignCatalogUploads } from "../../controllers/kids/catalog/catalogController.js";

const router = express.Router();

// Drafts, signed links and stock are private: never cache.
router.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  // After any change here, the home page's top cards are read again.
  if (req.method !== "GET") res.on("finish", () => { if (res.statusCode < 400) clearHomeHero(); });
  next();
});

router.get("/catalog/meta", catalogMeta);
router.get("/catalog/summary", catalogSummary);
router.post("/uploads/presign", presignCatalogUpload);
router.post("/uploads/presign-batch", presignCatalogUploads);

/* Video library (chunked upload, then conversion). */
router.post("/videos", createVideo);
router.get("/videos", listVideos);
router.get("/videos/:id", getVideo);
router.patch("/videos/:id", updateVideo);
router.get("/videos/:id/upload", getVideoUpload);
router.post("/videos/:id/complete", completeVideo);
router.post("/videos/:id/retry", retryVideo);
router.delete("/videos/:id", deleteVideo);

/* Routes that books and bundles share. Fixed paths come before "/:id". */
const shared = (r, life) => {
  r.post("/bulk", life.bulk);
  r.put("/reorder", life.reorder);
  r.post("/:id/publish", life.publish);
  r.post("/:id/unpublish", life.unpublish);
  r.post("/:id/archive", life.archive);
  r.post("/:id/restore", life.restore);
  r.get("/:id/history", life.history);
  r.delete("/:id/permanent", life.permanentDelete);
  r.delete("/:id", life.trash);
};

const books = express.Router();
books.post("/", createBook);
books.get("/", listBooks);
shared(books, bookLifecycle);
books.get("/:id", getBook);
books.patch("/:id", updateBook);
books.patch("/:id/formats/:format", toggleFormat);
books.patch("/:id/stock", updateStock);
books.post("/:id/duplicate", duplicateBook);
books.get("/:id/checklist", checklist);
books.get("/:id/files/:fileId/download", downloadFile);

const bundles = express.Router();
bundles.post("/", createBundle);
bundles.get("/", listBundles);
bundles.post("/preview", previewBundle);
shared(bundles, bundleLifecycle);
bundles.get("/:id", getBundle);
bundles.patch("/:id", updateBundle);
bundles.patch("/:id/formats/:format", toggleBundleFormat);
bundles.get("/:id/checklist", bundleChecklist);
bundles.post("/:id/duplicate", duplicateBundle);

const products = express.Router();
products.post("/", createProduct);
products.get("/", listProducts);
shared(products, productLifecycle);
products.get("/:id", getProduct);
products.patch("/:id", updateProduct);
products.patch("/:id/stock", updateProductStock);
products.post("/:id/duplicate", duplicateProduct);
products.get("/:id/checklist", productChecklist);

router.use("/products", products);
router.use("/books", books);
router.use("/bundles", bundles);

export default router;
