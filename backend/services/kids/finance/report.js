/*
  PROFIT AND THE BALANCE SHEET
  Two sources: paid store orders (with the spend an admin set on each) and the entries typed by hand.

  Sales        what buyers paid, less money paid back AND money still owed back, plus kept replacement fees.
  Dates        an order, its refunds and its spend all count on the day the order was paid, so each
               order's profit stays in one period. An entry counts on its own day, paid or not.
  Cash         an order's spend is taken as already paid. An unpaid entry moves no cash.
  Test orders  never mixed with live money. The test view has no hand-typed entries.

  The balance sheet is as of now, and always balances:
  cash + to receive + assets = bills + refunds owed + loans + owner's money + profit so far.
*/
import { FINANCE_TYPES, SPEND_PARTS } from "../../../config/kidsFinance.js";
import KidsFinanceEntry from "../../../models/kids/KidsFinanceEntry.js";
import KidsOrder from "../../../models/kids/KidsOrder.js";
import { OWED_SUM, REFUNDED_SUM } from "../orders/cancellation.js";

const ZONE = "Asia/Kolkata";
export const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: ZONE }).format(new Date());

export const orderMatch = ({ mode, from, to }) => {
  const paidAt = {
    ...(from && { $gte: new Date(`${from}T00:00:00+05:30`) }),
    ...(to && { $lte: new Date(`${to}T23:59:59.999+05:30`) }),
  };
  return { status: "paid", "payment.mode": mode === "test" ? "test" : { $ne: "test" }, ...((from || to) && { "payment.paidAt": paidAt }) };
};

const feeSum = (status) => ({
  $sum: { $map: { input: { $ifNull: ["$returns", []] }, as: "r", in: { $cond: [{ $eq: ["$$r.fee.status", status] }, "$$r.fee.amountPaise", 0] } } },
});

/* Adds each order's money figures. Used by the totals and by the order-by-order list, so they agree. */
export const ORDER_MONEY = [
  { $addFields: { refundedPaise: REFUNDED_SUM, owedPaise: OWED_SUM, feeKeptPaise: feeSum("paid"), feeOwedPaise: feeSum("refund_due"), spendPaise: { $ifNull: ["$spend.totalPaise", 0] } } },
  { $addFields: { salesPaise: { $add: [{ $subtract: ["$amountPaise", { $add: ["$refundedPaise", "$owedPaise"] }] }, "$feeKeptPaise"] } } },
  { $addFields: { profitPaise: { $subtract: ["$salesPaise", "$spendPaise"] }, spendSet: { $ne: [{ $type: "$spend.totalPaise" }, "missing"] } } },
];

const SUMMED = ["amountPaise", "refundedPaise", "owedPaise", "feeKeptPaise", "feeOwedPaise", "salesPaise", "spendPaise", "profitPaise"];

const orderGroups = (match) =>
  KidsOrder.aggregate([
    { $match: match },
    ...ORDER_MONEY,
    {
      $group: {
        _id: { $dateToString: { format: "%Y-%m", date: "$payment.paidAt", timezone: ZONE } },
        orders: { $sum: 1 },
        // An order that earned something but has no spend yet makes profit look better than it is.
        missingSpend: { $sum: { $cond: [{ $and: [{ $not: ["$spendSet"] }, { $gt: ["$salesPaise", 0] }] }, 1, 0] } },
        ...Object.fromEntries(SUMMED.map((f) => [f, { $sum: `$${f}` }])),
        ...Object.fromEntries(Object.keys(SPEND_PARTS).map((f) => [f, { $sum: { $ifNull: [`$spend.${f}`, 0] } }])),
      },
    },
  ]);

const entryGroups = (match) =>
  KidsFinanceEntry.aggregate([
    { $match: { deletedAt: null, ...match } },
    {
      $group: {
        _id: { type: "$type", category: "$category", month: { $substrCP: ["$day", 0, 7] } },
        total: { $sum: "$amountPaise" },
        unpaid: { $sum: { $cond: [{ $eq: [{ $ifNull: ["$paidOn", null] }, null] }, "$amountPaise", 0] } },
      },
    },
  ]);

const add = (rows, field) => rows.reduce((t, r) => t + (r[field] || 0), 0);
const ofType = (rows, type) => rows.filter((r) => r._id.type === type);

const byCategory = (rows, type) => {
  const totals = new Map();
  for (const r of ofType(rows, type)) totals.set(r._id.category, (totals.get(r._id.category) || 0) + r.total);
  return [...totals]
    .map(([id, paise]) => ({ id, label: FINANCE_TYPES[type].categories[id] || id, paise }))
    .sort((a, b) => b.paise - a.paise);
};

const profitAndLoss = (orders, entries) => {
  const sum = Object.fromEntries([...SUMMED, "orders", "missingSpend", ...Object.keys(SPEND_PARTS)].map((f) => [f, add(orders, f)]));
  const otherIncome = byCategory(entries, "income");
  const expenses = byCategory(entries, "expense");
  const otherIncomePaise = add(otherIncome, "paise");
  const expensesPaise = add(expenses, "paise");
  const grossProfitPaise = sum.salesPaise - sum.spendPaise;
  const totalIncomePaise = sum.salesPaise + otherIncomePaise;
  const netProfitPaise = grossProfitPaise + otherIncomePaise - expensesPaise;
  return {
    orders: sum.orders, missingSpend: sum.missingSpend,
    collectedPaise: sum.amountPaise, refundedPaise: sum.refundedPaise, owedBackPaise: sum.owedPaise, replacementFeesPaise: sum.feeKeptPaise,
    salesPaise: sum.salesPaise,
    orderSpendPaise: sum.spendPaise,
    orderSpend: Object.entries(SPEND_PARTS).map(([id, label]) => ({ id, label, paise: sum[id] })),
    grossProfitPaise,
    otherIncome, otherIncomePaise, expenses, expensesPaise,
    totalIncomePaise,
    totalCostPaise: sum.spendPaise + expensesPaise,
    netProfitPaise,
    marginPercent: totalIncomePaise > 0 ? Math.round((netProfitPaise * 1000) / totalIncomePaise) / 10 : null,
  };
};

const balanceSheet = (orders, entries) => {
  const pnl = profitAndLoss(orders, entries);
  const total = (type) => add(ofType(entries, type), "total");
  const unpaid = (type) => add(ofType(entries, type), "unpaid");
  const paid = (type) => total(type) - unpaid(type);
  const feeOwed = add(orders, "feeOwedPaise");

  const fromOrdersPaise = add(orders, "amountPaise") - add(orders, "refundedPaise") + add(orders, "feeKeptPaise") + feeOwed;
  const moves = {
    fromOrdersPaise,
    orderSpendPaise: -add(orders, "spendPaise"),
    otherIncomePaise: paid("income"),
    expensesPaise: -paid("expense"),
    assetsBoughtPaise: -paid("asset"),
    ownerInPaise: total("owner_in"),
    ownerOutPaise: -total("owner_out"),
    loanInPaise: total("loan_in"),
    loanRepaidPaise: -total("loan_repaid"),
  };

  const assets = { cashPaise: Object.values(moves).reduce((a, b) => a + b, 0), receivablePaise: unpaid("income"), fixedPaise: total("asset") };
  const liabilities = {
    billsPaise: unpaid("expense") + unpaid("asset"),
    refundsOwedPaise: add(orders, "owedPaise") + feeOwed,
    loansPaise: total("loan_in") - total("loan_repaid"),
  };
  const equity = { ownerPaise: total("owner_in") - total("owner_out"), profitPaise: pnl.netProfitPaise };
  const sumOf = (group) => Object.values(group).reduce((a, b) => a + b, 0);
  const totals = { assetsPaise: sumOf(assets), liabilitiesPaise: sumOf(liabilities), equityPaise: sumOf(equity) };
  return {
    assets, liabilities, equity, ...totals,
    differencePaise: totals.assetsPaise - totals.liabilitiesPaise - totals.equityPaise, // always 0
    cashMoves: moves,
  };
};

const monthly = (orders, entries) => {
  const months = new Map();
  const at = (month) => {
    if (!months.has(month)) months.set(month, { month, salesPaise: 0, otherIncomePaise: 0, orderSpendPaise: 0, expensesPaise: 0 });
    return months.get(month);
  };
  for (const o of orders) {
    const row = at(o._id);
    row.salesPaise += o.salesPaise;
    row.orderSpendPaise += o.spendPaise;
  }
  for (const e of entries) {
    if (e._id.type === "income") at(e._id.month).otherIncomePaise += e.total;
    if (e._id.type === "expense") at(e._id.month).expensesPaise += e.total;
  }
  return [...months.values()]
    .map((m) => ({ ...m, profitPaise: m.salesPaise + m.otherIncomePaise - m.orderSpendPaise - m.expensesPaise }))
    .sort((a, b) => b.month.localeCompare(a.month));
};

export const financeReport = async ({ mode, from, to }) => {
  const days = { ...(from && { $gte: from }), ...(to && { $lte: to }) };
  const handTyped = mode !== "test";
  const [orders, entries, allOrders, allEntries, testOrders] = await Promise.all([
    orderGroups(orderMatch({ mode, from, to })),
    handTyped ? entryGroups(from || to ? { day: days } : {}) : [],
    orderGroups(orderMatch({ mode })),
    handTyped ? entryGroups({}) : [],
    KidsOrder.exists({ status: "paid", "payment.mode": "test" }),
  ]);
  return {
    mode, from: from || null, to: to || null,
    hasTest: Boolean(testOrders),
    profitAndLoss: profitAndLoss(orders, entries),
    months: monthly(orders, entries),
    balanceSheet: { asOf: today(), ...balanceSheet(allOrders, allEntries) },
  };
};
