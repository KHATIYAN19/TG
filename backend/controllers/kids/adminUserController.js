/* Admin: store accounts, what each one bought, and editing them. */
import mongoose from "mongoose";

import { KIDS_ROLES, KIDS_STATUSES } from "../../config/kids.js";
import KidsOrder from "../../models/kids/KidsOrder.js";
import KidsReview from "../../models/kids/KidsReview.js";
import KidsSession from "../../models/kids/KidsSession.js";
import KidsUser from "../../models/kids/KidsUser.js";
import { escapeRegex } from "../../services/kids/catalog/common.js";
import { refundedPaise } from "../../services/kids/orders/cancellation.js";
import { itemsTitle } from "../../services/kids/orders/itemRef.js";
import { titlesOf } from "../../services/kids/reviews.js";
import { KidsError, handle } from "../../services/kids/errors.js";
import { endAllSessions } from "../../services/kids/sessionService.js";
import { mobileProblem } from "../../utils/phone.js";
import { listUsersSchema, userStatusSchema, userUpdateSchema } from "./schemas.js";

const RECENT_MS = 30 * 86400_000;

const findUser = async (id) => {
  const user = mongoose.isValidObjectId(id) ? await KidsUser.findById(id).select("+googleId") : null;
  if (!user) throw new KidsError(404, "USER_NOT_FOUND", "User not found.");
  return user;
};

/* An account's orders: those linked to it, and any made with its email without logging in. */
const ordersOf = (user) => ({ $or: [{ user: user._id }, { user: null, "customer.email": user.email }] });

/* Money counted: paid orders, less what was refunded. Test payments are not money. */
const spend = (orders) =>
  orders.reduce((t, o) => (o.status === "paid" && o.payment?.mode !== "test" ? t + o.amountPaise - refundedPaise(o) : t), 0);

const stats = async (user) => {
  const orders = await KidsOrder.find(ordersOf(user)).select("status amountPaise payment.mode refund.status refund.amountPaise refundedBeforePaise").lean();
  return { orders: orders.length, paidOrders: orders.filter((o) => o.status === "paid").length, spentPaise: spend(orders) };
};

export const listUsers = handle(async (req, res) => {
  const { search, role, status, active, page, limit } = listUsersSchema.parse(req.query);
  const recent = new Date(Date.now() - RECENT_MS);

  const filter = { ...(role && { role }), ...(status && { status }) };
  if (active === "30d") filter.lastLoginAt = { $gte: recent };
  if (active === "never") filter.lastLoginAt = null;
  if (search) {
    const pattern = new RegExp(escapeRegex(search), "i");
    filter.$or = [{ name: pattern }, { email: pattern }, { mobile: pattern }];
  }

  const [users, total, all, live, blocked, recentlyIn] = await Promise.all([
    KidsUser.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit),
    KidsUser.countDocuments(filter),
    KidsUser.countDocuments(),
    KidsUser.countDocuments({ status: KIDS_STATUSES.ACTIVE }),
    KidsUser.countDocuments({ status: KIDS_STATUSES.BLOCKED }),
    KidsUser.countDocuments({ status: KIDS_STATUSES.ACTIVE, lastLoginAt: { $gte: recent } }),
  ]);

  res.json({
    success: true,
    users: await Promise.all(users.map(async (u) => ({ ...u.toSafeObject(), ...(await stats(u)) }))),
    total, page, pages: Math.ceil(total / limit),
    summary: { all, active: live, blocked, recentlyActive: recentlyIn },
  });
});

const detail = async (user, adminId) => {
  const [orders, reviews, sessions] = await Promise.all([
    KidsOrder.find(ordersOf(user)).sort({ createdAt: -1 }).limit(200),
    KidsReview.find({ $or: [{ user: user._id }, { user: null, email: user.email }] }).sort({ createdAt: -1 }).limit(100),
    KidsSession.find({ user: user._id, expiresAt: { $gt: new Date() } }).sort({ lastActiveAt: -1 }).limit(20),
  ]);
  const titles = await titlesOf(reviews.map((r) => r.book));
  return {
    user: { ...user.toSafeObject(), googleLinked: Boolean(user.googleId), isSelf: String(user._id) === String(adminId) },
    stats: await stats(user),
    orders: orders.map((o) => ({
      orderId: o.orderId, createdAt: o.createdAt, status: o.status, kind: o.kind || "digital", amountPaise: o.amountPaise,
      title: itemsTitle(o), quantity: o.items.reduce((t, i) => t + (i.quantity || 1), 0), mode: o.payment.mode || null,
      delivery: o.delivery?.status || null, cancelled: Boolean(o.cancellation?.at), refund: o.refund?.status || null,
      linked: Boolean(o.user),
    })),
    reviews: reviews.map((r) => ({ id: String(r._id), book: titles.get(String(r.book)) || "(deleted item)", rating: r.rating, comment: r.comment, hidden: r.hidden, date: r.createdAt })),
    sessions: sessions.map((s) => ({ browser: s.device?.browser || null, os: s.device?.os || null, ip: s.ipAddress || null, lastActiveAt: s.lastActiveAt, createdAt: s.createdAt })),
  };
};

export const getUser = handle(async (req, res) => {
  res.json({ success: true, ...(await detail(await findUser(req.params.id), req.kidsUser._id)) });
});

export const updateUser = handle(async (req, res) => {
  const body = userUpdateSchema.parse(req.body);
  const user = await findUser(req.params.id);
  const self = String(user._id) === String(req.kidsUser._id);

  const newRole = body.role !== undefined && body.role !== user.role;
  const newStatus = body.status !== undefined && body.status !== user.status;
  const newEmail = body.email !== undefined && body.email !== user.email;
  // An admin can't lock themselves out, so at least one admin always remains.
  if (self && (newRole || newStatus)) throw new KidsError(400, "SELF_CHANGE", "You cannot change your own role or status.");
  if (self && (newEmail || body.emailVerified === false)) throw new KidsError(400, "SELF_CHANGE", "Ask another admin to change your own email.");

  const countryCode = body.countryCode ?? user.countryCode ?? "+91";
  const mobile = body.mobile ?? user.mobile ?? "";
  const mobileChanged = (body.mobile !== undefined && body.mobile !== (user.mobile || "")) || (body.countryCode !== undefined && body.countryCode !== (user.countryCode || ""));
  const problem = mobileChanged && mobile ? mobileProblem(countryCode || "+91", mobile) : "";
  if (problem) throw new KidsError(400, "VALIDATION_ERROR", problem, { issues: [{ path: "mobile", message: problem }] });

  if (newEmail && (await KidsUser.exists({ email: body.email }))) {
    throw new KidsError(409, "DUPLICATE", "Another account already uses that email.", { issues: [{ path: "email", message: "Already used" }] });
  }

  if (body.name !== undefined) user.name = body.name;
  if (mobileChanged) {
    user.mobile = mobile || undefined;
    user.countryCode = mobile ? countryCode || "+91" : countryCode || undefined;
  }
  if (newRole) user.role = body.role;
  if (newStatus) user.status = body.status;
  if (newEmail) {
    user.email = body.email;
    // The proof and any Google link belonged to the old address.
    user.emailVerifiedAt = null;
    user.googleId = undefined;
    user.googleLinkedAt = null;
  }
  if (body.emailVerified !== undefined && body.emailVerified !== Boolean(user.emailVerifiedAt)) {
    user.emailVerifiedAt = body.emailVerified ? new Date() : null;
  }
  if (newRole && user.role === KIDS_ROLES.ADMIN) {
    user.googleId = undefined; // admins sign in with a password
    user.googleLinkedAt = null;
  }

  // Who may sign in, or how, has changed: every device must sign in again.
  const signOut = newRole || newStatus || newEmail;
  if (signOut) user.authVersion += 1;
  await user.save();
  if (signOut) {
    await endAllSessions(user._id);
    await KidsUser.updateOne({ _id: user._id }, { $set: { trustedDevices: [] } });
  }
  console.warn(`[kids users] account ${user._id} edited by admin ${req.kidsUser._id}: ${Object.keys(body).join(", ")}`);
  res.json({ success: true, message: signOut ? "Saved. This account has been signed out everywhere." : "Saved.", ...(await detail(await findUser(user._id), req.kidsUser._id)) });
});

export const signOutUser = handle(async (req, res) => {
  const user = await findUser(req.params.id);
  if (String(user._id) === String(req.kidsUser._id)) throw new KidsError(400, "SELF_CHANGE", "Use “Log out” to sign yourself out.");
  await KidsUser.updateOne({ _id: user._id }, { $inc: { authVersion: 1 }, $set: { trustedDevices: [] } });
  await endAllSessions(user._id);
  res.json({ success: true, message: "Signed out on every device.", ...(await detail(await findUser(user._id), req.kidsUser._id)) });
});

export const setUserStatus = handle(async (req, res) => {
  const { status } = userStatusSchema.parse(req.body);

  if (String(req.kidsUser._id) === req.params.id) {
    throw new KidsError(400, "SELF_CHANGE", "You cannot change your own status.");
  }

  const user = await KidsUser.findByIdAndUpdate(
    req.params.id,
    { $set: { status }, $inc: { authVersion: 1 } },
    { new: true }
  );
  if (!user) throw new KidsError(404, "USER_NOT_FOUND", "User not found.");

  await endAllSessions(user._id);
  res.json({ success: true, user: user.toSafeObject() });
});
