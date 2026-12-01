/* Admin: the store's books. Costs, other income and money moves, each order's spend, and the statements. */
import { z } from "zod";

import { FINANCE_METHODS, FINANCE_TYPES, SPEND_PARTS } from "../../config/kidsFinance.js";
import KidsFinanceEntry from "../../models/kids/KidsFinanceEntry.js";
import KidsOrder from "../../models/kids/KidsOrder.js";
import { escapeRegex } from "../../services/kids/catalog/common.js";
import { KidsError, handle } from "../../services/kids/errors.js";
import { ORDER_MONEY, financeReport, orderMatch, today } from "../../services/kids/finance/report.js";
import { itemsTitle } from "../../services/kids/orders/itemRef.js";
import { detail } from "./orders/adminOrderController.js";

const MAX_PAISE = 100_000_000_00; // ₹10 crore in one line
const HISTORY_KEPT = 200;

const isDay = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v);
const day = z.string().refine(isDay, "Use a real date");
const types = Object.keys(FINANCE_TYPES);
const text = (max) => z.string().trim().max(max);

const fields = {
  type: z.enum(types),
  category: z.string().max(40),
  title: text(140).min(2, "Give it a short name"),
  amountPaise: z.number().int().min(1, "Enter an amount").max(MAX_PAISE, "That amount is too large"),
  day,
  paidOn: z.union([day, z.null()]),
  method: z.enum(Object.keys(FINANCE_METHODS)),
  party: text(120),
  reference: text(120),
  note: text(1000),
};
const createSchema = z.strictObject(fields).partial().required({ type: true, category: true, title: true, amountPaise: true, day: true });
const updateSchema = z.strictObject(fields).partial();

const period = {
  from: day.optional(),
  to: day.optional(),
};
const mode = z.enum(["live", "test"]).default("live");
const page = z.coerce.number().int().min(1).max(100000).default(1);

const reportSchema = z.strictObject({ ...period, mode });
const listSchema = z.strictObject({
  ...period,
  type: z.enum(types).optional(),
  category: z.string().max(40).optional(),
  payment: z.enum(["paid", "unpaid"]).optional(),
  search: text(120).optional(),
  trash: z.enum(["1"]).optional(),
  page,
});
const orderListSchema = z.strictObject({
  ...period,
  mode,
  view: z.enum(["all", "missing", "recorded", "loss"]).default("all"),
  search: text(120).optional(),
  page,
});

const part = z.number().int().min(0).max(MAX_PAISE, "That amount is too large").default(0);
const spendSchema = z.strictObject({ ...Object.fromEntries(Object.keys(SPEND_PARTS).map((k) => [k, part])), note: text(500).default("") });

const invalid = (path, message) => new KidsError(400, "VALIDATION_ERROR", message, { issues: [{ path, message }] });

/* The rules that need the whole entry, so they are checked after a change is applied. */
const check = (entry) => {
  const rule = FINANCE_TYPES[entry.type];
  if (!Object.hasOwn(rule.categories, entry.category)) throw invalid("category", "Choose a category");
  if (entry.day > today()) throw invalid("day", "The date can't be in the future");
  if (!rule.canBeUnpaid) entry.paidOn = entry.day;
  if (entry.paidOn && entry.paidOn > today()) throw invalid("paidOn", "The payment date can't be in the future");
};

const view = (e) => ({
  id: String(e._id), type: e.type, category: e.category,
  typeLabel: FINANCE_TYPES[e.type].label, categoryLabel: FINANCE_TYPES[e.type].categories[e.category] || e.category,
  title: e.title, amountPaise: e.amountPaise, day: e.day, paidOn: e.paidOn || null, method: e.method || "",
  party: e.party || "", reference: e.reference || "", note: e.note || "",
  createdByName: e.createdByName || null, updatedByName: e.updatedByName || null, updatedAt: e.updatedAt,
  deletedAt: e.deletedAt || null, deletedByName: e.deletedByName || null,
});

const find = async (id, { trashed }) => {
  const entry = await KidsFinanceEntry.findOne({ _id: id, deletedAt: trashed ? { $ne: null } : null });
  if (!entry) throw new KidsError(404, "NOT_FOUND", trashed ? "That entry is not in the trash." : "Entry not found.");
  return entry;
};

export const report = handle(async (req, res) => {
  res.json({ success: true, ...(await financeReport(reportSchema.parse(req.query))) });
});

export const options = handle(async (req, res) => {
  res.json({
    success: true,
    today: today(),
    types: Object.entries(FINANCE_TYPES).map(([id, t]) => ({ id, label: t.label, canBeUnpaid: Boolean(t.canBeUnpaid), categories: Object.entries(t.categories) })),
    methods: Object.entries(FINANCE_METHODS),
    spendParts: Object.entries(SPEND_PARTS),
  });
});

export const listEntries = handle(async (req, res) => {
  const q = listSchema.parse(req.query);
  const filter = {
    deletedAt: q.trash ? { $ne: null } : null,
    ...(q.type && { type: q.type }),
    ...(q.category && { category: q.category }),
    ...(q.payment && { paidOn: q.payment === "paid" ? { $ne: null } : null }),
    ...((q.from || q.to) && { day: { ...(q.from && { $gte: q.from }), ...(q.to && { $lte: q.to }) } }),
  };
  if (q.search) {
    const pattern = new RegExp(escapeRegex(q.search), "i");
    filter.$or = ["title", "party", "reference", "note"].map((f) => ({ [f]: pattern }));
  }
  const [entries, total, groups, trashed] = await Promise.all([
    KidsFinanceEntry.find(filter).sort({ day: -1, createdAt: -1, _id: -1 }).skip((q.page - 1) * 25).limit(25),
    KidsFinanceEntry.countDocuments(filter),
    KidsFinanceEntry.aggregate([{ $match: filter }, { $group: { _id: "$type", paise: { $sum: "$amountPaise" } } }]),
    KidsFinanceEntry.countDocuments({ deletedAt: { $ne: null } }),
  ]);
  res.json({
    success: true, entries: entries.map(view), total, page: q.page, pages: Math.ceil(total / 25),
    totals: Object.fromEntries(groups.map((g) => [g._id, g.paise])), // everything the filters match, not just this page
    trashed,
  });
});

export const createEntry = handle(async (req, res) => {
  const body = createSchema.parse(req.body);
  // Left out = paid the same day. null = still to be paid.
  const entry = new KidsFinanceEntry({ ...body, paidOn: body.paidOn === undefined ? body.day : body.paidOn, createdByName: req.kidsUser.name });
  check(entry);
  await entry.save();
  res.status(201).json({ success: true, message: "Saved.", entry: view(entry) });
});

export const updateEntry = handle(async (req, res) => {
  const body = updateSchema.parse(req.body);
  const entry = await find(req.params.id, { trashed: false });
  entry.set({ ...body, updatedByName: req.kidsUser.name });
  check(entry);
  await entry.save();
  res.json({ success: true, message: "Changes saved.", entry: view(entry) });
});

export const trashEntry = handle(async (req, res) => {
  const entry = await find(req.params.id, { trashed: false });
  entry.set({ deletedAt: new Date(), deletedByName: req.kidsUser.name });
  await entry.save();
  res.json({ success: true, message: "Moved to the trash." });
});

export const restoreEntry = handle(async (req, res) => {
  const entry = await find(req.params.id, { trashed: true });
  entry.set({ deletedAt: null, deletedByName: undefined, updatedByName: req.kidsUser.name });
  await entry.save();
  res.json({ success: true, message: "Restored.", entry: view(entry) });
});

/* Only from the trash, so one wrong click can't lose a record. */
export const deleteEntry = handle(async (req, res) => {
  const entry = await find(req.params.id, { trashed: true });
  await entry.deleteOne();
  res.json({ success: true, message: "Deleted for good." });
});

/* ---------------- order by order ---------------- */

const VIEWS = {
  all: {},
  missing: { spendSet: false, salesPaise: { $gt: 0 } },
  recorded: { spendSet: true },
  loss: { profitPaise: { $lt: 0 } },
};

export const orderProfit = handle(async (req, res) => {
  const q = orderListSchema.parse(req.query);
  const match = orderMatch(q);
  if (q.search) {
    const pattern = new RegExp(escapeRegex(q.search), "i");
    match.$or = ["orderId", "customer.name", "customer.email", "items.title", "bundle.title"].map((f) => ({ [f]: pattern }));
  }
  const [found] = await KidsOrder.aggregate([
    { $match: match },
    ...ORDER_MONEY,
    { $match: VIEWS[q.view] },
    {
      $facet: {
        rows: [{ $sort: { "payment.paidAt": -1, _id: -1 } }, { $skip: (q.page - 1) * 25 }, { $limit: 25 }],
        totals: [{ $group: { _id: null, count: { $sum: 1 }, salesPaise: { $sum: "$salesPaise" }, spendPaise: { $sum: "$spendPaise" }, profitPaise: { $sum: "$profitPaise" } } }],
      },
    },
  ]);
  const { count = 0, _id, ...totals } = found.totals[0] || { salesPaise: 0, spendPaise: 0, profitPaise: 0 };
  res.json({
    success: true,
    orders: found.rows.map((o) => ({
      orderId: o.orderId, paidAt: o.payment.paidAt, name: o.customer.name, title: itemsTitle(o), kind: o.kind || "digital",
      cancelled: Boolean(o.cancellation?.at),
      amountPaise: o.amountPaise, salesPaise: o.salesPaise, spend: o.spendSet ? o.spend : null, spendPaise: o.spendPaise, profitPaise: o.profitPaise,
      supplierCostPaise: (o.shipments || []).filter((p) => !p.void && p.status !== "cancelled").reduce((t, p) => t + (p.supplier?.costPaise || 0), 0),
    })),
    totals, total: count, page: q.page, pages: Math.ceil(count / 25),
  });
});

const rupeeText = (paise) => `₹${(paise / 100).toFixed(2)}`;

/* Saves (or clears) what one order cost, and notes it in the order's history. */
const writeSpend = async (req, spend) => {
  const order = await KidsOrder.findOne({ orderId: String(req.params.orderId) });
  if (!order) throw new KidsError(404, "NOT_FOUND", "Order not found.");
  if (order.status !== "paid") throw new KidsError(409, "INVALID_STATE", "Only a paid order can have spend.");
  const before = order.spend?.totalPaise;
  const change = `Order spend: ${before === undefined ? "(not set)" : rupeeText(before)} → ${spend ? rupeeText(spend.totalPaise) : "(not set)"}`;
  await KidsOrder.updateOne(
    { _id: order._id },
    {
      ...(spend ? { $set: { spend } } : { $unset: { spend: 1 } }),
      $push: { history: { $each: [{ at: new Date(), by: req.kidsUser._id, byName: req.kidsUser.name, changes: [change] }], $slice: -HISTORY_KEPT } },
    }
  );
  return detail(await KidsOrder.findById(order._id));
};

export const setSpend = handle(async (req, res) => {
  const body = spendSchema.parse(req.body);
  const totalPaise = Object.keys(SPEND_PARTS).reduce((t, k) => t + body[k], 0);
  const order = await writeSpend(req, { ...body, totalPaise, updatedAt: new Date(), updatedByName: req.kidsUser.name });
  res.json({ success: true, message: "Order spend saved.", order });
});

export const clearSpend = handle(async (req, res) => {
  res.json({ success: true, message: "Order spend removed.", order: await writeSpend(req, null) });
});
