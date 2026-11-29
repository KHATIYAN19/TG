/* /api/ca/admin. Every route: signed in (caAuth) AND a permission. See CA_ADMIN_API.md. */
import express from "express";

import { CA_PRODUCT } from "../../config/ca/product.js";
import { CA_PERMISSIONS as P } from "../../config/ca/roles.js";
import { caAuth, requireCaPermission as needs } from "../../Middleware/caAuth.js";
import { budget } from "../../Middleware/budget.js";
import { getStats, listUsers, exportUsers, getUser, createUser, updateUser } from "../../controllers/ca/admin/userController.js";
import { suspend, block, reactivate, remove, restore, purge, setRole, bulk } from "../../controllers/ca/admin/accountController.js";
import {
  listSessions, revokeSession, revokeAllSessions, forcePasswordReset, unlockLogin, unlinkGoogle, addNote, deleteNote,
} from "../../controllers/ca/admin/securityController.js";
import { listRoles, listAuditLogs } from "../../controllers/ca/admin/catalogController.js";
import guidanceAdminRouter from "./caAdminGuidanceRoutes.js";
import bookingAdminRouter from "./caAdminBookingRoutes.js";

/* Per admin: limits on things that cost money (email) or move a lot of personal data. */
const perAdmin = (name, limit, windowSec) =>
  budget({
    name: `${CA_PRODUCT.slug}-admin-${name}`, limit, windowSec, failClosed: true,
    key: (req) => String(req.caUser._id), message: "Too many requests.",
  });
const emailCap = perAdmin("email", 60, 3600);
const bulkCap = perAdmin("bulk", 20, 600);
const exportCap = perAdmin("export", 10, 3600);

const router = express.Router();

router.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});
router.use(caAuth);
// Per signed-in account (these requests skip the site-wide per-IP limit: services/ca/adminTraffic.js).
router.use(budget({
  name: `${CA_PRODUCT.slug}-admin-all`, limit: 300, windowSec: 60,
  key: (req) => String(req.caUser._id), message: "Too many requests.",
}));

router.get("/stats", needs(P.USERS_READ), getStats);
router.get("/roles", needs(P.USERS_READ), listRoles);
router.get("/audit-logs", needs(P.AUDIT_READ), listAuditLogs);

/* Fixed paths come before /users/:id. */
router.get("/users/export", needs(P.USERS_EXPORT), exportCap, exportUsers);
router.post("/users/bulk", needs(P.USERS_MANAGE), bulkCap, bulk);

router.get("/users", needs(P.USERS_READ), listUsers);
router.post("/users", needs(P.USERS_MANAGE), emailCap, createUser);
router.get("/users/:id", needs(P.USERS_READ), getUser);
router.patch("/users/:id", needs(P.USERS_MANAGE), updateUser);

router.patch("/users/:id/role", needs(P.USERS_ASSIGN_ROLE), setRole);
router.post("/users/:id/suspend", needs(P.USERS_MANAGE), suspend);
router.post("/users/:id/block", needs(P.USERS_MANAGE), block);
router.post("/users/:id/reactivate", needs(P.USERS_MANAGE), reactivate);

router.delete("/users/:id", needs(P.USERS_DELETE), remove);
router.post("/users/:id/restore", needs(P.USERS_DELETE), restore);
router.delete("/users/:id/permanent", needs(P.USERS_DELETE), purge);

router.get("/users/:id/sessions", needs(P.USERS_MANAGE), listSessions);
router.delete("/users/:id/sessions", needs(P.USERS_MANAGE), revokeAllSessions);
router.delete("/users/:id/sessions/:sessionId", needs(P.USERS_MANAGE), revokeSession);
router.post("/users/:id/force-password-reset", needs(P.USERS_MANAGE), emailCap, forcePasswordReset);
router.post("/users/:id/unlock-login", needs(P.USERS_MANAGE), unlockLogin);
router.delete("/users/:id/google", needs(P.USERS_MANAGE), unlinkGoogle);

router.post("/users/:id/notes", needs(P.USERS_MANAGE), addNote);
router.delete("/users/:id/notes/:noteId", needs(P.USERS_MANAGE), deleteNote);

/* Guidance sessions, hosts and what hosts are allowed to do (CA_GUIDANCE_API.md). */
router.use(guidanceAdminRouter);
/* Bookings, refunds and cancellation rules (CA_BOOKING_API.md). */
router.use(bookingAdminRouter);

export default router;
