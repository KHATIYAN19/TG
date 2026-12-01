/* Public store, no sign-in. The site-wide per-IP rate limit applies. */
import express from "express";

import { recommendations, storeBook, storeBooks, storeBundle, storeBundles, storeFilters, storeHero, storeShelf } from "../../controllers/kids/storeController.js";
import { bookReviews, productReviews } from "../../controllers/kids/reviewController.js";
import { shopInfo, storeProduct, storeProducts } from "../../controllers/kids/productStoreController.js";

const router = express.Router();

router.get("/hero", storeHero);
router.get("/shelf", storeShelf);
router.get("/books", storeBooks);
router.get("/books/:slug", storeBook);
router.get("/books/:slug/reviews", bookReviews);
router.get("/filters", storeFilters);
router.get("/shop", shopInfo);
router.get("/products", storeProducts);
router.get("/products/:slug", storeProduct);
router.get("/products/:slug/reviews", productReviews);
router.get("/recommendations", recommendations);
router.get("/bundles", storeBundles);
router.get("/bundles/:slug", storeBundle);

export default router;
