/* Guidance sessions: public pages and the host's own area. Admin routes are in caAdminGuidanceRoutes.js. */
import express from "express";

import { CA_PRODUCT } from "../../config/ca/product.js";
import { CA_PERMISSIONS as P } from "../../config/ca/roles.js";
import { caAuth, requireCaPermission as needs } from "../../Middleware/caAuth.js";
import { budget } from "../../Middleware/budget.js";
import { getOptions, listPublic, getPublic } from "../../controllers/ca/guidance/publicController.js";
import {
  getEligibility, checkLink, listMine, getMine, listBookings, create, createMany, update, submit, withdraw, unpublish, cancel, remove, duplicate,
} from "../../controllers/ca/guidance/hostController.js";

import { getMine as getGuide, saveMine as saveGuide } from "../../controllers/ca/guidance/guideController.js";

/* Removals must show at once, so nothing here is cached. */
const noStore = (req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
};

/* ---------- /api/ca/guidance-sessions (no login) ---------- */
export const publicRouter = express.Router();
publicRouter.use(noStore);
publicRouter.get("/options", getOptions);
publicRouter.get("/", listPublic);
publicRouter.get("/:key", getPublic);

/* ---------- /api/ca/host ---------- */
const writes = budget({
  name: `${CA_PRODUCT.slug}-guidance-write`, limit: 60, windowSec: 600,
  key: (req) => String(req.caUser._id), message: "Too many changes.",
});
const batches = budget({
  name: `${CA_PRODUCT.slug}-guidance-batch`, limit: 20, windowSec: 600,
  key: (req) => String(req.caUser._id), message: "Too many batch requests.",
});
const host = needs(P.SESSIONS_MANAGE_OWN);

export const hostRouter = express.Router();
hostRouter.use(noStore, caAuth);

// Any signed-in account may ask whether it can host.
hostRouter.get("/eligibility", getEligibility);

hostRouter.post("/meeting-url/check", host, checkLink);
// The guide's own CA record: required before creating sessions, shown to students without a name.
hostRouter.get("/guide-profile", host, getGuide);
hostRouter.put("/guide-profile", host, writes, saveGuide);
hostRouter.get("/guidance-sessions", host, listMine);
hostRouter.post("/guidance-sessions", host, writes, create);
hostRouter.post("/guidance-sessions/batch", host, batches, createMany);
hostRouter.get("/guidance-sessions/:id", host, getMine);
hostRouter.get("/guidance-sessions/:id/bookings", host, listBookings);
hostRouter.patch("/guidance-sessions/:id", host, writes, update);
hostRouter.delete("/guidance-sessions/:id", host, writes, remove);
hostRouter.post("/guidance-sessions/:id/submit", host, writes, submit);
hostRouter.post("/guidance-sessions/:id/withdraw", host, writes, withdraw);
hostRouter.post("/guidance-sessions/:id/unpublish", host, writes, unpublish);
hostRouter.post("/guidance-sessions/:id/cancel", host, writes, cancel);
hostRouter.post("/guidance-sessions/:id/duplicate", host, writes, duplicate);
