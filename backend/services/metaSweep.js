import Order from "../models/Order.js";
import MemoryOrder from "../models/memory/MemoryOrder.js";
import { capiEnabled } from "./metaCapi.js";
import { sendBookPurchase } from "./books/metaPurchase.js";
import { sendPurchase as sendMemoryPurchase } from "./memory/metaCapi.js";
import CaseOrder from "../models/caseFiles/CaseOrder.js";
import KidsOrder from "../models/kids/KidsOrder.js";
import { sendKidsPurchase } from "./kids/metaPurchase.js";
import { sendCasePurchase } from "./caseFiles/metaPurchase.js";

/*
  SAFETY NET: no Meta-ad sale goes unreported.
  Finds paid, Meta-attributed orders the server has not yet reported (Meta was down, the server restarted mid-send, an order was
  paid before this feature existed) and sends them. Meta only accepts events up to 7 days old, so only the last 6 days are tried.
  Re-sending is harmless: the event id (`purchase_<orderId>`) is the same as the browser's, so Meta dedupes.
*/
const WINDOW_MS = 6 * 24 * 60 * 60 * 1000;
const SETTLE_MS = 2 * 60 * 1000; // leave a just-paid order to its own send first

export const resendMissedMetaPurchases = async () => {
  if (!capiEnabled()) return { books: 0, memories: 0, cases: 0, kids: 0 };
  const since = new Date(Date.now() - WINDOW_MS);
  const settled = new Date(Date.now() - SETTLE_MS);

  const books = await Order.find({
    orderStatus: "PAID",
    "metadata.attribution.platform": "meta",
    // Opted-out buyers keep the "meta" label for our own reports but are never sent; leave them out so they
    // can't fill the 50-order batch on every run.
    "metadata.attribution.adConsent": { $ne: false },
    "metadata.metaPurchaseSentAt": null,
    "payment.paidAt": { $gte: since, $lte: settled },
  }).limit(50);
  let sentBooks = 0;
  for (const o of books) if (await sendBookPurchase(o)) sentBooks++;

  const mems = await MemoryOrder.find({
    status: "paid",
    "attribution.platform": "meta",
    "attribution.adConsent": { $ne: false },
    metaPurchaseSentAt: null,
    paidAt: { $gte: since, $lte: settled },
  }).limit(50);
  let sentMem = 0;
  for (const o of mems) if (await sendMemoryPurchase(o)) sentMem++;

  const cases = await CaseOrder.find({
    status: "PAID",
    mode: "live",
    blocked: false,
    "attribution.platform": "meta",
    "attribution.adConsent": { $ne: false },
    metaPurchaseSentAt: null,
    paidAt: { $gte: since, $lte: settled },
  }).limit(50);
  let sentCases = 0;
  for (const o of cases) if (await sendCasePurchase(o)) sentCases++;

  const kids = await KidsOrder.find({
    status: "paid",
    amountPaise: { $gt: 0 },
    "attribution.platform": "meta",
    "attribution.adConsent": { $ne: false },
    metaPurchaseSentAt: null,
    "payment.paidAt": { $gte: since, $lte: settled },
  }).limit(50);
  let sentKids = 0;
  for (const o of kids) if (await sendKidsPurchase(o)) sentKids++;

  if (sentBooks || sentMem || sentCases || sentKids) console.log(`[meta-capi] sweep re-sent ${sentBooks} book, ${sentMem} memories, ${sentCases} case and ${sentKids} kids purchase(s)`);
  return { books: sentBooks, memories: sentMem, cases: sentCases, kids: sentKids };
};
