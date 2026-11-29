/* Mounted inside /api/ca/admin (already signed in). All need sessions:manage-any. */
import express from "express";

import { CA_PERMISSIONS as P } from "../../config/ca/roles.js";
import { requireCaPermission as needs } from "../../Middleware/caAuth.js";
import {
  getStats, list, getOne, create, createMany, update, approve, reject, unpublish, takeDown, reinstate, cancel, verifyLink,
  restore, remove, purge, duplicate, bulk,
} from "../../controllers/ca/guidance/adminController.js";
import {
  getSettings, updateSettings, listHosts, getHost, updateHostAccess, takeDownAll,
} from "../../controllers/ca/guidance/adminHostController.js";

import { adminGet as getGuide, adminSave as saveGuide, adminVerify as verifyGuide } from "../../controllers/ca/guidance/guideController.js";

const router = express.Router();
const admin = needs(P.SESSIONS_MANAGE_ANY);

/* What is allowed */
router.get("/guidance-settings", admin, getSettings);
router.put("/guidance-settings", admin, updateSettings);
router.get("/hosts", admin, listHosts);
router.get("/hosts/:userId", admin, getHost);
router.put("/hosts/:userId/access", admin, updateHostAccess);
router.post("/hosts/:userId/take-down-sessions", admin, takeDownAll);
router.get("/hosts/:userId/guide-profile", admin, getGuide);
router.put("/hosts/:userId/guide-profile", admin, saveGuide);
router.post("/hosts/:userId/guide-profile/verify", admin, verifyGuide);

/* Sessions. Fixed paths come before /:id. */
router.get("/guidance-sessions/stats", admin, getStats);
router.post("/guidance-sessions/bulk", admin, bulk);
router.post("/guidance-sessions/batch", admin, createMany);
router.get("/guidance-sessions", admin, list);
router.post("/guidance-sessions", admin, create);
router.get("/guidance-sessions/:id", admin, getOne);
router.patch("/guidance-sessions/:id", admin, update);
router.delete("/guidance-sessions/:id", admin, remove);
router.delete("/guidance-sessions/:id/permanent", admin, purge);

router.post("/guidance-sessions/:id/approve", admin, approve);
router.post("/guidance-sessions/:id/reject", admin, reject);
router.post("/guidance-sessions/:id/unpublish", admin, unpublish);
router.post("/guidance-sessions/:id/remove", admin, takeDown);
router.post("/guidance-sessions/:id/reinstate", admin, reinstate);
router.post("/guidance-sessions/:id/cancel", admin, cancel);
router.post("/guidance-sessions/:id/restore", admin, restore);
router.post("/guidance-sessions/:id/duplicate", admin, duplicate);
router.post("/guidance-sessions/:id/verify-meeting", admin, verifyLink);

export default router;
