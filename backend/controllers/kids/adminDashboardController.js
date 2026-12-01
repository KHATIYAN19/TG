/*
  Admin home: first what is waiting for someone, then how the store is doing.
  Test payments are never added to live money: the admin looks at one or the other.
*/
import { z } from "zod";

import KidsBook from "../../models/kids/KidsBook.js";
import KidsEmailLog from "../../models/kids/KidsEmailLog.js";
import KidsOrder from "../../models/kids/KidsOrder.js";
import KidsProduct from "../../models/kids/KidsProduct.js";
import KidsReview from "../../models/kids/KidsReview.js";
import KidsUser from "../../models/kids/KidsUser.js";
import { TO_ORDER } from "./orders/fulfilmentController.js";
import { publicAsset } from "../../services/kids/catalog/media.js";
import { handle } from "../../services/kids/errors.js";
import { REFUND_CAN_START, REFUNDED_SUM } from "../../services/kids/orders/cancellation.js";
import { itemDocs, itemId, itemsTitle } from "../../services/kids/orders/itemRef.js";
import { titlesOf } from "../../services/kids/reviews.js";

const ZONE = "Asia/Kolkata";
const DAY = 86400_000;
const dayName = (date) => new Intl.DateTimeFormat("en-CA", { timeZone: ZONE }).format(date); // 2026-11-29
const midnight = (name) => new Date(`${name}T00:00:00+05:30`);

const stockWatch = {
  deletedAt: null, status: "published", "formats.physical.enabled": true, "formats.physical.trackStock": { $ne: false }, "formats.physical.allowBackorder": { $ne: true },
};

const productWatch = { deletedAt: null, status: "published", trackStock: { $ne: false }, allowBackorder: { $ne: true } };

/* Each of these is something an admin can act on. */
const attention = async () => {
  const [toPack, toShip, awaitingAddress, refundsDue, emailFailed, outOfStock, lowStock, productsOut, productsLow, returnsToReview, parcelProblems, toOrder, mailFailed] = await Promise.all([
    KidsOrder.countDocuments({ status: "paid", "delivery.status": "placed" }),
    KidsOrder.countDocuments({ status: "paid", "delivery.status": "packed" }),
    KidsOrder.countDocuments({ status: "paid", "delivery.status": "awaiting_address" }),
    KidsOrder.countDocuments({ "refund.status": { $in: REFUND_CAN_START }, "refund.amountPaise": { $gt: 0 } }),
    KidsOrder.countDocuments({ status: "paid", "email.status": "failed" }),
    KidsBook.countDocuments({ ...stockWatch, "formats.physical.stock": { $lte: 0 } }),
    KidsBook.countDocuments({ ...stockWatch, "formats.physical.stock": { $gt: 0 }, $expr: { $lte: ["$formats.physical.stock", "$formats.physical.lowStockAt"] } }),
    KidsProduct.countDocuments({ ...productWatch, stock: { $lte: 0 } }),
    KidsProduct.countDocuments({ ...productWatch, stock: { $gt: 0 }, $expr: { $lte: ["$stock", "$lowStockAt"] } }),
    KidsOrder.countDocuments({ "returns.status": "requested" }),
    KidsOrder.countDocuments({ "shipments.todo.type": { $exists: true } }), // orders with a parcel waiting on staff
    KidsOrder.countDocuments(TO_ORDER),
    // Emails that failed and nobody has dealt with yet (account emails too).
    KidsEmailLog.countDocuments({ status: { $in: ["failed", "stopped"] }, handledAt: null }),
  ]);
  return { toPack, toShip, awaitingAddress, refundsDue, emailFailed, outOfStock, lowStock, productsOut, productsLow, returnsToReview, parcelProblems, toOrder, mailFailed };
};

export const adminAttention = handle(async (req, res) => {
  res.json({ success: true, attention: await attention() });
});

const query = z.strictObject({ days: z.enum(["7", "30", "90"]).default("30"), mode: z.enum(["live", "test"]).default("live") });

/* Money kept: what was paid, less refunds that have been completed. */
const KEPT = { $subtract: ["$amountPaise", REFUNDED_SUM] };

export const adminDashboard = handle(async (req, res) => {
  const parsed = query.parse(req.query);
  const days = Number(parsed.days);
  const now = new Date();
  const start = new Date(midnight(dayName(now)).getTime() - (days - 1) * DAY);
  const before = new Date(start.getTime() - days * DAY);
  // The same length of time one period earlier, so a part of today isn't compared with a whole day.
  const beforeEnd = new Date(now.getTime() - days * DAY);

  const inMode = { "payment.mode": parsed.mode === "test" ? "test" : { $ne: "test" } };
  const paidBetween = (from, to) => ({ status: "paid", ...inMode, "payment.paidAt": { $gte: from, $lte: to } });
  const totals = (from, to) =>
    KidsOrder.aggregate([
      { $match: paidBetween(from, to) },
      { $group: { _id: null, orders: { $sum: 1 }, revenue: { $sum: KEPT } } },
    ]).then((r) => ({ orders: r[0]?.orders || 0, revenue: r[0]?.revenue || 0 }));

  const [current, previous, byDay, best, users, usersBefore, testOrders, liveOrders, work, recent, reviews] = await Promise.all([
    totals(start, now),
    totals(before, beforeEnd),
    KidsOrder.aggregate([
      { $match: paidBetween(start, now) },
      {
        $group: {
          _id: { $dateToString: { format: "%Y-%m-%d", date: "$payment.paidAt", timezone: ZONE } },
          orders: { $sum: 1 }, revenue: { $sum: KEPT },
          printed: { $sum: { $cond: [{ $eq: ["$kind", "physical"] }, KEPT, 0] } },
        },
      },
    ]),
    KidsOrder.aggregate([
      { $match: { ...paidBetween(start, now), "cancellation.at": null } },
      { $unwind: "$items" },
      // Units cancelled from a cart order don't count as sold.
      { $addFields: { units: { $subtract: [{ $ifNull: ["$items.quantity", 1] }, { $ifNull: ["$items.cancelledQuantity", 0] }] } } },
      { $match: { units: { $gt: 0 } } },
      { $group: { _id: { $ifNull: ["$items.product", { $ifNull: ["$items.bundle", "$items.book"] }] }, title: { $first: "$items.title" }, units: { $sum: "$units" }, revenue: { $sum: { $multiply: ["$items.pricePaise", "$units"] } } } },
      { $sort: { units: -1, revenue: -1, _id: 1 } },
      { $limit: 5 },
    ]),
    KidsUser.countDocuments({ createdAt: { $gte: start, $lte: now } }),
    KidsUser.countDocuments({ createdAt: { $gte: before, $lte: beforeEnd } }),
    KidsOrder.countDocuments({ status: "paid", "payment.mode": "test" }),
    KidsOrder.countDocuments({ status: "paid", "payment.mode": "live" }),
    attention(),
    KidsOrder.find({ status: "paid" }).sort({ "payment.paidAt": -1 }).limit(6),
    KidsReview.find().sort({ createdAt: -1 }).limit(4),
  ]);

  const found = new Map(byDay.map((d) => [d._id, d]));
  const series = Array.from({ length: days }, (_, i) => {
    const day = dayName(new Date(start.getTime() + i * DAY + DAY / 2));
    const row = found.get(day);
    return { day, revenuePaise: row?.revenue || 0, printedPaise: row?.printed || 0, orders: row?.orders || 0 };
  });

  // A best seller's id may be a book or a product, so both collections are asked.
  const wanted = [...best.flatMap((b) => [{ book: b._id }, { product: b._id }, { bundle: b._id }]), ...recent.map((o) => o.items[0])];
  const docs = await itemDocs(wanted, "media.cover productType");
  const covers = new Map(await Promise.all([...docs].map(async ([id, doc]) => [id, await publicAsset(doc.media.cover)])));
  const titles = await titlesOf(reviews.map((r) => r.book));
  const average = (t) => (t.orders ? Math.round(t.revenue / t.orders) : 0);

  res.json({
    success: true,
    days, mode: parsed.mode, hasLive: liveOrders > 0, hasTest: testOrders > 0,
    attention: work,
    figures: {
      revenuePaise: { value: current.revenue, previous: previous.revenue },
      orders: { value: current.orders, previous: previous.orders },
      averagePaise: { value: average(current), previous: average(previous) },
      newUsers: { value: users, previous: usersBefore },
    },
    series,
    printedPaise: series.reduce((t, d) => t + d.printedPaise, 0),
    bestSellers: best.map((b) => ({ kind: docs.get(String(b._id))?.productType ? "product" : docs.get(String(b._id))?.constructor.modelName === "KidsBundle" ? "bundle" : "book", bookId: String(b._id), title: b.title, units: b.units, revenuePaise: b.revenue, cover: covers.get(String(b._id)) || null })),
    recentOrders: recent.map((o) => ({
      orderId: o.orderId, name: o.customer.name, title: itemsTitle(o), kind: o.kind || "digital", amountPaise: o.amountPaise,
      mode: o.payment.mode || null, paidAt: o.payment.paidAt, delivery: o.delivery?.status || null, cover: covers.get(String(itemId(o.items[0]))) || null,
    })),
    latestReviews: reviews.map((r) => ({ id: String(r._id), name: r.name, rating: r.rating, comment: r.comment, hidden: r.hidden, date: r.createdAt, book: titles.get(String(r.book)) || "(deleted item)", bookId: String(r.book) })),
  });
});
