/*
  Kids orders (integration): real routes, real Razorpay and Cashfree adapters (signature checks included),
  real email queue code. Only the outside world is fake: both gateways' HTTP APIs, SQS, the mail
  provider, S3 and Redis. Nothing leaves the machine.
  Run: npm run test:kids
*/
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import redisServer from "./fakeRedis.mjs";

Object.assign(process.env, {
  MONGO_URI: "mongodb://x/x", JWT_SECRET: "0123456789012345678901234567890123456789",
  UPSTASH_REDIS_REST_URL: `http://127.0.0.1:${redisServer.address().port}`, UPSTASH_REDIS_REST_TOKEN: "fake",
  FRONTEND_URL: "http://localhost:5173", KIDS_FRONTEND_URL: "https://kids.example.test", BACKEND_URL: "https://api.example.test",
  COOKIE_SECURE: "false", BCRYPT_ROUNDS: "6", KIDS_LOGIN_OTP_ROLES: "", KIDS_PRODUCT_NAME: "kids",
  AMAZON_ACCESS_KEY_ID: "AKIDEXAMPLE", AMAZON_SECRET_ACCESS_KEY: "secret", AMAZON_REGION: "ap-south-1",
  S3_REGION: "ap-south-1", S3_BUCKET_NAME: "test-bucket", S3_KEY_PREFIX: "", MEDIA_CDN_DOMAIN: "",
  PAYMENT_GATEWAY: "razorpay", KIDS_PAYMENT_GATEWAY: "",
  RAZORPAY_KEY_ID: "rzp_test_abc", RAZORPAY_KEY_SECRET: "rzp_secret", RAZORPAY_WEBHOOK_SECRET: "rzp_hook",
  CASHFREE_APP_ID: "cf_app", CASHFREE_SECRET_KEY: "cf_secret", CASHFREE_ENV: "sandbox", CASHFREE_API_VERSION: "2025-01-01",
  SQS_EMAIL_QUEUE_NAME: "", SQS_EMAIL_QUEUE_URL: "", MAIL_QUEUE_ENABLED: "true",
  MAIL_PROVIDER: "resend", RESEND_API_KEY: "re_test", MAILTRAP_TOKEN: "", MAIL_DISABLE_SEND: "false",
  MAIL_WORKER_RATE_PER_SEC: "1000", KIDS_MAIL_QUEUE_WAIT_SECONDS: "1",
  // Most tests read the mail from the fake Resend and drive the queue by hand; the real defaults have tests of their own.
  KIDS_MAIL_PROVIDER: "resend", KIDS_MAIL_USE_QUEUE: "true", NODE_ENV: "test",
});

/* ---------- fake gateways (both SDKs speak through axios) ---------- */
const gateway = { orders: new Map(), calls: [], down: false, refunds: [], refundMode: "ok" };
const fakeHttp = async (config) => {
  const url = new URL(config.url, config.baseURL);
  const body = config.data ? (typeof config.data === "string" ? (() => { try { return JSON.parse(config.data); } catch { return Object.fromEntries(new URLSearchParams(config.data)); } })() : config.data) : null;
  gateway.calls.push({ host: url.host, path: url.pathname, body });
  const answer = (data, status = 200) => {
    const response = { data, status, statusText: "OK", headers: {}, config, request: {} };
    if (status >= 400) return Promise.reject(Object.assign(new Error("gateway error"), { response, config, isAxiosError: true }));
    return Promise.resolve(response);
  };
  if (gateway.down) return answer({ message: "down" }, 503);
  if (gateway.slowMs) await new Promise((r) => setTimeout(r, gateway.slowMs));
  if (url.host === "api.razorpay.com") {
    if (url.pathname === "/v1/orders") {
      const id = `order_${gateway.orders.size + 1}`;
      gateway.orders.set(id, { amount: Number(body.amount), payments: [] });
      return answer({ id, amount: Number(body.amount), currency: body.currency });
    }
    const list = /^\/v1\/orders\/([^/]+)\/payments$/.exec(url.pathname);
    if (list) return answer({ items: gateway.orders.get(list[1]).payments });
    const refunds = /^\/v1\/payments\/([^/]+)\/refunds?$/.exec(url.pathname);
    if (refunds) {
      if ((config.method || "").toLowerCase() === "get") return answer({ items: gateway.refunds.filter((r) => r.payment_id === refunds[1]) });
      if (gateway.refundMode === "refuse") return answer({ error: { description: "Not enough balance" } }, 400);
      if (gateway.refundMode === "lost") return answer({ message: "timeout" }, 504); // never reached the gateway
      const refund = { id: `rfnd_${gateway.refunds.length + 1}`, payment_id: refunds[1], amount: Number(body.amount), receipt: body.receipt, status: gateway.refundMode === "slow" ? "pending" : "processed" };
      gateway.refunds.push(refund);
      if (gateway.refundMode === "answer-lost") return answer({ message: "timeout" }, 504); // made, but we never heard
      return answer(refund);
    }
    const one = /^\/v1\/payments\/([^/]+)$/.exec(url.pathname);
    if (one) return answer([...gateway.orders.values()].flatMap((o) => o.payments).find((p) => p.id === one[1]));
  }
  if (url.host === "sandbox.cashfree.com") {
    if (url.pathname === "/pg/orders") {
      gateway.orders.set(body.order_id, { amount: Math.round(body.order_amount * 100), payments: [], body });
      return answer({ payment_session_id: "session_abc" });
    }
    const list = /^\/pg\/orders\/([^/]+)\/payments$/.exec(url.pathname);
    if (list) return answer(gateway.orders.get(decodeURIComponent(list[1])).payments);
  }
  return answer({ message: `unexpected ${url}` }, 404);
};
const require = createRequire(import.meta.url);
require(require.resolve("axios", { paths: [require.resolve("razorpay")] })).defaults.adapter = fakeHttp;
(await import("axios")).default.defaults.adapter = fakeHttp;

const rzpPay = (orderId, { amount, status = "captured" } = {}) => {
  const order = gateway.orders.get(orderId);
  const payment = { id: `pay_${crypto.randomBytes(5).toString("hex")}`, order_id: orderId, amount: amount ?? order.amount, currency: "INR", status, method: "upi" };
  order.payments.push(payment);
  return {
    razorpay_payment_id: payment.id, razorpay_order_id: orderId,
    razorpay_signature: crypto.createHmac("sha256", "rzp_secret").update(`${orderId}|${payment.id}`).digest("hex"),
  };
};

/* ---------- fake SQS + mail provider (both use fetch) ---------- */
const sqs = { messages: [], deleted: [], down: false };
const mails = [];
let mailDown = false;
let mailError = null; // the exact words the fake provider refuses with
const sesMails = [];
let sesUp = false;
let mailSizeCap = null; // the most attachments the fake provider accepts
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const target = String(url);
  const json = (o, status = 200) => new Response(JSON.stringify(o), { status });
  if (target.startsWith("https://sqs.")) {
    const action = init.headers["x-amz-target"].replace("AmazonSQS.", "");
    const body = JSON.parse(init.body);
    if (sqs.down) return json({ message: "sqs down" }, 500);
    if (action === "GetQueueUrl") return json({ QueueUrl: `https://sqs.ap-south-1.amazonaws.com/1/${body.QueueName}` });
    if (action === "SendMessage") { sqs.messages.push(body.MessageBody); return json({ MessageId: `m${sqs.messages.length}` }); }
    if (action === "DeleteMessage") sqs.deleted.push(body.ReceiptHandle);
    if (action === "GetQueueAttributes") return json({ Attributes: {} });
    return json({});
  }
  if (target.startsWith("https://email.ap-south-1.amazonaws.com")) {
    if (!sesUp) return json({ message: "provider down" }, 500);
    sesMails.push(JSON.parse(init.body));
    return json({ MessageId: `ses${sesMails.length}` });
  }
  if (target.startsWith("https://api.resend.com")) {
    if (mailError) return json({ message: mailError }, 403);
    if (mailDown) return json({ message: "provider down" }, 500);
    if (mailSizeCap !== null && (JSON.parse(init.body).attachments || []).length > mailSizeCap) return json({ message: "Message is too large" }, 413);
    mails.push(JSON.parse(init.body));
    return json({ id: `r${mails.length}` });
  }
  return realFetch(url, init);
};

/* ---------- fake S3 ---------- */
const { S3Client } = await import("@aws-sdk/client-s3");
const { Readable } = await import("node:stream");
const bucket = new Map();
S3Client.prototype.send = async (command) => {
  const name = command.constructor.name;
  const key = command.input.Key;
  if (name === "GetObjectCommand") { const body = bucket.get(key); if (!body) throw new Error("NoSuchKey"); return { ContentLength: body.length, Body: Readable.from([body]) }; }
  if (name === "HeadObjectCommand") {
    const body = bucket.get(key);
    if (!body) throw Object.assign(new Error("NotFound"), { name: "NotFound" });
    return { ContentLength: body.length, ContentType: "application/pdf" };
  }
  if (name === "DeleteObjectCommand") { bucket.delete(key); return {}; }
  throw new Error(`unexpected S3 ${name}`);
};

const { MongoMemoryServer } = await import("mongodb-memory-server");
const mongod = await MongoMemoryServer.create();
const mongoose = (await import("mongoose")).default;
await mongoose.connect(mongod.getUri());

const express = (await import("express")).default;
const { default: kidsRoutes } = await import("../../routes/kids/kidsRoutes.js");
const { kidsPaymentWebhook } = await import("../../controllers/kids/orders/buyerController.js");
const { default: KidsUser } = await import("../../models/kids/KidsUser.js");
const { default: KidsBook } = await import("../../models/kids/KidsBook.js");
const { default: KidsOrder } = await import("../../models/kids/KidsOrder.js");
const { checkOpenOrders } = await import("../../services/kids/orders/checkout.js");
const { checkOpenRefunds } = await import("../../services/kids/orders/cancellation.js");
const { sendWaitingEmails, sendOrderEmail, planAttachments } = await import("../../services/kids/orders/orderMail.js");
const { processMessage } = await import("../../services/mail/mailWorker.js");
const { deleteUnusedFiles } = await import("../../services/kids/catalog/media.js");
const { hashPassword } = await import("../../utils/authUtils.js");
await Promise.all(Object.values(mongoose.models).map((m) => m.init()));

const app = express();
app.post("/api/kids/payments/webhook/:gateway", express.raw({ type: "*/*" }), kidsPaymentWebhook);
app.use(express.json());
app.use("/api/kids", kidsRoutes);
const server = app.listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const BASE = `http://127.0.0.1:${server.address().port}/api/kids`;

const request = async (method, path, { body, token, headers, raw } = {}) => {
  const res = await realFetch(BASE + path, {
    method,
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers },
    body: raw ?? (body ? JSON.stringify(body) : undefined),
  });
  return { status: res.status, body: await res.json() };
};
const PASS = "Correct#Pass1";
let people = 0;
const person = async (extra = {}) => {
  const email = `p${++people}@example.com`;
  await KidsUser.create({ name: "Asha Parent", email, mobile: "9876543210", passwordHash: await hashPassword(PASS), ...extra });
  const token = (await request("POST", "/auth/login", { body: { email, password: PASS } })).body.token;
  const call = (method, path, body) => request(method, path, { body, token });
  return { email, call };
};
const admin = await person({ role: "admin" });

let books = 0;
const makeBook = async ({ price = 14900, sizes = [1000], ...digital } = {}) => {
  const n = ++books;
  const files = sizes.map((size, i) => {
    const key = `kids/catalog/ebook/book${n}-${i}.pdf`;
    bucket.set(key, Buffer.alloc(size, 65));
    return { key, fileName: `book${n}-part${i + 1}.pdf`, title: `Part ${i + 1}`, contentType: "application/pdf", size };
  });
  return KidsBook.create({
    title: `Book ${n}`, slug: `book-${n}`, status: "published", createdBy: new mongoose.Types.ObjectId(),
    formats: { digital: { enabled: true, pricePaise: price, mrpPaise: 19900, files, maxDownloads: 3, ...digital } },
  });
};

const ok = (r, status = 200) => { assert.equal(r.status, status, JSON.stringify(r.body).slice(0, 600)); return r.body; };
const fails = (r, status, code) => { assert.equal(r.status, status, JSON.stringify(r.body).slice(0, 600)); assert.equal(r.body.code, code, JSON.stringify(r.body)); return r.body; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (check, what) => { for (let i = 0; i < 100; i++) { if (await check()) return; await sleep(30); } throw new Error(`timed out: ${what}`); };
const dbOrder = (orderId) => KidsOrder.findOne({ orderId });
const settings = (email, extra = {}) => admin.call("PATCH", "/admin/settings", { ...extra, ...(email && { email }) }).then((r) => ok(r));

const buy = async (buyer, book, body = {}) => ok(await buyer.call("POST", "/orders", { slug: book.slug, ...body }), 201);
const paidOrder = async (buyer, book) => {
  const started = await buy(buyer, book);
  const proof = rzpPay(started.checkout.orderId);
  assert.equal(ok(await buyer.call("POST", `/orders/${started.orderId}/verify`, { payload: proof })).state, "paid");
  return started;
};

let failures = 0;
const t = async (name, fn) => {
  gateway.down = false; gateway.slowMs = 0; gateway.refundMode = "ok"; mailDown = false; mailError = null; mailSizeCap = null; sesUp = false; sqs.down = false;
  try { await fn(); console.log(`PASS  ${name}`); }
  catch (e) { failures++; console.log(`FAIL  ${name}\n      → ${e.message.split("\n").slice(0, 8).join("\n        ")}`); }
};

await t("sign-in is required; admin pages refuse buyers", async () => {
  for (const [m, p] of [["POST", "/orders"], ["GET", "/library"], ["GET", "/library/owned?slug=x"], ["GET", "/admin/orders"], ["PATCH", "/admin/settings"]]) {
    assert.equal((await request(m, p)).status, 401, p);
  }
  const buyer = await person();
  for (const [m, p] of [["GET", "/admin/orders"], ["GET", "/admin/settings"], ["PATCH", "/admin/settings"], ["POST", "/admin/orders/x/resend-email"]]) {
    assert.equal((await buyer.call(m, p, m === "GET" ? undefined : {})).status, 403, p);
  }
});

await t("razorpay: the price comes from the database; the order is paid only after signature AND gateway agree", async () => {
  const buyer = await person();
  const book = await makeBook();
  fails(await buyer.call("POST", "/orders", { slug: book.slug, amountPaise: 1 }), 400, "VALIDATION_ERROR");
  const started = await buy(buyer, book);
  assert.equal(started.checkout.type, "razorpay");
  assert.equal(started.checkout.amount, 14900);
  assert.equal(started.checkout.keyId, "rzp_test_abc");
  assert.equal(started.checkout.name, "kids");
  assert.ok(!JSON.stringify(started).includes("rzp_secret"));

  const verify = (payload) => buyer.call("POST", `/orders/${started.orderId}/verify`, payload ? { payload } : {});
  assert.equal(ok(await verify()).state, "pending", "nothing paid yet");
  const proof = rzpPay(started.checkout.orderId);
  assert.equal(ok(await verify({ ...proof, razorpay_signature: "0".repeat(64) })).state, "failed");
  assert.equal((await dbOrder(started.orderId)).status, "created", "a forged proof doesn't spoil the real order");

  const done = ok(await verify(proof));
  assert.equal(done.state, "paid");
  assert.equal(done.order.files.length, 1);
  assert.ok(!JSON.stringify(done).includes("kids/catalog/ebook"), "no storage keys to the buyer");
  ok(await verify(proof));
  ok(await verify());
  assert.equal((await KidsBook.findById(book._id)).stats.unitsSold, 1, "counted once");
  const saved = await dbOrder(started.orderId);
  assert.equal(saved.payment.mode, "test");
  assert.equal(saved.payment.confirmedBy, "browser");
});

await t("check payment: says what the bank has, shares one gateway call between taps, and never hangs", async () => {
  const buyer = await person();
  const started = await buy(buyer, await makeBook());
  const verify = () => buyer.call("POST", `/orders/${started.orderId}/verify`, {});
  assert.deepEqual((({ state, progress }) => [state, progress])(ok(await verify())), ["pending", "none"]);
  rzpPay(started.checkout.orderId, { status: "authorized" });
  assert.equal(ok(await verify()).progress, "processing");

  const asked = () => gateway.calls.filter((c) => c.path === `/v1/orders/${started.checkout.orderId}/payments`).length;
  gateway.slowMs = 200;
  let before = asked();
  (await Promise.all([verify(), verify(), verify()])).forEach((r) => assert.equal(ok(r).state, "pending"));
  assert.equal(asked() - before, 1, "three taps, one question to the gateway");

  process.env.KIDS_PAYMENT_CHECK_TIMEOUT_MS = "300";
  gateway.slowMs = 1500;
  const from = Date.now();
  fails(await verify(), 504, "GATEWAY_SLOW");
  assert.ok(Date.now() - from < 1200, `answered in ${Date.now() - from} ms`);
  delete process.env.KIDS_PAYMENT_CHECK_TIMEOUT_MS;
  gateway.slowMs = 0;
  await sleep(1600); // let the slow answer finish
  rzpPay(started.checkout.orderId);
  assert.equal(ok(await verify()).state, "paid");
});

await t("My orders: the newest payments are checked together; a slow gateway doesn't hold up the list", async () => {
  const buyer = await person();
  const all = [];
  for (let i = 0; i < 6; i += 1) all.push(await buy(buyer, await makeBook()));
  const newest = all.at(-1);
  rzpPay(newest.checkout.orderId);

  gateway.slowMs = 4000; // far slower than the page is willing to wait
  const from = Date.now();
  ok(await buyer.call("GET", "/library"));
  assert.ok(Date.now() - from < 3500, `the list came in ${Date.now() - from} ms`);
  await sleep(2600); // the check carries on by itself
  gateway.slowMs = 0;
  assert.equal((await dbOrder(newest.orderId)).status, "paid", "the one just paid is among those checked");

  // The button asks again at once, five at a time and together.
  await KidsOrder.updateMany({ orderId: { $in: all.map((o) => o.orderId) } }, { $unset: { "payment.lastCheckedAt": 1 } });
  rzpPay(all[3].checkout.orderId);
  rzpPay(all[4].checkout.orderId, { status: "authorized" });
  await KidsOrder.updateOne({ orderId: all[3].orderId }, { status: "failed" }); // the gateway had called this try failed
  gateway.slowMs = 400;
  const started = Date.now();
  const result = ok(await buyer.call("POST", "/library/check-payments"));
  assert.ok(Date.now() - started < 1400, `five checks took ${Date.now() - started} ms`);
  assert.deepEqual(result, { success: true, found: 5, paid: 1, processing: 1, unreachable: 0 });
  assert.equal((await dbOrder(all[3].orderId)).status, "paid");
  // A second tap straight away doesn't ask the gateway again.
  const calls = gateway.calls.length;
  ok(await buyer.call("POST", "/library/check-payments"));
  assert.equal(gateway.calls.length, calls);
  assert.equal((await request("POST", "/library/check-payments")).status, 401);
});

await t("a different amount at the gateway is never accepted", async () => {
  const buyer = await person();
  const started = await buy(buyer, await makeBook());
  const r = ok(await buyer.call("POST", `/orders/${started.orderId}/verify`, { payload: rzpPay(started.checkout.orderId, { amount: 100 }) }));
  assert.equal(r.state, "failed");
  assert.notEqual((await dbOrder(started.orderId)).status, "paid");
});

await t("one buyer can't see, confirm or download another's order", async () => {
  const owner = await person();
  const other = await person();
  const book = await makeBook();
  const started = await paidOrder(owner, book);
  const fileId = String(book.formats.digital.files[0]._id);
  fails(await other.call("POST", `/orders/${started.orderId}/verify`, {}), 404, "NOT_FOUND");
  fails(await other.call("POST", `/library/${started.orderId}/files/${fileId}/download`), 404, "NOT_FOUND");
  assert.equal(ok(await other.call("GET", "/library")).purchases.length, 0);
  assert.equal(ok(await other.call("GET", `/library/owned?slug=${book.slug}`)).owned, false);
  assert.equal(ok(await owner.call("GET", `/library/owned?slug=${book.slug}`)).owned, true);
  fails(await owner.call("POST", "/orders", { slug: book.slug }), 409, "ALREADY_OWNED");
});

const sign = (secret, text, encoding = "hex") => crypto.createHmac("sha256", secret).update(text).digest(encoding);

await t("razorpay webhook: bad signature refused; a good one settles a buyer who closed the page", async () => {
  const buyer = await person();
  const started = await buy(buyer, await makeBook());
  rzpPay(started.checkout.orderId);
  const raw = JSON.stringify({ event: "payment.captured", payload: { payment: { entity: { order_id: started.checkout.orderId } } } });
  const hook = (signature) => request("POST", "/payments/webhook/razorpay", { raw, headers: { "x-razorpay-signature": signature } });
  assert.equal((await hook("bad")).status, 400);
  assert.equal((await dbOrder(started.orderId)).status, "created");
  assert.equal((await hook(sign("rzp_hook", raw))).status, 200);
  assert.equal((await hook(sign("rzp_hook", raw))).status, 200, "repeats are harmless");
  assert.equal((await dbOrder(started.orderId)).payment.confirmedBy, "webhook");
  assert.equal((await request("POST", "/payments/webhook/payu", { raw })).status, 404);
});

await t("cashfree: preference honoured, mobile asked once, return goes to the website, webhook works", async () => {
  const buyer = await person({ mobile: undefined });
  const book = await makeBook();
  // A digital order needs a mobile number too, whichever gateway takes the money.
  fails(await buyer.call("POST", "/orders", { slug: book.slug, gateway: "razorpay" }), 400, "PHONE_REQUIRED");
  fails(await buyer.call("POST", "/orders", { slug: book.slug, gateway: "cashfree" }), 400, "PHONE_REQUIRED");
  fails(await buyer.call("POST", "/orders", { slug: book.slug, gateway: "cashfree", phone: "123" }), 400, "VALIDATION_ERROR");
  const started = await buy(buyer, book, { gateway: "cashfree", phone: "9876543210" });
  assert.equal(started.gateway, "cashfree");
  assert.deepEqual(started.checkout, { type: "cashfree", paymentSessionId: "session_abc", environment: "sandbox" });
  const sent = gateway.orders.get(started.orderId).body;
  assert.equal(sent.order_amount, 149);
  assert.match(sent.order_meta.return_url, /^https:\/\/kids\.example\.test\/payment\/result\?order=KID_/);
  assert.equal(sent.order_meta.notify_url, "https://api.example.test/api/kids/payments/webhook/cashfree");
  assert.equal((await KidsUser.findOne({ email: buyer.email })).mobile, "9876543210");

  gateway.orders.get(started.orderId).payments.push({ cf_payment_id: 777, payment_status: "SUCCESS", payment_amount: 149, payment_currency: "INR", payment_group: "upi" });
  const raw = JSON.stringify({ data: { order: { order_id: started.orderId }, payment: { payment_status: "SUCCESS" } } });
  const stamp = String(Date.now());
  const hook = (signature) => request("POST", "/payments/webhook/cashfree", { raw, headers: { "x-webhook-signature": signature, "x-webhook-timestamp": stamp } });
  assert.equal((await hook("bad")).status, 400);
  assert.equal((await hook(sign("cf_secret", stamp + raw, "base64"))).status, 200);
  assert.equal((await dbOrder(started.orderId)).status, "paid");
});

await t("an unknown gateway preference falls back to the .env; a gateway outage leaves a clear failed order", async () => {
  const buyer = await person();
  assert.equal((await buy(buyer, await makeBook(), { gateway: "payu" })).gateway, "razorpay");
  gateway.down = true;
  const book = await makeBook();
  const r = await buyer.call("POST", "/orders", { slug: book.slug });
  assert.equal(r.status, 502, JSON.stringify(r.body));
  assert.equal((await KidsOrder.findOne({ "items.book": book._id })).status, "failed");
});

await t("background check settles payments nobody reported (paid, then closed the page)", async () => {
  const buyer = await person();
  const started = await buy(buyer, await makeBook());
  rzpPay(started.checkout.orderId);
  await KidsOrder.collection.updateOne({ orderId: started.orderId }, { $set: { createdAt: new Date(Date.now() - 5 * 60000) } });
  assert.ok((await checkOpenOrders()) >= 1);
  assert.equal((await dbOrder(started.orderId)).payment.confirmedBy, "background");
});

await t("free book: no gateway at all, straight to the library", async () => {
  const buyer = await person();
  const before = gateway.calls.length;
  const started = await buy(buyer, await makeBook({ price: 0, isFree: true }));
  assert.equal(started.status, "paid");
  assert.equal(started.checkout, null);
  assert.equal(gateway.calls.length, before);
});

await t("not for sale: draft, printed-only, under Rs 1, and when digital sales are switched off", async () => {
  const buyer = await person();
  const draft = await makeBook(); await KidsBook.updateOne({ _id: draft._id }, { status: "draft" });
  fails(await buyer.call("POST", "/orders", { slug: draft.slug }), 404, "NOT_FOUND");
  const off = await makeBook({ enabled: false });
  fails(await buyer.call("POST", "/orders", { slug: off.slug }), 409, "NOT_FOR_SALE");
  fails(await buyer.call("POST", "/orders", { slug: (await makeBook({ price: 50 })).slug }), 409, "NOT_FOR_SALE");
  const book = await makeBook();
  assert.equal(ok(await request("GET", `/store/books/${book.slug}`)).book.digital.canBuy, true);
  await settings(null, { digitalSalesEnabled: false });
  assert.equal(ok(await request("GET", `/store/books/${book.slug}`)).book.digital.canBuy, false);
  fails(await buyer.call("POST", "/orders", { slug: book.slug }), 409, "NOT_FOR_SALE");
  await settings(null, { digitalSalesEnabled: true });
});

await t("downloads: short-lived private link, limit holds under parallel taps, admin can reset, revoke and restore", async () => {
  const buyer = await person();
  const book = await makeBook();
  const { orderId } = await paidOrder(buyer, book);
  const fileId = String(book.formats.digital.files[0]._id);
  const get = () => buyer.call("POST", `/library/${orderId}/files/${fileId}/download`);
  const first = ok(await get());
  assert.match(first.url, /X-Amz-Expires=900/);
  assert.match(decodeURIComponent(first.url), /response-content-disposition=attachment/);
  assert.equal(first.downloadsLeft, 2);
  const results = await Promise.all(Array.from({ length: 8 }, get));
  assert.equal(results.filter((r) => r.status === 200).length, 2);
  fails(await get(), 403, "DOWNLOAD_LIMIT");
  assert.equal(ok(await buyer.call("GET", "/library")).purchases[0].files[0].downloadsLeft, 0);
  ok(await admin.call("POST", `/admin/orders/${orderId}/reset-downloads`));
  ok(await get());
  fails(await admin.call("PATCH", `/admin/orders/${orderId}/access`, { action: "revoke" }), 400, "VALIDATION_ERROR");
  ok(await admin.call("PATCH", `/admin/orders/${orderId}/access`, { action: "revoke", reason: "Refunded" }));
  fails(await get(), 403, "ACCESS_REMOVED");
  assert.equal(ok(await buyer.call("GET", "/library")).purchases[0].files.length, 0);
  ok(await admin.call("PATCH", `/admin/orders/${orderId}/access`, { action: "restore" }));
  ok(await get());
});

await t("limited access expires; the buyer can then buy again", async () => {
  const buyer = await person();
  const book = await makeBook({ accessDays: 30 });
  const { orderId } = await paidOrder(buyer, book);
  const days = ((await dbOrder(orderId)).access.expiresAt - Date.now()) / 86400000;
  assert.ok(days > 29.9 && days < 30.1);
  await KidsOrder.updateOne({ orderId }, { "access.expiresAt": new Date(Date.now() - 1000) });
  fails(await buyer.call("POST", `/library/${orderId}/files/${book.formats.digital.files[0]._id}/download`), 403, "ACCESS_EXPIRED");
  await buy(buyer, book);
});

await t("bought files stay: the buyer keeps the version paid for, and it is never deleted", async () => {
  const buyer = await person();
  const book = await makeBook();
  const oldKey = book.formats.digital.files[0].key;
  const { orderId } = await paidOrder(buyer, book);
  await KidsBook.updateOne({ _id: book._id }, { "formats.digital.files": [] });
  await deleteUnusedFiles([oldKey]);
  assert.ok(bucket.has(oldKey));
  assert.equal((await dbOrder(orderId)).items[0].files[0].key, oldKey);
});

await t("paying twice for the same book is flagged for refund", async () => {
  const buyer = await person();
  const book = await makeBook();
  const a = await buy(buyer, book);
  const b = await buy(buyer, book);
  for (const o of [a, b]) ok(await buyer.call("POST", `/orders/${o.orderId}/verify`, { payload: rzpPay(o.checkout.orderId) }));
  assert.equal((await dbOrder(b.orderId)).duplicateOf, a.orderId);
});

await t("settings: email is on from the start and can be switched off; bad values are refused", async () => {
  const s = ok(await admin.call("GET", "/admin/settings")).settings;
  assert.deepEqual([s.email.sendAfterPurchase, s.email.attachFiles, s.email.maxAttachmentMb], [true, true, 15]);
  assert.equal(s.server.gateway, "razorpay");
  assert.ok(!JSON.stringify(s).includes("secret"));
  fails(await admin.call("PATCH", "/admin/settings", { email: { maxAttachmentMb: 50 } }), 400, "VALIDATION_ERROR");
  fails(await admin.call("PATCH", "/admin/settings", { email: { supportEmail: "nope" } }), 400, "VALIDATION_ERROR");
  await settings({ sendAfterPurchase: false });
  const before = mails.length;
  const buyer = await person();
  const { orderId } = await paidOrder(buyer, await makeBook());
  await sleep(150);
  assert.equal(mails.length, before);
  assert.equal((await dbOrder(orderId)).email.status, "off");
});

await t("email on, no queue: the book is attached and sent to the buyer once", async () => {
  await settings({ sendAfterPurchase: true, attachFiles: true, supportEmail: "help@example.com" });
  const buyer = await person();
  const before = mails.length;
  const { orderId } = await paidOrder(buyer, await makeBook());
  await until(async () => (await dbOrder(orderId)).email.status === "sent", "sent");
  const mail = mails.at(-1);
  assert.equal(mails.length, before + 1);
  assert.deepEqual([].concat(mail.to), [buyer.email]);
  assert.equal(mail.reply_to, "help@example.com");
  assert.equal(mail.attachments.length, 1);
  assert.equal(Buffer.from(mail.attachments[0].content, "base64").length, 1000);
  assert.match(mail.html, /https:\/\/kids\.example\.test\/library/);
  assert.equal(mail.from, "kids <purchases@thedoodle.in>");
  // An account buyer's download button asks them to log in: no private key in their email.
  assert.match(mail.html, new RegExp(`https://kids\\.example\\.test/downloads\\?order=${orderId}"`));
  assert.ok(!mail.html.includes("#key="));
  assert.equal(mail.attachments[0].filename, `${(await dbOrder(orderId)).items[0].title}.pdf`);
});

const jobs = () => sqs.messages.map((m) => JSON.parse(m)).filter((m) => m.kind === "kids_order_mail");
const worker = (job, receiveCount = 1) => processMessage({ body: JSON.stringify(job), receiptHandle: `h-${job.orderId}`, receiveCount, messageId: "x" });

await t("email on with SQS: only the order id goes on the queue; the worker attaches the copy; repeats do nothing", async () => {
  process.env.SQS_EMAIL_QUEUE_NAME = "tt-email";
  const buyer = await person();
  const before = mails.length;
  const { orderId } = await paidOrder(buyer, await makeBook());
  assert.deepEqual(jobs().at(-1), { v: 1, kind: "kids_order_mail", orderId });
  assert.equal(mails.length, before, "nothing sent inside the payment request");
  assert.equal((await dbOrder(orderId)).email.status, "queued");
  await worker(jobs().at(-1));
  assert.equal(mails.length, before + 1);
  assert.equal(mails.at(-1).attachments.length, 1);
  assert.ok(sqs.deleted.includes(`h-${orderId}`));
  await worker(jobs().at(-1));
  assert.equal(mails.length, before + 1);
});

await t("big files: ONE email names every file, attaches what fits and links the rest", async () => {
  await settings({ maxAttachmentMb: 1 });
  const MB = 1024 * 1024;
  const buyer = await person();
  const { orderId } = await paidOrder(buyer, await makeBook({ sizes: [2 * MB, 600000, 300000, 700000] }));
  const before = mails.length;
  mailDown = true;
  await worker(jobs().at(-1));
  let order = await dbOrder(orderId);
  assert.equal(order.email.status, "pending");
  assert.match(order.email.error, /provider down/);
  mailDown = false;
  await worker(jobs().at(-1), 2);
  order = await dbOrder(orderId);
  assert.equal(order.email.status, "sent");
  assert.equal(mails.length, before + 1);
  const mail = mails.at(-1);
  const title = order.items[0].title;
  // The two smallest fit in 1 MB together; every file is still named.
  assert.deepEqual(mail.attachments.map((a) => a.filename), [`${title} - Part 2.pdf`, `${title} - Part 3.pdf`]);
  for (const n of [1, 2, 3, 4]) assert.ok(mail.text.includes(`${title} - Part ${n}.pdf`), `part ${n}`);
  assert.match(mail.text, /2 of your 4 files are attached/);
  assert.match(mail.text, /Download all 4 files: https:\/\/kids\.example\.test\/downloads\?order=/);
  assert.match(mail.text, /downloaded 3 times/);
  assert.ok(!/\(\d\/\d\)/.test(mail.subject));
  assert.equal(order.email.sentFileIds.length, 2);
  await settings({ maxAttachmentMb: 7 });
  const sizes = (list) => list.map((f) => f.size);
  const plan = planAttachments([{ size: 6 }, { size: 20 }, { size: 5 }, { size: 4 }], 10);
  assert.deepEqual([sizes(plan.attached), sizes(plan.linked)], [[5, 4], [6, 20]]);
});

await t("a mail provider that refuses the size still delivers: the same email without files", async () => {
  mailSizeCap = 0;
  const { orderId } = await paidOrder(await person(), await makeBook({ sizes: [1000, 1000] }));
  const before = mails.length;
  await worker(jobs().at(-1));
  assert.equal(mails.length, before + 1);
  assert.ok(!mails.at(-1).attachments);
  assert.match(mails.at(-1).text, /ready to download/);
  const order = await dbOrder(orderId);
  assert.deepEqual([order.email.status, order.email.sentFileIds.length], ["sent", 0]);
});

await t("files that can't be read don't hold the email back for ever: the fourth try goes without them, and says why", async () => {
  const book = await makeBook();
  const { orderId } = await paidOrder(await person(), book);
  const key = book.formats.digital.files[0].key;
  const saved = bucket.get(key);
  bucket.delete(key);
  const before = mails.length;
  await worker(jobs().at(-1));
  await worker(jobs().at(-1), 2);
  await worker(jobs().at(-1), 3);
  assert.equal(mails.length, before);
  await worker(jobs().at(-1), 4);
  assert.equal(mails.length, before + 1);
  assert.ok(!mails.at(-1).attachments);
  const sent = (await dbOrder(orderId)).email;
  assert.deepEqual([sent.status, sent.error], ["sent", ""]);
  assert.match(sent.note, /without attachments after 3 failed tries/);
  assert.match(sent.lastFailure, /^Try 3: .*NoSuchKey/);
  assert.match(ok(await admin.call("GET", `/admin/orders/${orderId}`)).order.email.note, /without attachments/);
  bucket.set(key, saved);
});

await t("kids mail goes through Amazon SES only: no other provider, even when SES fails", async () => {
  const keep = process.env.KIDS_MAIL_PROVIDER;
  delete process.env.KIDS_MAIL_PROVIDER; // the real default
  try {
    const { orderId } = await paidOrder(await person(), await makeBook());
    const before = mails.length;
    await worker(jobs().at(-1));
    let order = await dbOrder(orderId);
    assert.equal(order.email.status, "pending");
    assert.match(order.email.error, /provider down/);
    assert.equal(mails.length, before, "the platform's other provider is never used");

    sesUp = true;
    await worker(jobs().at(-1), 2);
    order = await dbOrder(orderId);
    assert.equal(order.email.status, "sent");
    const sent = sesMails.at(-1);
    assert.equal(sent.FromEmailAddress, "kids <purchases@thedoodle.in>");
    assert.deepEqual(sent.Content.Simple.Attachments.map((a) => [a.FileName, a.ContentType, Buffer.from(a.RawContent, "base64").length]), [[`${order.items[0].title}.pdf`, "application/pdf", 1000]]);
    assert.equal(mails.length, before);
  } finally {
    process.env.KIDS_MAIL_PROVIDER = keep;
  }
});

await t("by default the email goes straight away, with the shared queue left alone", async () => {
  delete process.env.KIDS_MAIL_USE_QUEUE;
  try {
    assert.ok(process.env.SQS_EMAIL_QUEUE_NAME, "the platform's queue is configured");
    const queued = jobs().length;
    const before = mails.length;
    const { orderId } = await paidOrder(await person(), await makeBook());
    await until(async () => (await dbOrder(orderId)).email.status === "sent", "sent at once");
    assert.deepEqual([jobs().length, mails.length], [queued, before + 1]);

    // A failed try is picked up again by the retry check.
    mailDown = true;
    const second = await paidOrder(await person(), await makeBook());
    await until(async () => (await dbOrder(second.orderId)).email.attempts === 1 && (await dbOrder(second.orderId)).email.status === "pending", "first try failed");
    mailDown = false;
    await sleep(1100);
    await sendWaitingEmails();
    assert.equal((await dbOrder(second.orderId)).email.status, "sent");
  } finally {
    process.env.KIDS_MAIL_USE_QUEUE = "true";
  }
});

await t("a development server never emails a live order from a shared database", async () => {
  const { orderId } = await paidOrder(await person(), await makeBook());
  await KidsOrder.updateOne({ orderId }, { "payment.mode": "live" });
  const before = mails.length;
  process.env.NODE_ENV = "development";
  try {
    await sleep(1100);
    assert.equal(await sendOrderEmail(orderId), "skipped");
    await sendWaitingEmails();
    assert.deepEqual([mails.length, (await dbOrder(orderId)).email.attempts], [before, 0]);
  } finally {
    process.env.NODE_ENV = "test";
  }
  await sendWaitingEmails(); // the live server sends it
  assert.equal((await dbOrder(orderId)).email.status, "sent");
  await KidsOrder.updateOne({ orderId }, { "payment.mode": "test" }); // later tests add up test money only
});

redisServer.flush(); // the sign-ins above count towards the per-IP limit

await t("a large email is given time to upload to SES", async () => {
  const { sesTimeoutMs } = await import("../../utils/MailSender.js");
  const MB = 1024 * 1024;
  assert.ok(sesTimeoutMs(2000) <= 31_000);
  assert.ok(sesTimeoutMs(5 * MB) >= 75_000);
  assert.equal(sesTimeoutMs(40 * MB), 240_000);
  assert.ok(sesTimeoutMs(40 * MB) < 10 * 60_000, "shorter than the claim on the order");
});

await t("attachments off: a receipt with the library link and no file", async () => {
  await settings({ attachFiles: false });
  const buyer = await person();
  await paidOrder(buyer, await makeBook());
  await worker(jobs().at(-1));
  assert.ok(!mails.at(-1).attachments);
  assert.match(mails.at(-1).text, /ready to download/);
  await settings({ attachFiles: true });
});

await t("safety net: a queue job that gets lost is still sent; a broken queue sends directly", async () => {
  const buyer = await person();
  const { orderId } = await paidOrder(buyer, await makeBook());
  const before = mails.length;
  await sleep(1100); // an older server threw the job away
  await sendWaitingEmails();
  assert.equal((await dbOrder(orderId)).email.status, "sent");
  assert.equal(mails.length, before + 1);
  await worker(jobs().find((j) => j.orderId === orderId));
  assert.equal(mails.length, before + 1, "the late job does nothing");

  sqs.down = true;
  const second = await paidOrder(await person(), await makeBook());
  await until(async () => (await dbOrder(second.orderId)).email.status === "sent", "direct send");
});

await t("admin: list, search, totals kept apart by mode, resend even when automatic email is off, recheck", async () => {
  await settings({ sendAfterPurchase: false });
  process.env.SQS_EMAIL_QUEUE_NAME = "";
  const buyer = await person();
  const { orderId } = await paidOrder(buyer, await makeBook());
  const list = ok(await admin.call("GET", `/admin/orders?search=${encodeURIComponent(buyer.email)}&status=paid`));
  assert.equal(list.total, 1);
  assert.ok(list.totals.test.paise > 0 && !list.totals.live);
  const before = mails.length;
  ok(await admin.call("POST", `/admin/orders/${orderId}/resend-email`));
  await until(async () => (await dbOrder(orderId)).email.status === "sent", "resent");
  assert.equal(mails.length, before + 1);

  const open = await buy(await person(), await makeBook());
  fails(await admin.call("POST", `/admin/orders/${open.orderId}/resend-email`), 409, "INVALID_STATE");
  rzpPay(open.checkout.orderId);
  assert.equal(ok(await admin.call("POST", `/admin/orders/${open.orderId}/recheck`)).state, "paid");
});

/* ---------- checkout without an account, bundles, coupons, reviews ---------- */

const { default: KidsBundle } = await import("../../models/kids/KidsBundle.js");

const buyerForm = (book, extra = {}) => ({ type: "book", slug: book.slug, name: "Ravi Kumar", email: "ravi@example.com", countryCode: "+91", mobile: "9876543210", ...extra });
const checkout = (body, token) => request("POST", "/checkout/orders", { body, token });
const keyed = (method, path, key, body) => request(method, `/checkout/orders/${path}`, { body, headers: { "x-order-key": key } });
const pay = async (started) => ok(await keyed("POST", `${started.orderId}/verify`, started.orderKey, { payload: rzpPay(started.checkout.orderId) }));
/* The form is limited per IP; tests make more orders than a person would. */
const unlimited = () => redisServer.flush();

let bundles = 0;
const makeBundle = async (list, price) => {
  const n = ++bundles;
  return KidsBundle.create({
    title: `Bundle ${n}`, slug: `bundle-${n}`, status: "published", books: list.map((b) => b._id),
    createdBy: new mongoose.Types.ObjectId(), formats: { digital: { enabled: true, pricePaise: price } },
  });
};

await t("checkout form: no login; name, email and mobile of any country are checked", async () => {
  const book = await makeBook();
  for (const [extra, path] of [
    [{ name: "Win money at evil.com" }, "name"], [{ name: "A" }, "name"], [{ email: "nope" }, "email"],
    [{ mobile: "12345" }, "mobile"], [{ mobile: "5876543210" }, "mobile"], [{ countryCode: "+999" }, "countryCode"],
    [{ countryCode: "+358", mobile: "0401234567" }, "mobile"],
  ]) {
    unlimited();
    const r = fails(await checkout(buyerForm(book, extra)), 400, "VALIDATION_ERROR");
    assert.ok(r.issues.some((i) => i.path === path), `${path}: ${JSON.stringify(r.issues)}`);
  }
  unlimited();
  ok(await checkout(buyerForm(book, { countryCode: "+358", mobile: "401234567", name: "  Zoë   O'Neil " })), 201);
  fails(await checkout({ ...buyerForm(book), amountPaise: 1 }), 400, "VALIDATION_ERROR");
});

await t("guest: pays, downloads with the order key only; the email carries a private link even with email switched off", async () => {
  unlimited();
  await settings({ sendAfterPurchase: false });
  const book = await makeBook();
  const started = ok(await checkout(buyerForm(book, { email: "guest1@example.com" })), 201);
  const saved = await dbOrder(started.orderId);
  assert.equal(saved.user, null);
  assert.equal(saved.guest, true);
  const fileId = String(book.formats.digital.files[0]._id);
  fails(await keyed("POST", `${started.orderId}/files/${fileId}/download`, started.orderKey), 404, "NOT_FOUND");
  const before = mails.length;
  assert.equal((await pay(started)).state, "paid");
  await until(async () => (await dbOrder(started.orderId)).email.status === "sent", "guest mail");
  const mail = mails[before];
  assert.ok(mail.html.includes(`#key=${started.orderKey}`), "private link in the email");
  assert.ok(!mail.attachments?.length, "no attachments while automatic email is off");
  assert.match(ok(await keyed("POST", `${started.orderId}/files/${fileId}/download`, started.orderKey)).url, /X-Amz-Expires=900/);

  unlimited();
  const other = ok(await checkout(buyerForm(await makeBook(), { email: "guest2@example.com" })), 201);
  for (const key of ["", "wrong", other.orderKey]) {
    fails(await keyed("POST", `${started.orderId}/files/${fileId}/download`, key), 404, "NOT_FOUND");
    fails(await keyed("POST", `${started.orderId}/verify`, key, {}), 404, "NOT_FOUND");
  }
});

await t("guest purchases join the account only when its email is proven", async () => {
  unlimited();
  const book = await makeBook();
  const unproven = await person();
  const started = ok(await checkout(buyerForm(book, { email: unproven.email })), 201);
  await pay(started);
  assert.equal(ok(await unproven.call("GET", "/library")).purchases.length, 0);
  await KidsUser.updateOne({ email: unproven.email }, { emailVerifiedAt: new Date() });
  assert.equal(ok(await unproven.call("GET", "/library")).purchases[0].orderId, started.orderId);
});

await t("signed in: the order belongs to the account email; a guest is never told what an email owns", async () => {
  unlimited();
  const book = await makeBook();
  const buyer = await person();
  const token = (await request("POST", "/auth/login", { body: { email: buyer.email, password: PASS } })).body.token;
  const mine = ok(await checkout(buyerForm(book, { email: "someone@else.com" }), token), 201);
  assert.equal((await dbOrder(mine.orderId)).customer.email, buyer.email);
  await pay(mine);
  fails(await checkout(buyerForm(book), token), 409, "ALREADY_OWNED");
  ok(await checkout(buyerForm(book, { email: buyer.email })), 201);
  assert.equal((await checkout(buyerForm(book), "not-a-token")).status, 401);
});

await t("bundle: one payment gives every book's files; the parts add up; the store lists it", async () => {
  unlimited();
  const list = [await makeBook({ price: 10000 }), await makeBook({ price: 20000 }), await makeBook({ price: 14900 })];
  const bundle = await makeBundle(list, 29999);
  const shown = ok(await request("GET", `/store/bundles/${bundle.slug}`)).bundle;
  assert.equal(shown.books.length, 3);
  assert.equal(shown.separatePaise, 44900);
  assert.equal(shown.savingsPaise, 14901);
  assert.ok(shown.canBuy && shown.books.every((b) => b.canBuy));
  assert.ok(!JSON.stringify(shown).includes("kids/catalog/ebook"));

  const started = ok(await checkout(buyerForm(bundle, { type: "bundle", email: "bundle@example.com" })), 201);
  assert.equal(started.checkout.amount, 29999);
  const done = await pay(started);
  assert.equal(done.order.items.length, 3);
  assert.equal(done.order.files.length, 3);
  const saved = await dbOrder(started.orderId);
  assert.equal(saved.items.reduce((total, i) => total + i.pricePaise, 0), 29999);
  for (const book of list) {
    ok(await keyed("POST", `${started.orderId}/files/${book.formats.digital.files[0]._id}/download`, started.orderKey));
    assert.equal((await KidsBook.findById(book._id)).stats.unitsSold, 1);
  }

  // the shop asks for either kind, and every book's page offers the set
  assert.equal(ok(await request("GET", `/store/bundles/${bundle.slug}?format=any`)).bundle.format, "digital");
  const either = ok(await request("GET", "/store/bundles?format=any")).bundles.find((x) => x.slug === bundle.slug);
  assert.deepEqual([either.format, either.items.map((i) => i.slug)], ["digital", list.map((b) => b.slug)]);
  const onPage = ok(await request("GET", `/store/books/${list[1].slug}`)).book.bundles;
  assert.deepEqual(onPage.map((x) => [x.slug, x.format, x.canBuy]), [[bundle.slug, "digital", true]]);

  await KidsBook.updateOne({ _id: list[0]._id }, { status: "draft" });
  assert.deepEqual(ok(await request("GET", `/store/books/${list[1].slug}`)).book.bundles, []);
  fails(await request("GET", `/store/bundles/${bundle.slug}`), 404, "NOT_FOUND");
  unlimited();
  fails(await checkout(buyerForm(bundle, { type: "bundle" })), 409, "NOT_FOR_SALE");
});

await t("bundle: each book keeps its own access period", async () => {
  unlimited();
  const list = [await makeBook({ accessDays: 30 }), await makeBook()];
  const bundle = await makeBundle(list, 20000);
  const started = ok(await checkout(buyerForm(bundle, { type: "bundle", email: "days@example.com" })), 201);
  await pay(started);
  const saved = await dbOrder(started.orderId);
  assert.equal(saved.access.expiresAt, null);
  assert.ok(saved.items[0].expiresAt && !saved.items[1].expiresAt);
  await KidsOrder.updateOne({ orderId: started.orderId }, { "items.0.expiresAt": new Date(Date.now() - 1000) });
  fails(await keyed("POST", `${started.orderId}/files/${list[0].formats.digital.files[0]._id}/download`, started.orderKey), 403, "ACCESS_EXPIRED");
  ok(await keyed("POST", `${started.orderId}/files/${list[1].formats.digital.files[0]._id}/download`, started.orderKey));
});

await t("coupons: the server works out the discount; limits and dates hold", async () => {
  unlimited();
  const book = await makeBook({ price: 20000 });
  ok(await admin.call("POST", "/admin/coupons", { code: "save25", type: "percent", value: 25, maxDiscountPaise: 4000 }), 201);
  fails(await admin.call("POST", "/admin/coupons", { code: "bad", type: "percent", value: 150 }), 400, "VALIDATION_ERROR");
  assert.equal((await (await person()).call("GET", "/admin/coupons")).status, 403);
  const quote = (couponCode, extra = {}) => request("POST", "/checkout/quote", { body: { slug: book.slug, couponCode, ...extra } });
  const q = ok(await quote("Save25"));
  assert.deepEqual([q.subtotalPaise, q.discountPaise, q.totalPaise], [20000, 4000, 16000]);
  fails(await quote("NOPE"), 400, "INVALID_COUPON");

  const started = ok(await checkout(buyerForm(book, { couponCode: "SAVE25", email: "c1@example.com" })), 201);
  assert.equal(started.checkout.amount, 16000);
  await pay(started);
  assert.equal((await dbOrder(started.orderId)).coupon.discountPaise, 4000);
  fails(await quote("SAVE25", { email: "c1@example.com" }), 400, "INVALID_COUPON");
  unlimited();
  fails(await checkout(buyerForm(book, { couponCode: "SAVE25", email: "c1@example.com" })), 400, "INVALID_COUPON");

  ok(await admin.call("POST", "/admin/coupons", { code: "ENDED", type: "fixed", value: 500, endsAt: "2020-01-01" }), 201);
  fails(await quote("ENDED"), 400, "INVALID_COUPON");
  ok(await admin.call("POST", "/admin/coupons", { code: "BIG", type: "fixed", value: 500, minOrderPaise: 50000 }), 201);
  fails(await quote("BIG"), 400, "INVALID_COUPON");
  ok(await admin.call("POST", "/admin/coupons", { code: "ALMOST", type: "fixed", value: 19950 }), 201);
  assert.equal(ok(await quote("ALMOST")).totalPaise, 100, "never below the gateway minimum");
});

await t("coupons: admin can edit and permanently delete; the code stays fixed", async () => {
  const { coupon } = ok(await admin.call("POST", "/admin/coupons", { code: "EDITME", type: "fixed", value: 500 }), 201);
  const edited = ok(await admin.call("PATCH", `/admin/coupons/${coupon.id}`, { type: "percent", value: 10, minOrderPaise: 1000 })).coupon;
  assert.deepEqual([edited.code, edited.type, edited.value, edited.minOrderPaise], ["EDITME", "percent", 10, 1000]);
  fails(await admin.call("PATCH", `/admin/coupons/${coupon.id}`, { code: "RENAMED" }), 400, "VALIDATION_ERROR");
  fails(await admin.call("PATCH", `/admin/coupons/${coupon.id}`, { value: 150 }), 400, "VALIDATION_ERROR");
  assert.equal((await (await person()).call("DELETE", `/admin/coupons/${coupon.id}`)).status, 403);
  ok(await admin.call("DELETE", `/admin/coupons/${coupon.id}`));
  fails(await admin.call("DELETE", `/admin/coupons/${coupon.id}`), 404, "NOT_FOUND");
  assert.equal(ok(await admin.call("GET", "/admin/coupons")).coupons.some((c) => c.code === "EDITME"), false);
  ok(await admin.call("POST", "/admin/coupons", { code: "EDITME", type: "fixed", value: 500 }), 201);
});

await t("a 100% coupon needs no payment, and its limit holds under parallel orders", async () => {
  unlimited();
  const book = await makeBook({ price: 20000 });
  ok(await admin.call("POST", "/admin/coupons", { code: "FREE2", type: "percent", value: 100, usageLimit: 2 }), 201);
  const before = gateway.calls.length;
  const results = await Promise.all(Array.from({ length: 6 }, (_, i) => checkout(buyerForm(book, { couponCode: "FREE2", email: `free${i}@example.com` }))));
  assert.equal(results.filter((r) => r.status === 201).length, 2, JSON.stringify(results.map((r) => r.status)));
  assert.ok(results.filter((r) => r.status === 201).every((r) => r.body.status === "paid" && r.body.checkout === null));
  assert.equal(gateway.calls.length, before);
});

await t("reviews: verified only for real buyers; totals and stars add up; the admin can hide one", async () => {
  unlimited();
  const book = await makeBook();
  const list = async () => ok(await request("GET", `/store/books/${book.slug}/reviews`));
  assert.deepEqual((await list()).rating, { count: 0, average: 0, verified: 0 });

  const started = ok(await checkout(buyerForm(book, { name: "Meera Shah", email: "meera@example.com" })), 201);
  const guestReview = (body, key = started.orderKey) => keyed("POST", `${started.orderId}/reviews`, key, { slug: book.slug, ...body });
  fails(await guestReview({ rating: 5 }), 403, "NOT_PURCHASED");
  await pay(started);
  fails(await guestReview({ rating: 6 }), 400, "VALIDATION_ERROR");
  fails(await guestReview({ rating: 5 }, "wrong"), 404, "NOT_FOUND");
  fails(await guestReview({ rating: 5, slug: (await makeBook()).slug }), 404, "NOT_FOUND");
  const written = ok(await guestReview({ rating: 5, comment: "Lovely <b>book</b>" }), 201).review;
  assert.deepEqual([written.name, written.verified], ["Meera S.", true]);
  fails(await guestReview({ rating: 1 }), 409, "ALREADY_REVIEWED");

  const reader = await person();
  fails(await reader.call("POST", "/reviews", { slug: book.slug, rating: 2 }), 403, "EMAIL_NOT_VERIFIED");
  await KidsUser.updateOne({ email: reader.email }, { emailVerifiedAt: new Date() });
  fails(await reader.call("POST", "/reviews", { slug: book.slug, rating: 2 }), 403, "NOT_PURCHASED");
  assert.equal(ok(await reader.call("GET", `/reviews/mine?slug=${book.slug}`)).canReview, false);
  assert.deepEqual(ok(await reader.call("GET", "/library/books")).slugs, []);
  await paidOrder(reader, book);
  assert.deepEqual(ok(await reader.call("GET", "/library/books")).slugs, [book.slug]);
  fails(await reader.call("POST", "/reviews", { slug: book.slug, rating: 2, verified: true }), 400, "VALIDATION_ERROR");
  assert.equal(ok(await reader.call("POST", "/reviews", { slug: book.slug, rating: 2 }), 201).review.verified, true);
  fails(await reader.call("POST", "/reviews", { slug: book.slug, rating: 5 }), 409, "ALREADY_REVIEWED");
  const mine = ok(await reader.call("GET", `/reviews/mine?slug=${book.slug}`));
  assert.deepEqual([mine.canReview, mine.review.rating], [false, 2], "written once");
  const inOrders = ok(await reader.call("GET", "/library")).purchases[0].items[0];
  assert.deepEqual([inOrders.review.rating, inOrders.canReview], [2, false], "shown in my orders, not editable");
  assert.equal(ok(await keyed("POST", `${started.orderId}/verify`, started.orderKey, {})).order.items[0].review.rating, 5, "shown on the guest's order");

  // written reviews stay off the page until the admin switches them on, and only as many as chosen
  const off = await list();
  assert.deepEqual([off.showReviews, off.reviews.length, off.rating.count], [false, 0, 2]);
  await KidsBook.updateOne({ _id: book._id }, { "merchandising.showReviews": true, "merchandising.reviewsShown": 1 });
  assert.equal((await list()).reviews.length, 1);
  await KidsBook.updateOne({ _id: book._id }, { "merchandising.reviewsShown": 10 });

  const all = await list();
  assert.deepEqual(all.rating, { count: 2, average: 3.5, verified: 2 });
  assert.equal(all.stars, undefined);
  assert.ok(!JSON.stringify(all).includes("@example.com"), "no emails in public reviews");
  assert.deepEqual(ok(await request("GET", `/store/books/${book.slug}`)).book.rating, { count: 2, average: 3.5, verified: 2 });
  assert.equal(all.reviews.length, 2);

  // someone who only typed another parent's email can't overwrite that parent's review
  unlimited();
  const copycat = ok(await checkout(buyerForm(book, { email: reader.email })), 201);
  const opened = await pay(copycat);
  assert.deepEqual([opened.order.items[0].review, opened.order.items[0].canReview], [null, false], "another person's review is never shown");
  fails(await keyed("POST", `${copycat.orderId}/reviews`, copycat.orderKey, { slug: book.slug, rating: 1 }), 409, "ALREADY_REVIEWED");

  const row = ok(await admin.call("GET", "/admin/reviews?search=meera")).reviews[0];
  ok(await admin.call("PATCH", `/admin/reviews/${row.id}`, { hidden: true }));
  assert.deepEqual((await list()).rating, { count: 1, average: 2, verified: 1 });

  const figures = ok(await admin.call("GET", "/admin/reviews/books")).books.find((b) => b.bookId === String(book._id));
  assert.deepEqual([figures.count, figures.totalStars, figures.average, figures.verified, figures.hidden], [1, 2, 2, 1, 1]);
  assert.equal((await (await person()).call("GET", "/admin/reviews/books")).status, 403);
  assert.equal(ok(await admin.call("GET", `/admin/reviews?bookId=${book._id}`)).total, 2);

  // admins may hide a review or tidy a comment, but never the stars, the name or the "verified" tick
  for (const body of [{ rating: 6 }, { rating: 0 }, { name: "Someone" }, { verified: true }, {}]) {
    fails(await admin.call("PATCH", `/admin/reviews/${row.id}`, body), 400, "VALIDATION_ERROR");
  }
  const tidied = ok(await admin.call("PATCH", `/admin/reviews/${row.id}`, { hidden: false, comment: "Lovely book" })).review;
  assert.deepEqual([tidied.editedByStore, tidied.originalComment, tidied.rating], [true, "Lovely <b>book</b>", 5]);
  const publicRow = (await list()).reviews.find((r) => r.id === row.id);
  assert.deepEqual([publicRow.editedByStore, publicRow.comment, publicRow.originalComment], [true, "Lovely book", undefined]);
  assert.equal(ok(await admin.call("PATCH", `/admin/reviews/${row.id}`, { comment: "Lovely <b>book</b>" })).review.editedByStore, false);

  // test purchase: the stars can be changed, totals follow, and the change is labelled and reversible
  assert.equal(ok(await admin.call("GET", "/admin/reviews?search=meera")).reviews[0].starsEditable, true);
  const restar = ok(await admin.call("PATCH", `/admin/reviews/${row.id}`, { rating: 3 })).review;
  assert.deepEqual([restar.rating, restar.originalRating, restar.editedByStore], [3, 5, true]);
  assert.equal((await list()).rating.average, 2.5);
  assert.equal(ok(await admin.call("PATCH", `/admin/reviews/${row.id}`, { rating: 5 })).review.editedByStore, false);

  // one real-money order behind it: the buyer's stars are locked, the comment is not
  await KidsOrder.updateOne({ orderId: started.orderId }, { "payment.mode": "live" });
  fails(await admin.call("PATCH", `/admin/reviews/${row.id}`, { rating: 1 }), 403, "REAL_BUYER_RATING");
  assert.equal(ok(await admin.call("GET", "/admin/reviews?search=meera")).reviews[0].starsEditable, false);
  ok(await admin.call("PATCH", `/admin/reviews/${row.id}`, { rating: 5, comment: "Lovely book" }));
  assert.equal((await list()).rating.average, 3.5);
});

await t("rating totals: adjusted step by step, safe when many arrive at once, never added up on page loads", async () => {
  unlimited();
  const { default: KidsReview } = await import("../../models/kids/KidsReview.js");
  const { rebuildRatings } = await import("../../services/kids/reviews.js");
  const book = await makeBook();
  const totals = async () => { const { count, sum, verified, hidden } = (await KidsBook.findById(book._id)).rating; return [count, sum, verified, hidden]; };

  const buyers = [];
  for (let i = 0; i < 8; i++) {
    unlimited();
    const buyer = await person();
    await KidsUser.updateOne({ email: buyer.email }, { emailVerifiedAt: new Date() });
    await paidOrder(buyer, book);
    buyers.push(buyer);
  }
  const stars = [5, 4, 3, 5, 4, 2, 5, 1];
  const posts = await Promise.all(buyers.map((b, i) => b.call("POST", "/reviews", { slug: book.slug, rating: stars[i] })));
  assert.ok(posts.every((r) => r.status === 201), JSON.stringify(posts.map((r) => r.status)));
  assert.deepEqual(await totals(), [8, 29, 8, 0]);
  // each answer carries the totals right after that review was added: 1, 2, 3 ... 8
  assert.deepEqual(posts.map((r) => r.body.rating.count).sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.deepEqual(posts.find((r) => r.body.rating.count === 8).body.rating, { count: 8, average: 3.6, verified: 8 });

  // the same person tapping many times counts once
  const again = await Promise.all(Array.from({ length: 5 }, () => buyers[0].call("POST", "/reviews", { slug: book.slug, rating: 5 })));
  assert.ok(again.every((r) => r.status === 409));
  assert.deepEqual(await totals(), [8, 29, 8, 0]);

  // hiding the same review several times at once takes it away once
  const id = posts[0].body.review.id;
  await Promise.all(Array.from({ length: 5 }, () => admin.call("PATCH", `/admin/reviews/${id}`, { hidden: true })));
  assert.deepEqual(await totals(), [7, 24, 7, 1]);
  ok(await admin.call("PATCH", `/admin/reviews/${id}`, { hidden: false }));
  ok(await admin.call("PATCH", `/admin/reviews/${id}`, { rating: 1 }));
  assert.deepEqual(await totals(), [8, 25, 8, 0]);

  // page loads read the saved totals only
  const realAggregate = KidsReview.aggregate;
  let counted = 0;
  KidsReview.aggregate = function (...args) { counted += 1; return realAggregate.apply(this, args); };
  try {
    assert.deepEqual(ok(await request("GET", `/store/books/${book.slug}`)).book.rating, { count: 8, average: 3.1, verified: 8 });
    assert.deepEqual(ok(await request("GET", `/store/books/${book.slug}/reviews`)).rating, { count: 8, average: 3.1, verified: 8 });
    ok(await request("GET", "/store/books?limit=48"));
    ok(await admin.call("GET", "/admin/reviews/books"));
    assert.equal(counted, 0);
  } finally {
    KidsReview.aggregate = realAggregate;
  }

  // the one-off count sets and repairs the totals
  await KidsBook.updateOne({ _id: book._id }, { rating: { count: 99, sum: 1, verified: 0, hidden: 0 } });
  await rebuildRatings();
  assert.deepEqual(await totals(), [8, 25, 8, 0]);
  assert.equal((await rebuildRatings()).fixed.length, 0);
});

await t("recommendations: buyable books only, without the ones being looked at", async () => {
  const a = await makeBook();
  const hidden = await makeBook({ enabled: false });
  const r = ok(await request("GET", `/store/recommendations?like=${a.slug}&limit=8`)).books;
  assert.ok(r.length > 0 && r.every((b) => b.canBuy && b.slug !== a.slug && b.slug !== hidden.slug));
});

/* ---------------- printed books ---------------- */

const printedBook = async (physical = {}) => {
  const book = await makeBook();
  book.formats.physical = { enabled: true, pricePaise: 29900, mrpPaise: 39900, sku: `SKU-${book.slug}`, weightGrams: 200, stock: 5, maxPerOrder: 3, shippingChargePaise: 5000, ...physical };
  await book.save();
  return book;
};
const stockOf = async (book) => (await KidsBook.findById(book._id)).formats.physical.stock;
const ADDRESS = { fullName: "Asha Verma", phone: "9876543210", altPhone: "", line1: "Flat 12, Rose Towers", line2: "MG Road, Indiranagar", landmark: "City Park", pincode: "560038", city: "Bengaluru", state: "Karnataka" };
const printedStart = async (book, extra = {}) => {
  const email = extra.email || `printed${++people}@example.com`;
  const body = { type: "book", slug: book.slug, format: "physical", quantity: 1, name: "Asha Verma", email, countryCode: "+91", mobile: "9876543210", ...extra };
  return { email, ...ok(await request("POST", "/checkout/orders", { body, headers: { "x-forwarded-for": "1.1.1.1" } }), 201) };
};
const byKey = (o, path, body = {}) => request("POST", `/checkout/orders/${o.orderId}/${path}`, { body, headers: { "x-order-key": o.orderKey } });
const payFor = async (o) => ok(await byKey(o, "verify", { payload: rzpPay(o.checkout.orderId) }));

await t("printed: quote adds one delivery charge; the server holds quantity, stock and bundle limits", async () => {
  const book = await printedBook({ stock: 2 });
  const quote = (body) => request("POST", "/checkout/quote", { body: { type: "book", slug: book.slug, format: "physical", ...body } });
  const q = ok(await quote({ quantity: 2 }));
  assert.deepEqual([q.subtotalPaise, q.shippingPaise, q.totalPaise, q.maxQuantity], [59800, 5000, 64800, 2]); // 2 left, so no more than 2
  fails(await quote({ quantity: 3 }), 409, "OUT_OF_STOCK");
  fails(await quote({ quantity: 4 }), 409, "QUANTITY_LIMIT");
  fails(await quote({ type: "bundle" }), 400, "VALIDATION_ERROR");
  const page = ok(await request("GET", `/store/books/${book.slug}`)).book.physical;
  assert.equal(page.canBuy, true);
  assert.equal(page.stock, undefined);
  await settings(undefined, { physicalSalesEnabled: false });
  fails(await quote({ quantity: 1 }), 409, "NOT_FOR_SALE");
  await settings(undefined, { physicalSalesEnabled: true });
});

await t("printed guest: pay, then address, then the order is placed; stock is taken once; emails follow each step", async () => {
  const book = await printedBook();
  const o = await printedStart(book, { quantity: 2 });
  assert.equal(o.amountPaise, 64800);
  fails(await byKey(o, "address", ADDRESS), 409, "PAYMENT_REQUIRED");
  assert.equal(await stockOf(book), 5);

  const before = mails.length;
  const paid = await payFor(o);
  assert.equal(paid.order.kind, "physical");
  assert.equal(paid.order.delivery.status, "awaiting_address");
  assert.deepEqual(paid.order.files, []);
  assert.equal(await stockOf(book), 3);
  ok(await byKey(o, "verify"));
  assert.equal(await stockOf(book), 3);
  await until(async () => (await dbOrder(o.orderId)).email.status === "sent", "address-needed mail");
  assert.match(mails[before].subject, /Add your delivery address/);
  assert.match(mails[before].text, new RegExp(`#key=${o.orderKey}`));

  const bad = fails(await byKey(o, "address", { ...ADDRESS, pincode: "012345", state: "Mars", phone: "12345", line1: "see www.bad.com" }), 400, "VALIDATION_ERROR");
  assert.deepEqual(bad.issues.map((i) => i.path).sort(), ["line1", "phone", "pincode", "state"]);
  fails(await request("POST", `/checkout/orders/${o.orderId}/address`, { body: ADDRESS, headers: { "x-order-key": "wrong" } }), 404, "NOT_FOUND");

  const placed = ok(await byKey(o, "address", ADDRESS)).order;
  assert.equal(placed.delivery.status, "placed");
  assert.equal(placed.delivery.address.pincode, "560038");
  await until(async () => mails.some((m) => m.subject.startsWith("Order placed") && m.subject.includes(o.orderId)), "placed mail");
  assert.equal(placed.delivery.canAddAddress, false);
  fails(await byKey(o, "address", { ...ADDRESS, line1: "Flat 14, Rose Towers" }), 409, "ADDRESS_LOCKED");
  assert.equal((await dbOrder(o.orderId)).delivery.address.line1, placed.delivery.address.line1);
});

await t("printed: left before the address — log in with the same email, find it in My orders, finish it", async () => {
  const book = await printedBook();
  const buyer = await person({ emailVerifiedAt: new Date() });
  const o = await printedStart(book, { email: buyer.email });
  await payFor(o);
  const library = ok(await buyer.call("GET", "/library"));
  const mine = library.purchases.find((p) => p.orderId === o.orderId);
  assert.equal(mine.delivery.status, "awaiting_address");
  assert.equal(mine.customer.phone, "9876543210");
  assert.equal(ok(await buyer.call("POST", `/orders/${o.orderId}/address`, ADDRESS)).order.delivery.status, "placed");
  const stranger = await person({ emailVerifiedAt: new Date() });
  fails(await stranger.call("POST", `/orders/${o.orderId}/address`, ADDRESS), 404, "NOT_FOUND");
  fails(await stranger.call("POST", `/orders/${o.orderId}/pay`, {}), 404, "NOT_FOUND");

  // A printed copy is not the digital one.
  assert.equal(ok(await buyer.call("GET", `/library/owned?slug=${book.slug}`)).owned, false);
  const digital = await paidOrder(buyer, book);
  assert.equal((await dbOrder(digital.orderId)).duplicateOf, undefined);
});

await t("printed: left before paying — it waits in My orders and reopens the same payment", async () => {
  const book = await printedBook();
  const buyer = await person({ emailVerifiedAt: new Date() });
  await printedStart(book, { email: buyer.email });
  const latest = await printedStart(book, { email: buyer.email });
  let library = ok(await buyer.call("GET", "/library"));
  assert.deepEqual(library.unpaid.map((u) => u.orderId), [latest.orderId]);
  assert.equal(library.unconfirmed, 0);

  const again = ok(await buyer.call("POST", `/orders/${latest.orderId}/pay`, {}));
  assert.equal(again.orderId, latest.orderId);
  assert.equal(again.checkout.orderId, latest.checkout.orderId);
  assert.equal(again.orderKey, undefined);
  ok(await buyer.call("POST", `/orders/${latest.orderId}/verify`, { payload: rzpPay(again.checkout.orderId) }));
  const done = ok(await buyer.call("POST", `/orders/${latest.orderId}/pay`, {}));
  assert.deepEqual([done.state, done.checkout], ["paid", null]);
  library = ok(await buyer.call("GET", "/library"));
  assert.equal(library.unpaid.length, 0);
});

await t("printed: paying later never charges twice; an old order restarts under a new number", async () => {
  const book = await printedBook();
  const o = await printedStart(book);
  rzpPay(o.checkout.orderId); // paid, but the page was closed
  const found = ok(await byKey(o, "pay"));
  assert.deepEqual([found.state, found.checkout], ["paid", null]);

  const old = await printedStart(book);
  await KidsOrder.collection.updateOne({ orderId: old.orderId }, { $set: { createdAt: new Date(Date.now() - 48 * 3600_000) } });
  const fresh = ok(await byKey(old, "pay"));
  assert.notEqual(fresh.orderId, old.orderId);
  assert.ok(fresh.orderKey && fresh.checkout);
  assert.equal((await dbOrder(old.orderId)).replacedBy, fresh.orderId);
  assert.equal((await dbOrder(fresh.orderId)).guest, true);
  assert.equal(ok(await byKey(old, "pay")).orderId, fresh.orderId); // never a third one
});

await t("printed: last copy sold while paying is flagged; stock never goes below zero", async () => {
  const book = await printedBook({ stock: 1 });
  const [a, b] = [await printedStart(book), await printedStart(book)];
  await payFor(a);
  await payFor(b);
  assert.equal(await stockOf(book), 0);
  assert.equal((await dbOrder(a.orderId)).delivery.stockShort, false);
  assert.equal((await dbOrder(b.orderId)).delivery.stockShort, true);
  assert.equal(ok(await request("GET", `/store/books/${book.slug}`)).book.physical.canBuy, false);
});

await t("printed: admin ships with tracking, address locks, review opens on delivery, cancel restocks", async () => {
  const book = await printedBook();
  const o = await printedStart(book);
  await payFor(o);
  const move = (id, body) => admin.call("PATCH", `/admin/orders/${id}/delivery`, body);
  fails(await move(o.orderId, { status: "shipped", courier: "Delhivery", trackingNumber: "DL123" }), 409, "INVALID_STATE");
  ok(await byKey(o, "address", ADDRESS));
  const found = ok(await admin.call("GET", "/admin/orders?kind=physical&delivery=placed&search=560038"));
  assert.ok(found.orders.some((x) => x.orderId === o.orderId && x.delivery.address.city === "Bengaluru"));
  fails(await move(o.orderId, { status: "shipped" }), 400, "VALIDATION_ERROR");
  ok(await move(o.orderId, { status: "packed" }));
  fails(await byKey(o, "address", { ...ADDRESS, line1: "Flat 20, Rose Towers" }), 409, "ADDRESS_LOCKED");
  fails(await byKey(o, "reviews", { slug: book.slug, rating: 5 }), 403, "NOT_PURCHASED");
  ok(await move(o.orderId, { status: "shipped", courier: "Delhivery", trackingNumber: "DL123", trackingUrl: "https://track.example/DL123" }));
  await until(async () => mails.some((m) => m.subject.includes("on its way") && m.text.includes("DL123")), "shipped mail");
  fails(await byKey(o, "address", ADDRESS), 409, "ADDRESS_LOCKED");
  ok(await move(o.orderId, { status: "delivered" }));
  fails(await byKey(o, "cancel-quote"), 409, "NOT_CANCELLABLE");
  ok(await byKey(o, "reviews", { slug: book.slug, rating: 5, comment: "Lovely" }), 201);

  const c = await printedStart(book, { quantity: 2 });
  await payFor(c);
  const left = await stockOf(book);
  ok(await move(c.orderId, { status: "cancelled", note: "Buyer asked" }));
  assert.equal(await stockOf(book), left + 2);
  fails(await move(c.orderId, { status: "cancelled", note: "Again" }), 409, "INVALID_STATE");
  assert.equal(await stockOf(book), left + 2);
});

/* ---------------- cancelling and refunds ---------------- */

const FEE = 4000; // per copy
const paidPrinted = async (physical = {}, extra = {}) => {
  redisServer.flush(); // many orders from one address: start the checkout limit afresh
  const book = await printedBook({ cancellationFeePaise: FEE, ...physical });
  const o = await printedStart(book, extra);
  await payFor(o);
  return { book, o };
};
const cancel = (o, expectedRefundPaise, reason = "Changed my mind") => byKey(o, "cancel", { expectedRefundPaise, reason });
const adminRefund = (id) => admin.call("POST", `/admin/orders/${id}/refund`);
const adminCheck = (id) => admin.call("POST", `/admin/orders/${id}/refund/check`);
const refundsFor = async (id) => { const paymentId = (await dbOrder(id)).payment.paymentId; return gateway.refunds.filter((r) => r.payment_id === paymentId); };
const unlock = (id) => KidsOrder.updateOne({ orderId: id }, { $set: { "refund.lockedUntil": new Date(Date.now() - 1000) } });
const cancelledOrder = async () => { redisServer.flush(); const { o } = await paidPrinted(); ok(await cancel(o, 30900)); return o; };

await t("cancel: the fee per copy is shown before paying, and fixed at the time of ordering", async () => {
  const book = await printedBook({ cancellationFeePaise: FEE });
  assert.equal(ok(await request("GET", `/store/books/${book.slug}`)).book.physical.cancellationFeePaise, FEE);
  assert.equal(ok(await request("POST", "/checkout/quote", { body: { slug: book.slug, format: "physical", quantity: 2 } })).cancellationFeePaise, 2 * FEE);
  const o = await printedStart(book, { quantity: 2 });
  await payFor(o);
  await KidsBook.updateOne({ _id: book._id }, { $set: { "formats.physical.cancellationFeePaise": 20000 } });
  const q = ok(await byKey(o, "cancel-quote"));
  assert.deepEqual([q.paid, q.paidPaise, q.feePaise, q.refundPaise], [true, 64800, 8000, 56800]);
});

await t("cancel: only for the shown amount, once; stock returns; no money moves until the admin starts the refund", async () => {
  const { book, o } = await paidPrinted();
  ok(await byKey(o, "address", ADDRESS));
  const left = await stockOf(book);
  const wrong = fails(await cancel(o, 34900), 409, "REFUND_CHANGED");
  assert.equal(wrong.refundPaise, 30900);
  const both = await Promise.all([cancel(o, 30900), cancel(o, 30900)]);
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 409]);
  const view = both.find((r) => r.status === 200).body.order;
  assert.deepEqual([view.delivery.status, view.canCancel, view.refund.status, view.refund.amountPaise, view.cancellation.feePaise], ["cancelled", false, "pending", 30900, FEE]);
  assert.equal(await stockOf(book), left + 1);
  assert.equal((await refundsFor(o.orderId)).length, 0);
  fails(await byKey(o, "address", ADDRESS), 409, "ADDRESS_LOCKED");
  await until(async () => mails.some((m) => m.subject.includes("cancelled") && m.subject.includes(o.orderId) && m.text.includes("Refund: Rs 309")), "cancel mail");

  assert.ok(ok(await admin.call("GET", "/admin/orders?refund=due&limit=100")).orders.some((x) => x.orderId === o.orderId && x.refund.canStart));
  const clicks = await Promise.all([adminRefund(o.orderId), adminRefund(o.orderId), adminRefund(o.orderId)]);
  assert.deepEqual(clicks.map((r) => r.status).sort(), [200, 409, 409]);
  assert.deepEqual((await refundsFor(o.orderId)).map((r) => r.amount), [30900]);
  fails(await adminRefund(o.orderId), 409, "INVALID_STATE");
  assert.equal(ok(await byKey(o, "verify")).order.refund.status, "refunded");
  await until(async () => mails.some((m) => m.subject.includes("refund is complete") && m.subject.includes(o.orderId)), "refund mail");
});

await t("cancel: allowed after shipping; stock of a sent parcel is not added back; a logged-in buyer can cancel too", async () => {
  const buyer = await person({ emailVerifiedAt: new Date() });
  const { book, o } = await paidPrinted({}, { email: buyer.email });
  ok(await byKey(o, "address", ADDRESS));
  ok(await admin.call("PATCH", `/admin/orders/${o.orderId}/delivery`, { status: "shipped", courier: "India Post", trackingNumber: "IP1" }));
  const left = await stockOf(book);
  ok(await buyer.call("GET", "/library"));
  assert.equal(ok(await buyer.call("POST", `/orders/${o.orderId}/cancel-quote`, {})).refundPaise, 30900);
  ok(await buyer.call("POST", `/orders/${o.orderId}/cancel`, { expectedRefundPaise: 30900 }));
  assert.equal(await stockOf(book), left);
});

await t("cancel: digital books can never be cancelled", async () => {
  const buyer = await person();
  const digital = await paidOrder(buyer, await makeBook());
  fails(await buyer.call("POST", `/orders/${digital.orderId}/cancel-quote`, {}), 409, "NOT_CANCELLABLE");
  fails(await buyer.call("POST", `/orders/${digital.orderId}/cancel`, { expectedRefundPaise: 14900 }), 409, "NOT_CANCELLABLE");
  assert.equal((await dbOrder(digital.orderId)).cancellation, undefined);
});

await t("cancel: before paying costs nothing; money that arrives later is owed back in full", async () => {
  const buyer = await person({ emailVerifiedAt: new Date() });
  const book = await printedBook({ cancellationFeePaise: FEE });
  await printedStart(book, { email: buyer.email });
  const o = await printedStart(book, { email: buyer.email });
  const q = ok(await byKey(o, "cancel-quote"));
  assert.deepEqual([q.paid, q.refundPaise], [false, 0]);
  ok(await cancel(o, 0));
  assert.deepEqual(ok(await buyer.call("GET", "/library")).unpaid, []);
  fails(await byKey(o, "pay"), 409, "ORDER_CANCELLED");

  const stock = await stockOf(book);
  const late = await payFor(o);
  assert.deepEqual([late.order.delivery.status, late.order.refund.amountPaise, late.order.cancellation.feePaise], ["cancelled", 34900, 0]);
  assert.equal(await stockOf(book), stock);
});

await t("cancel: a payment not yet confirmed is found first, so the quote counts it", async () => {
  redisServer.flush();
  const book = await printedBook({ cancellationFeePaise: FEE });
  const o = await printedStart(book);
  rzpPay(o.checkout.orderId);
  assert.equal(fails(await cancel(o, 0), 409, "REFUND_CHANGED").refundPaise, 30900);
});

await t("cancel by the store or when stock ran out: no fee unless the admin chooses it", async () => {
  const first = await paidPrinted();
  const store = ok(await admin.call("PATCH", `/admin/orders/${first.o.orderId}/delivery`, { status: "cancelled", note: "Damaged copies" })).order;
  assert.deepEqual([store.refund.amountPaise, store.cancellation.feePaise, store.cancellation.by], [34900, 0, "store"]);
  const second = await paidPrinted();
  const asked = ok(await admin.call("PATCH", `/admin/orders/${second.o.orderId}/delivery`, { status: "cancelled", note: "Buyer asked", chargeFee: true })).order;
  assert.equal(asked.refund.amountPaise, 30900);
  const book = await printedBook({ cancellationFeePaise: FEE, stock: 1 });
  const [a, b] = [await printedStart(book), await printedStart(book)];
  await payFor(a); await payFor(b);
  assert.equal(ok(await byKey(b, "cancel-quote")).feePaise, 0);
});

await t("cancel: a fee as large as the payment leaves nothing to refund", async () => {
  const { o } = await paidPrinted({ cancellationFeePaise: 29900, freeShipping: true, shippingChargePaise: 0 });
  assert.equal(ok(await cancel(o, 0)).order.refund.status, "none");
  fails(await adminRefund(o.orderId), 409, "INVALID_STATE");
});

await t("refund: a refusal can be retried; a slow one is followed until done", async () => {
  const o = await cancelledOrder();
  gateway.refundMode = "refuse";
  fails(await adminRefund(o.orderId), 502, "REFUND_FAILED");
  assert.equal((await dbOrder(o.orderId)).refund.status, "failed");
  assert.equal(ok(await byKey(o, "verify")).order.refund.status, "pending");
  gateway.refundMode = "slow";
  assert.equal(ok(await adminRefund(o.orderId)).order.refund.status, "processing");
  assert.equal((await refundsFor(o.orderId)).length, 1);
  (await refundsFor(o.orderId))[0].status = "processed";
  await checkOpenRefunds({ olderThanMs: 0, limit: 50 });
  assert.equal((await dbOrder(o.orderId)).refund.status, "refunded");
});

await t("refund: when the gateway's answer is lost, the retry finds the refund instead of paying twice", async () => {
  const o = await cancelledOrder();
  gateway.refundMode = "answer-lost";
  fails(await adminRefund(o.orderId), 502, "REFUND_FAILED");
  assert.equal((await dbOrder(o.orderId)).refund.status, "unconfirmed");
  gateway.refundMode = "ok";
  fails(await adminRefund(o.orderId), 409, "INVALID_STATE"); // wait first
  await unlock(o.orderId);
  assert.equal(ok(await adminRefund(o.orderId)).order.refund.status, "refunded");
  assert.equal((await refundsFor(o.orderId)).length, 1);
});

await t("refund: one that never reached the gateway is sent again with the same id", async () => {
  const o = await cancelledOrder();
  gateway.refundMode = "lost";
  fails(await adminRefund(o.orderId), 502, "REFUND_FAILED");
  const id = (await dbOrder(o.orderId)).refund.refundId;
  await unlock(o.orderId);
  assert.equal(ok(await adminCheck(o.orderId)).order.refund.status, "failed");
  gateway.refundMode = "ok";
  ok(await adminRefund(o.orderId));
  assert.deepEqual((await refundsFor(o.orderId)).map((r) => r.receipt), [id]);
});

await t("refund: after the gateway fails one, the next try uses a new id; buyers can't start refunds", async () => {
  const o = await cancelledOrder();
  gateway.refundMode = "slow";
  ok(await adminRefund(o.orderId));
  (await refundsFor(o.orderId))[0].status = "failed";
  assert.equal(ok(await adminCheck(o.orderId)).order.refund.status, "failed");
  gateway.refundMode = "ok";
  assert.equal(ok(await adminRefund(o.orderId)).order.refund.status, "refunded");
  const made = await refundsFor(o.orderId);
  assert.equal(new Set(made.map((r) => r.receipt)).size, 2);
  const buyer = await person();
  assert.equal((await buyer.call("POST", `/admin/orders/${o.orderId}/refund`)).status, 403);
});

/* ---------------- admin: editing, payments, deleting, users, reviews per book ---------------- */

const adminOrder = (id) => `/admin/orders/${id}`;
const edit = (id, body) => admin.call("PATCH", adminOrder(id), body);
const remove = (id, extra = {}) => admin.call("DELETE", adminOrder(id), { confirm: id, ...extra });

await t("admin pages refuse buyers: users, order edits, deletes, payments", async () => {
  const buyer = await person();
  for (const [m, p] of [["GET", "/admin/payments"], ["GET", "/admin/orders/x"], ["PATCH", "/admin/orders/x"], ["DELETE", "/admin/orders/x"], ["POST", "/admin/orders/bulk-delete"], ["GET", "/admin/users/x"], ["PATCH", "/admin/users/x"], ["POST", "/admin/users/x/sign-out"]]) {
    assert.equal((await buyer.call(m, p, m === "GET" ? undefined : {})).status, 403, p);
  }
});

await t("admin edits an order again and again: buyer, address, steps forwards and back, with a history", async () => {
  const { o } = await paidPrinted();
  fails(await edit(o.orderId, { stage: "placed" }), 400, "VALIDATION_ERROR");
  let order = ok(await edit(o.orderId, { address: ADDRESS })).order;
  assert.equal(order.delivery.status, "placed");
  fails(await edit(o.orderId, { stage: "shipped" }), 400, "VALIDATION_ERROR");
  order = ok(await edit(o.orderId, { stage: "shipped", courier: "India Post", trackingNumber: "IP9" })).order;
  assert.ok(order.delivery.shippedAt);
  order = ok(await edit(o.orderId, { stage: "delivered" })).order;
  order = ok(await edit(o.orderId, { stage: "packed" })).order;
  assert.deepEqual([order.delivery.status, order.delivery.shippedAt, order.delivery.deliveredAt], ["packed", null, null]);
  order = ok(await edit(o.orderId, { address: { ...ADDRESS, city: "Mysuru" }, customer: { name: "New Name", phone: "9000000000" }, adminNote: "Gift wrap" })).order;
  assert.deepEqual([order.delivery.address.city, order.customer.name, order.adminNote], ["Mysuru", "New Name", "Gift wrap"]);
  assert.ok(order.history.length >= 5);
  assert.equal(ok(await edit(o.orderId, { adminNote: "Gift wrap" })).message, "Nothing to change.");
  fails(await edit(o.orderId, { amountPaise: 1 }), 400, "VALIDATION_ERROR");
});

await t("admin edit: a new email moves the order only to an account that proved it", async () => {
  const { o } = await paidPrinted();
  const owner = await person({ emailVerifiedAt: new Date() });
  assert.equal(ok(await edit(o.orderId, { customer: { email: owner.email } })).order.guest, false);
  assert.ok(ok(await owner.call("GET", "/library")).purchases.some((x) => x.orderId === o.orderId));
  const moved = ok(await edit(o.orderId, { customer: { email: "nobody-yet@example.com" } })).order;
  assert.deepEqual([moved.userId, moved.guest], [null, true]);
});

await t("admin can undo a cancellation only while no refund has gone out", async () => {
  const { book, o } = await paidPrinted();
  ok(await byKey(o, "address", ADDRESS));
  const left = await stockOf(book);
  ok(await cancel(o, 30900));
  assert.equal(await stockOf(book), left + 1);
  const back = ok(await edit(o.orderId, { stage: "placed" })).order;
  assert.deepEqual([back.delivery.status, back.refund, back.cancellation], ["placed", null, null]);
  assert.equal(await stockOf(book), left);
  ok(await cancel(o, 30900));
  ok(await adminRefund(o.orderId));
  fails(await edit(o.orderId, { stage: "placed" }), 409, "INVALID_STATE");
});

await t("delete for good: typed ID needed; stock returns; a minimal log without personal data stays", async () => {
  const { book, o } = await paidPrinted();
  const left = await stockOf(book);
  fails(await admin.call("DELETE", adminOrder(o.orderId), { confirm: "yes" }), 400, "VALIDATION_ERROR");
  ok(await remove(o.orderId));
  assert.equal(await dbOrder(o.orderId), null);
  assert.equal(await stockOf(book), left + 1);
  const log = await mongoose.connection.collection("kids_deletion_logs").findOne({ orderId: o.orderId });
  assert.equal(log.amountPaise, 34900);
  assert.doesNotMatch(JSON.stringify({ ...log, deletedByName: undefined }), /example\.com|Asha|9876543210/);
  fails(await byKey(o, "verify"), 404, "NOT_FOUND");
  fails(await remove(o.orderId), 404, "NOT_FOUND");
});

await t("delete guards: refund owed needs a second yes; a moving refund or a just-paid order is refused", async () => {
  const owed = await cancelledOrder();
  fails(await remove(owed.orderId), 409, "REFUND_OWED");
  gateway.refundMode = "slow";
  ok(await adminRefund(owed.orderId));
  fails(await remove(owed.orderId, { acknowledgeRefundOwed: true }), 409, "REFUND_IN_PROGRESS");
  redisServer.flush();
  const unpaid = await printedStart(await printedBook());
  rzpPay(unpaid.checkout.orderId);
  fails(await remove(unpaid.orderId), 409, "INVALID_STATE");
  assert.equal((await dbOrder(unpaid.orderId)).status, "paid");
  const open = await printedStart(await printedBook());
  const bulk = ok(await admin.call("POST", "/admin/orders/bulk-delete", { orderIds: [open.orderId, owed.orderId, "nope"], confirm: "DELETE" }));
  assert.deepEqual([bulk.done, bulk.failed], [1, 2]);
  fails(await admin.call("POST", "/admin/orders/bulk-delete", { orderIds: [open.orderId], confirm: "delete" }), 400, "VALIDATION_ERROR");
});

await t("payments: every order's money, filtered and totalled with test money apart", async () => {
  const o = await cancelledOrder();
  const due = ok(await admin.call("GET", `/admin/payments?state=refund_due&search=${o.orderId}`));
  assert.equal(due.payments.length, 1);
  assert.deepEqual([due.totals.test.collectedPaise, due.totals.test.owedPaise, due.totals.live.collectedPaise], [34900, 30900, 0]);
  ok(await adminRefund(o.orderId));
  const after = ok(await admin.call("GET", `/admin/payments?search=${o.orderId}`)).totals.test;
  assert.deepEqual([after.refundedPaise, after.netPaise, after.owedPaise], [30900, 4000, 0]);
  const none = ok(await admin.call("GET", "/admin/payments?from=2000-01-01&to=2000-01-02"));
  assert.equal(none.total, 0);
  assert.equal(ok(await admin.call("GET", `/admin/orders/${o.orderId}`)).order.orderId, o.orderId);
});

await t("users: list with their orders; edits are checked; email, role and block changes sign them out", async () => {
  redisServer.flush();
  const buyer = await person({ emailVerifiedAt: new Date() });
  await paidOrder(buyer, await makeBook());
  await printedStart(await printedBook(), { email: buyer.email });
  const list = ok(await admin.call("GET", `/admin/users?status=active&search=${buyer.email}`));
  assert.deepEqual([list.users.length, list.users[0].orders, list.users[0].paidOrders], [1, 2, 1]);
  const id = list.users[0].id;
  const page = ok(await admin.call("GET", `/admin/users/${id}`));
  assert.equal(page.orders.length, 2);
  assert.ok(page.sessions.length >= 1);
  assert.doesNotMatch(JSON.stringify(page), /passwordHash|refreshHash/);

  const other = await person();
  fails(await admin.call("PATCH", `/admin/users/${id}`, { email: other.email }), 409, "DUPLICATE");
  fails(await admin.call("PATCH", `/admin/users/${id}`, { mobile: "123" }), 400, "VALIDATION_ERROR");
  fails(await admin.call("PATCH", `/admin/users/${id}`, { passwordHash: "x" }), 400, "VALIDATION_ERROR");
  assert.equal(ok(await admin.call("PATCH", `/admin/users/${id}`, { name: "Renamed Parent", mobile: "9876500000" })).user.name, "Renamed Parent");
  ok(await buyer.call("GET", "/library"));

  const moved = ok(await admin.call("PATCH", `/admin/users/${id}`, { email: "moved@example.com" }));
  assert.equal(moved.user.emailVerifiedAt, null);
  assert.equal((await buyer.call("GET", "/library")).status, 401);
  ok(await admin.call("PATCH", `/admin/users/${id}`, { status: "blocked" }));
  fails(await request("POST", "/auth/login", { body: { email: "moved@example.com", password: PASS } }), 403, "ACCOUNT_BLOCKED");

  const me = String((await KidsUser.findOne({ email: admin.email }))._id);
  fails(await admin.call("PATCH", `/admin/users/${me}`, { role: "normal" }), 400, "SELF_CHANGE");
  fails(await admin.call("POST", `/admin/users/${me}/sign-out`, {}), 400, "SELF_CHANGE");
});

await t("reviews per book: star counts and filters", async () => {
  redisServer.flush();
  const { book, o } = await paidPrinted();
  ok(await byKey(o, "address", ADDRESS));
  ok(await edit(o.orderId, { stage: "delivered" }));
  ok(await byKey(o, "reviews", { slug: book.slug, rating: 4, comment: "Nice" }), 201);
  const summary = ok(await admin.call("GET", `/admin/reviews/books/${book._id}`));
  assert.deepEqual(summary.stars.map((x) => x.count), [0, 1, 0, 0, 0]);
  assert.equal(ok(await admin.call("GET", `/admin/reviews?bookId=${book._id}&rating=4&show=visible`)).reviews.length, 1);
  assert.equal(ok(await admin.call("GET", `/admin/reviews?bookId=${book._id}&rating=5`)).reviews.length, 0);
});

await t("dashboard: work waiting, money by day in India time, test money apart, admins only", async () => {
  const buyer = await person();
  for (const path of ["/admin/dashboard", "/admin/attention"]) assert.equal((await buyer.call("GET", path)).status, 403, path);
  const before = ok(await admin.call("GET", "/admin/dashboard?days=7&mode=test"));
  const liveBefore = ok(await admin.call("GET", "/admin/dashboard")).figures.revenuePaise.value;
  const { o } = await paidPrinted();
  ok(await byKey(o, "address", ADDRESS));
  const now = ok(await admin.call("GET", "/admin/dashboard?days=7&mode=test"));
  assert.equal(now.attention.toPack, before.attention.toPack + 1);
  assert.equal(now.figures.revenuePaise.value, before.figures.revenuePaise.value + 34900);
  assert.equal(now.figures.orders.value, before.figures.orders.value + 1);
  assert.equal(now.series.length, 7);
  assert.equal(now.series.at(-1).day, new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date()));
  assert.equal(now.series.reduce((sum, d) => sum + d.revenuePaise, 0), now.figures.revenuePaise.value);
  assert.ok(now.bestSellers.length > 0 && now.recentOrders[0].orderId === o.orderId);
  assert.equal(ok(await admin.call("GET", "/admin/dashboard")).figures.revenuePaise.value, liveBefore); // a test payment is not live money
  fails(await admin.call("GET", "/admin/dashboard?days=12"), 400, "VALIDATION_ERROR");
  assert.equal(ok(await admin.call("GET", "/admin/attention")).attention.toPack, now.attention.toPack);
});

/* ---------------- the cart: products + printed books, part cancellations, ratings ---------------- */

const { default: KidsProduct } = await import("../../models/kids/KidsProduct.js");
const { default: KidsCoupon } = await import("../../models/kids/KidsCoupon.js");
const { default: KidsSettings } = await import("../../models/kids/KidsSettings.js");

let things = 0;
const makeProduct = async (fields = {}) => {
  const n = ++things;
  return KidsProduct.create({
    title: `Game ${n}`, slug: `game-${n}`, status: "published", productType: "board_game", sku: `GAME-${n}`,
    pricePaise: 100000, mrpPaise: 120000, stock: 10, maxPerOrder: 10, createdBy: new mongoose.Types.ObjectId(), ...fields,
  });
};
const RULES = {
  shop: { cartEnabled: true, minOrderPaise: 0 },
  delivery: { chargePaise: 4900, freeAbovePaise: 150000 },
  cancellation: {
    buyerCanCancel: true, allowPartial: true, allowAfterShipping: true, feeType: "flat", feeValue: 2000, shippedFeePaise: 3000,
    refundDeliveryOnFullCancel: true, recoverDeliveryBelowFree: true, reclaimCouponBelowMinimum: true, policyText: "",
  },
};
const storeRules = async (changes = {}) => {
  await KidsSettings.deleteMany({});
  const body = Object.fromEntries(Object.entries(RULES).map(([k, v]) => [k, { ...v, ...changes[k] }]));
  return ok(await admin.call("PATCH", "/admin/settings", body));
};
const line = (p, quantity = 1) => ({ kind: p.constructor.modelName === "KidsProduct" ? "product" : "book", slug: p.slug, quantity });
const quoteCart = async (items, extra = {}) => ok(await request("POST", "/checkout/cart/quote", { body: { items, ...extra } }));
let cartBuyers = 0;
const cartBody = (items, total, extra = {}) => ({ items, expectedTotalPaise: total, name: "Asha Verma", email: `cart${++cartBuyers}@example.com`, countryCode: "+91", mobile: "9876543210", ...extra });
const startCart = async (items, extra = {}) => {
  redisServer.flush(); // many orders from one address: start the checkout limit afresh
  const quote = await quoteCart(items, extra.couponCode ? { couponCode: extra.couponCode } : {});
  return ok(await request("POST", "/checkout/cart/orders", { body: cartBody(items, quote.totalPaise, extra) }), 201);
};
const payCart = async (items, extra = {}) => {
  const o = await startCart(items, extra);
  const proof = rzpPay(o.checkout.orderId);
  assert.equal(ok(await byKey(o, "verify", { payload: proof })).state, "paid");
  return o;
};
const view = async (o) => ok(await byKey(o, "verify")).order;
const cartCancel = async (o, lines) => {
  const quote = ok(await byKey(o, "cancel-quote", lines ? { lines } : {}));
  const done = ok(await byKey(o, "cancel", { expectedRefundPaise: quote.refundPaise, ...(lines ? { lines } : {}) }));
  return { quote, order: done.order };
};
const refund = (o) => admin.call("POST", `/admin/orders/${o.orderId}/refund`);
const productStock = async (p) => (await KidsProduct.findById(p._id)).stock;
/* Whatever has been cancelled, nothing is lost or invented: paid = kept items + refunds + fees. */
const balanced = async (o) => {
  const order = await dbOrder(o.orderId);
  const sum = (f) => (order.cancellations || []).reduce((t, c) => t + c[f], 0);
  const kept = order.cart.subtotalPaise - order.cart.discountPaise + order.cart.shippingPaise;
  assert.equal(order.amountPaise, kept + sum("refundPaise") + sum("feePaise"), "money does not add up");
  const slots = [...(order.refundHistory || []), order.refund].filter(Boolean).reduce((t, r) => t + r.amountPaise, 0);
  assert.equal(slots + order.refundQueuedPaise, sum("refundPaise"), "refunds do not add up");
  return order;
};

await t("cart: prices, delivery, free delivery and offers come from the server; problems are shown per item", async () => {
  await storeRules();
  await KidsCoupon.create({ code: "BIG200", type: "fixed", value: 20000, minOrderPaise: 200000, perBuyerLimit: 0, showInCart: true });
  await KidsCoupon.create({ code: "SECRET", type: "fixed", value: 100, perBuyerLimit: 0 });
  const game = await makeProduct();
  const book = await printedBook();

  const one = await quoteCart([line(game)]);
  assert.deepEqual([one.subtotalPaise, one.shippingPaise, one.totalPaise], [100000, 4900, 104900]);
  assert.equal(one.freeDelivery.shortPaise, 50000);
  assert.deepEqual(one.offers.map((o) => [o.code, o.eligible, o.shortPaise]), [["BIG200", false, 100000]]); // hidden coupons stay hidden

  const two = await quoteCart([line(game), line(game), line(book)], { couponCode: "big200" });
  assert.equal(two.lines.length, 2); // the same thing twice becomes one line
  assert.equal(two.lines[0].quantity, 2);
  assert.equal(two.shippingPaise, 0);
  assert.equal(two.discountPaise, 20000);
  assert.equal(two.offers[0].eligible, true);
  assert.equal(two.totalPaise, two.subtotalPaise - 20000);

  const low = await quoteCart([line(game)], { couponCode: "BIG200" });
  assert.match(low.couponError, /at least/);
  assert.equal(low.discountPaise, 0);

  const sold = await makeProduct({ stock: 0 });
  const bad = await quoteCart([line(sold), { kind: "product", slug: "nothing", quantity: 1 }, line(game, 11)]);
  assert.deepEqual(bad.lines.map((l) => l.problem?.code), ["OUT_OF_STOCK", "NOT_FOR_SALE", "QUANTITY_LIMIT"]);
  assert.equal(bad.ready, false);
  fails(await request("POST", "/checkout/cart/orders", { body: cartBody([line(sold)], 0) }), 409, "OUT_OF_STOCK");
  fails(await request("POST", "/checkout/cart/orders", { body: cartBody([line(game)], 100) }), 409, "PRICE_CHANGED");
  fails(await request("POST", "/checkout/cart/quote", { body: { items: [{ ...line(game), pricePaise: 1 }] } }), 400, "VALIDATION_ERROR");

  await storeRules({ shop: { cartEnabled: false } });
  assert.equal((await quoteCart([line(game)])).ready, false);
});

await t("cart: paid once, stock and sales counted for products and books, fee rules copied onto the order", async () => {
  await storeRules();
  const game = await makeProduct();
  const cards = await makeProduct({ cancellation: { feeType: "percent", feeValue: 10 } });
  const book = await printedBook();
  const o = await payCart([line(game, 2), line(cards, 1), line(book, 1)]);
  assert.equal(await productStock(game), 8);
  assert.equal(await productStock(cards), 9);
  assert.equal((await KidsProduct.findById(game._id)).stats.unitsSold, 2);

  const order = await view(o);
  assert.equal(order.isCart, true);
  assert.deepEqual(order.items.map((i) => [i.kind, i.quantity]), [["product", 2], ["product", 1], ["book", 1]]);
  assert.match(order.title, /\+ 2 more/);

  // Changing the store's rules later does not change what this buyer agreed to.
  await storeRules({ cancellation: { feeValue: 9000 } });
  const quote = ok(await byKey(o, "cancel-quote", { lines: [{ lineId: "L1", quantity: 1 }] }));
  assert.equal(quote.feePaise, 2000);

  const listed = ok(await admin.call("GET", `/admin/orders?search=${o.orderId}`)).orders[0];
  assert.deepEqual(listed.items[1].feeRule, { type: "percent", value: 10 });
});

await t("cart: partial cancels refund exactly, claw back free delivery, restock only what was cancelled, then close", async () => {
  await storeRules();
  const a = await makeProduct();
  const b = await makeProduct({ pricePaise: 60000, mrpPaise: 60000 });
  const o = await payCart([line(a, 2), line(b, 1)]); // 2,600: free delivery
  ok(await byKey(o, "address", ADDRESS));

  // Keeping 1,600 stays above the free-delivery amount.
  const first = await cartCancel(o, [{ lineId: "L1", quantity: 1 }]);
  assert.deepEqual([first.quote.itemsPaise, first.quote.deliveryChargedPaise, first.quote.feePaise, first.quote.refundPaise], [100000, 0, 2000, 98000]);
  assert.equal(first.order.delivery.status, "placed");
  assert.equal(first.order.refund.pendingPaise, 98000);
  assert.equal(await productStock(a), 9);
  await balanced(o);

  // Keeping 600 does not: the delivery charge is now due.
  const second = await cartCancel(o, [{ lineId: "L1", quantity: 1 }]);
  assert.deepEqual([second.quote.deliveryChargedPaise, second.quote.feePaise, second.quote.refundPaise], [4900, 2000, 93100]);
  assert.equal((await balanced(o)).refund.amountPaise, 191100); // one refund, not yet sent: added together
  assert.equal(await productStock(a), 10);
  assert.equal(await productStock(b), 9);

  fails(await byKey(o, "cancel-quote", { lines: [{ lineId: "L1", quantity: 1 }] }), 409, "VERSION_CONFLICT"); // none of line 1 is left
});

await t("cart: wrong or stale cancel requests change nothing", async () => {
  await storeRules();
  const a = await makeProduct();
  const o = await payCart([line(a, 2)]);
  fails(await byKey(o, "cancel", { expectedRefundPaise: 1, lines: [{ lineId: "L1", quantity: 1 }] }), 409, "REFUND_CHANGED");
  fails(await byKey(o, "cancel-quote", { lines: [{ lineId: "L1", quantity: 3 }] }), 409, "VERSION_CONFLICT");
  fails(await byKey(o, "cancel-quote", { lines: [{ lineId: "L9", quantity: 1 }] }), 400, "VALIDATION_ERROR");
  const quote = ok(await byKey(o, "cancel-quote", { lines: [{ lineId: "L1", quantity: 1 }] }));
  // The same cancellation sent twice at once happens once.
  const send = () => byKey(o, "cancel", { expectedRefundPaise: quote.refundPaise, lines: [{ lineId: "L1", quantity: 1 }] });
  const both = await Promise.all([send(), send()]);
  assert.equal(both.filter((r) => r.status === 200).length >= 1, true);
  const order = await balanced(o);
  assert.equal(order.cancellations.length, both.filter((r) => r.status === 200).length);
  assert.equal(await productStock(a), 8 + order.items[0].cancelledQuantity);
});

await t("cart: a coupon is shared over the items, and taken back when what is kept drops below its minimum", async () => {
  await storeRules();
  await KidsCoupon.create({ code: "OVER2000", type: "fixed", value: 20000, minOrderPaise: 200000, perBuyerLimit: 0 });
  const a = await makeProduct();
  const o = await payCart([line(a, 3)], { couponCode: "OVER2000" }); // 3,000 - 200
  assert.equal((await dbOrder(o.orderId)).amountPaise, 280000);

  const first = await cartCancel(o, [{ lineId: "L1", quantity: 1 }]); // keeps 2,000: still qualifies
  assert.deepEqual([first.quote.couponSharePaise, first.quote.couponTakenBackPaise, first.quote.refundPaise], [6666, 0, 91334]);
  const second = await cartCancel(o, [{ lineId: "L1", quantity: 1 }]); // keeps 1,000: coupon gone, delivery due
  assert.deepEqual([second.quote.couponSharePaise, second.quote.couponTakenBackPaise, second.quote.deliveryChargedPaise], [6667, 6667, 4900]);
  assert.equal(second.quote.refundPaise, 100000 - 6667 - 6667 - 4900 - 2000);
  const last = await cartCancel(o);
  assert.equal(last.order.delivery.status, "cancelled");
  const order = await balanced(o);
  assert.equal(order.cart.subtotalPaise + order.cart.discountPaise + order.cart.shippingPaise, 0);
  assert.equal(order.amountPaise, order.refund.amountPaise + order.cancellation.feePaise);
  assert.equal(order.cancellation.feePaise, 6000);
});

await t("cart: refunds are sent one at a time; money owed meanwhile waits, then gets its own refund id", async () => {
  await storeRules({ cancellation: { feeType: "none", feeValue: 0 }, delivery: { chargePaise: 4900, freeAbovePaise: 0 } });
  const a = await makeProduct();
  const o = await payCart([line(a, 3)]);
  await cartCancel(o, [{ lineId: "L1", quantity: 1 }]);
  gateway.refundMode = "slow";
  ok(await refund(o));
  assert.equal((await dbOrder(o.orderId)).refund.status, "processing");

  await cartCancel(o, [{ lineId: "L1", quantity: 1 }]);
  let order = await balanced(o);
  assert.deepEqual([order.refund.amountPaise, order.refundQueuedPaise], [100000, 100000]);
  fails(await refund(o), 409, "INVALID_STATE"); // not while one is on its way

  const before = gateway.refunds.length;
  gateway.refunds.at(-1).status = "processed";
  ok(await admin.call("POST", `/admin/orders/${o.orderId}/refund/check`));
  order = await balanced(o);
  assert.deepEqual([order.refund.status, order.refund.amountPaise, order.refundQueuedPaise, order.refundedBeforePaise], ["requested", 100000, 0, 100000]);

  gateway.refundMode = "ok";
  ok(await refund(o));
  assert.equal(gateway.refunds.length, before + 1);
  assert.notEqual(gateway.refunds.at(-1).receipt, gateway.refunds.at(-2).receipt);

  // A later cancel starts a fresh refund; the finished one is kept.
  const done = await cartCancel(o);
  assert.equal(done.order.refund.refundedPaise, 200000);
  assert.equal(done.order.refund.pendingPaise, 104900);
  ok(await refund(o));
  order = await balanced(o);
  const paidBack = gateway.refunds.filter((r) => r.payment_id === order.payment.paymentId).reduce((t, r) => t + r.amount, 0);
  assert.equal(paidBack, order.amountPaise);

  const payments = ok(await admin.call("GET", `/admin/payments?search=${o.orderId}&state=refunded`));
  assert.equal(payments.payments.length, 1);
  assert.equal(payments.totals.test.refundedPaise, order.amountPaise);
  assert.equal(payments.totals.test.netPaise, 0);
});

await t("cart rules: partial off, buyer cancelling off, after shipping, shipped fee, items that can't be cancelled", async () => {
  const a = await makeProduct();
  const fixed = await makeProduct({ cancellation: { allowed: false } });
  await storeRules({ cancellation: { allowPartial: false } });
  const whole = await payCart([line(a, 2)]);
  fails(await byKey(whole, "cancel-quote", { lines: [{ lineId: "L1", quantity: 1 }] }), 409, "PARTIAL_NOT_ALLOWED");
  assert.equal((await cartCancel(whole)).order.delivery.status, "cancelled");

  await storeRules({ cancellation: { buyerCanCancel: false } });
  const never = await payCart([line(a)]);
  fails(await byKey(never, "cancel-quote"), 409, "NOT_CANCELLABLE");
  assert.equal((await view(never)).canCancel, false);

  await storeRules();
  const mixed = await payCart([line(a), line(fixed)]); // 2,000, free delivery
  fails(await byKey(mixed, "cancel-quote", { lines: [{ lineId: "L2", quantity: 1 }] }), 409, "NOT_CANCELLABLE");
  const all = await cartCancel(mixed); // "everything" means everything that may be cancelled
  assert.equal(all.order.delivery.status, "awaiting_address");
  assert.deepEqual(all.order.items.map((i) => i.activeQuantity), [0, 1]);
  assert.equal(all.order.canCancel, false);

  const shipped = await payCart([line(a)]);
  ok(await byKey(shipped, "address", ADDRESS));
  ok(await admin.call("PATCH", `/admin/orders/${shipped.orderId}/delivery`, { status: "shipped", courier: "Delhivery", trackingNumber: "TRK123" }));
  const stock = await productStock(a);
  const after = await cartCancel(shipped);
  assert.deepEqual([after.quote.feePaise, after.quote.deliveryRefundPaise, after.quote.refundPaise], [5000, 0, 95000]);
  assert.equal(await productStock(a), stock); // the parcel is out: added back by hand

  await storeRules({ cancellation: { allowAfterShipping: false } });
  const late = await payCart([line(a)]);
  ok(await byKey(late, "address", ADDRESS));
  ok(await admin.call("PATCH", `/admin/orders/${late.orderId}/delivery`, { status: "shipped", courier: "Delhivery", trackingNumber: "TRK124" }));
  fails(await byKey(late, "cancel-quote"), 409, "NOT_CANCELLABLE");
});

await t("cart: the store can cancel items with or without the fee; unpaid and late-paid carts are handled", async () => {
  await storeRules();
  const a = await makeProduct();
  const o = await payCart([line(a, 3)]);
  const path = `/admin/orders/${o.orderId}/cancel-items`;
  const lines = [{ lineId: "L1", quantity: 1 }];
  const free = ok(await admin.call("POST", path, { lines, preview: true }));
  assert.deepEqual([free.quote.feePaise, free.quote.refundPaise], [0, 100000]);
  assert.equal(ok(await admin.call("POST", path, { lines, preview: true, chargeFee: true })).quote.feePaise, 2000);
  fails(await admin.call("POST", path, { lines }), 400, "VALIDATION_ERROR"); // a reason is needed
  const done = ok(await admin.call("POST", path, { lines, note: "Damaged in the warehouse" }));
  assert.equal(done.order.items[0].activeQuantity, 2);
  assert.equal(done.order.cancellations[0].by, "store");
  ok(await admin.call("PATCH", `/admin/orders/${o.orderId}/delivery`, { status: "cancelled", note: "Cannot deliver" }));
  const order = await balanced(o);
  assert.equal(order.refund.amountPaise, order.amountPaise);
  fails(await admin.call("PATCH", `/admin/orders/${o.orderId}`, { stage: "packed" }), 409, "INVALID_STATE"); // not reopened

  const unpaid = await startCart([line(a)]);
  assert.equal((await cartCancel(unpaid)).order.cancellation.paid, false);
  rzpPay(unpaid.checkout.orderId);
  await byKey(unpaid, "verify");
  const lateOrder = await balanced(unpaid);
  assert.equal(lateOrder.status, "paid");
  assert.equal(lateOrder.delivery.status, "cancelled");
  assert.equal(lateOrder.refund.amountPaise, lateOrder.amountPaise);
});

await t("cart: sold out while paying is flagged, and those items cancel with no fee; unpaid carts can be resumed", async () => {
  await storeRules();
  const scarce = await makeProduct({ stock: 1 });
  const first = await startCart([line(scarce)]);
  const second = await startCart([line(scarce)]);
  const again = ok(await byKey(second, "pay"));
  assert.equal(again.orderId, second.orderId); // the same payment is reopened
  for (const o of [first, second]) await byKey(o, "verify", { payload: rzpPay(o.checkout.orderId) });
  const short = await dbOrder(second.orderId);
  assert.equal(short.delivery.stockShort, true);
  const quote = ok(await byKey(second, "cancel-quote"));
  assert.deepEqual([quote.feePaise, quote.refundPaise], [0, short.amountPaise]);

  const other = await makeProduct();
  const failed = await startCart([line(other, 2)]);
  await KidsOrder.updateOne({ orderId: failed.orderId }, { $set: { status: "failed" } });
  gateway.orders.get(failed.checkout.orderId).payments = [];
  const restarted = ok(await byKey(failed, "pay"));
  assert.notEqual(restarted.orderId, failed.orderId);
  assert.equal((await dbOrder(restarted.orderId)).items[0].quantity, 2);
});

await t("cancelling switched off means off: every stage, unpaid, oversold and paid twice; staff still can", async () => {
  await storeRules();
  const item = await makeProduct();
  const book = await printedBook({ stock: 20 });
  // One order for each place it can be, made while cancelling was still allowed.
  const orders = {};
  for (const stage of ["awaiting_address", "placed", "packed", "shipped"]) {
    const o = await payCart([line(item)]);
    if (stage !== "awaiting_address") ok(await byKey(o, "address", ADDRESS));
    if (stage === "packed") ok(await admin.call("PATCH", `/admin/orders/${o.orderId}/delivery`, { status: "packed" }));
    if (stage === "shipped") ok(await admin.call("PATCH", `/admin/orders/${o.orderId}/delivery`, { status: "shipped", courier: "Delhivery", trackingNumber: "TRK100200" }));
    orders[stage] = o;
  }
  const single = await printedStart(book);
  await payFor(single);
  orders["one printed book"] = single;
  orders.unpaid = await startCart([line(item)]);
  const scarce = await makeProduct({ stock: 1 });
  const first = await startCart([line(scarce)]);
  const second = await startCart([line(scarce)]);
  for (const o of [first, second]) await byKey(o, "verify", { payload: rzpPay(o.checkout.orderId) });
  assert.equal((await dbOrder(second.orderId)).delivery.stockShort, true);
  orders.oversold = second;
  const twice = await payCart([line(item)]);
  await KidsOrder.updateOne({ orderId: twice.orderId }, { duplicateOf: orders.placed.orderId });
  orders["paid twice"] = twice;

  await storeRules({ cancellation: { buyerCanCancel: false } });
  for (const [name, o] of Object.entries(orders)) {
    const shown = ok(await byKey(o, "verify")).order;
    assert.equal(shown.canCancel, false, name);
    assert.ok(shown.items.every((i) => !i.canCancel), `${name}: no item button`);
    assert.ok(!shown.cancelPolicy?.blocked, `${name}: nothing said about cancelling`);
    fails(await byKey(o, "cancel-quote"), 409, "NOT_CANCELLABLE");
    fails(await byKey(o, "cancel", { expectedRefundPaise: shown.status === "paid" ? shown.amountPaise : 0 }), 409, "NOT_CANCELLABLE");
    assert.equal((await dbOrder(o.orderId)).cancellation?.at, undefined, `${name}: untouched`);
  }
  // Staff are not limited by the buyer's switch.
  ok(await admin.call("PATCH", `/admin/orders/${orders.oversold.orderId}/delivery`, { status: "cancelled", note: "Sold out" }));

  // A book its seller marked "can't be cancelled" stays so, even if we oversold it.
  await storeRules();
  const fixed = await makeProduct({ stock: 1, cancellation: { allowed: false } });
  const a = await startCart([line(fixed)]);
  const b = await startCart([line(fixed)]);
  for (const o of [a, b]) await byKey(o, "verify", { payload: rzpPay(o.checkout.orderId) });
  assert.equal(ok(await byKey(b, "verify")).order.canCancel, false);
  fails(await byKey(b, "cancel-quote"), 409, "NOT_CANCELLABLE");
});

await t("product ratings: only after delivery, once, never for cancelled items; totals and admin screens follow", async () => {
  await storeRules();
  const a = await makeProduct({ merchandising: { showReviews: true } });
  const b = await makeProduct();
  const o = await payCart([line(a), line(b)]);
  await cartCancel(o, [{ lineId: "L2", quantity: 1 }]);
  fails(await byKey(o, "reviews", { slug: a.slug, kind: "product", rating: 5 }), 403, "NOT_PURCHASED");
  ok(await byKey(o, "address", ADDRESS));
  ok(await admin.call("PATCH", `/admin/orders/${o.orderId}/delivery`, { status: "shipped", courier: "Delhivery", trackingNumber: "TRK200" }));
  ok(await admin.call("PATCH", `/admin/orders/${o.orderId}/delivery`, { status: "delivered" }));
  fails(await byKey(o, "reviews", { slug: b.slug, kind: "product", rating: 5 }), 403, "NOT_PURCHASED");
  const made = ok(await byKey(o, "reviews", { slug: a.slug, kind: "product", rating: 4, comment: "Great fun" }), 201);
  assert.equal(made.rating.average, 4);
  fails(await byKey(o, "reviews", { slug: a.slug, kind: "product", rating: 1 }), 409, "ALREADY_REVIEWED");

  const shown = ok(await request("GET", `/store/products/${a.slug}/reviews`));
  assert.deepEqual([shown.rating.count, shown.reviews[0].comment], [1, "Great fun"]);
  const page = ok(await request("GET", `/store/products/${a.slug}`));
  assert.equal(page.product.rating.average, 4);
  for (const secret of ["sku", "stock", "internalNotes", "internalLink"]) assert.equal(secret in page.product, false, secret);
  assert.ok(ok(await request("GET", "/store/products?sort=rating")).products.length > 0);

  const all = ok(await admin.call("GET", "/admin/reviews"));
  const mine = all.reviews.find((r) => r.bookId === String(a._id));
  assert.deepEqual([mine.kind, mine.book], ["product", a.title]);
  assert.equal(ok(await admin.call("GET", `/admin/reviews/books/${a._id}`)).book.kind, "product");
  ok(await admin.call("PATCH", `/admin/reviews/${mine.id}`, { hidden: true }));
  assert.equal(ok(await request("GET", `/store/products/${a.slug}/reviews`)).rating.count, 0);
  const dash = ok(await admin.call("GET", "/admin/dashboard?days=7&mode=test"));
  assert.ok(dash.latestReviews.some((r) => r.book === a.title));
});

await t("admin products: draft, checklist, publish, stock, trash; settings are checked; admins only", async () => {
  const buyer = await person();
  assert.equal((await buyer.call("GET", "/admin/products")).status, 403);
  const made = ok(await admin.call("POST", "/admin/products", { title: "Space Cards", productType: "flash_cards", stock: 5 }), 201).product;
  assert.equal(made.status, "draft");
  fails(await admin.call("POST", `/admin/products/${made.id}/publish`), 422, "NOT_READY");
  fails(await admin.call("PATCH", `/admin/products/${made.id}`, { version: made.version, pricePaise: 500, mrpPaise: 100 }), 400, "VALIDATION_ERROR");
  fails(await admin.call("PATCH", `/admin/products/${made.id}`, { version: made.version, stock: 99 }), 400, "VALIDATION_ERROR");
  const saved = ok(await admin.call("PATCH", `/admin/products/${made.id}`, {
    version: made.version, pricePaise: 29900, mrpPaise: 39900, specifications: [{ name: "Cards", value: "52" }],
    boxContents: ["52 cards"], cancellation: { feeType: "flat", feeValue: 1500 },
  })).product;
  assert.deepEqual(saved.cancellation, { allowed: true, feeType: "flat", feeValue: 1500 });
  assert.ok(saved.publishIssues.some((i) => i.path === "media.cover"));
  assert.equal(ok(await admin.call("PATCH", `/admin/products/${made.id}/stock`, { mode: "add", quantity: 3, reason: "New delivery" })).stock, 8);
  fails(await admin.call("PATCH", `/admin/products/${made.id}/stock`, { mode: "add", quantity: -30, reason: "Too many" }), 409, "NOT_ENOUGH_STOCK");
  assert.equal(ok(await admin.call("GET", "/admin/products?search=space")).products.length, 1);
  ok(await admin.call("DELETE", `/admin/products/${made.id}`));
  assert.equal(ok(await admin.call("GET", "/admin/products?trash=true")).products.length, 1);
  assert.ok(ok(await admin.call("GET", `/admin/products/${made.id}/history`)).history.length >= 3);

  fails(await admin.call("PATCH", "/admin/settings", { cancellation: { feeType: "percent", feeValue: 150 } }), 400, "VALIDATION_ERROR");
  fails(await admin.call("PATCH", "/admin/settings", { delivery: { chargePaise: -1 } }), 400, "VALIDATION_ERROR");
  await storeRules();
  assert.equal(ok(await request("GET", "/store/shop")).delivery.freeAbovePaise, 150000);
});

/* ---------------- more cancellation controls, and refunds and replacements after delivery ---------------- */

/* Whatever was cancelled or returned: paid = kept items + every refund + every fee. */
const ledger = async (o) => {
  const order = await dbOrder(o.orderId);
  const steps = [...(order.cancellations || []), ...(order.returns || []).filter((r) => r.result).map((r) => r.result)];
  const sum = (f) => steps.reduce((t, s) => t + s[f], 0);
  assert.equal(order.amountPaise, order.cart.subtotalPaise - order.cart.discountPaise + order.cart.shippingPaise + sum("refundPaise") + sum("feePaise"), "money does not add up");
  const slots = [...(order.refundHistory || []), order.refund].filter(Boolean).reduce((t, r) => t + r.amountPaise, 0);
  assert.equal(slots + order.refundQueuedPaise, sum("refundPaise"), "refunds do not add up");
  return order;
};
const allRules = async (changes = {}) => {
  await storeRules(changes);
  const base = {
    cancellation: { allowAfterPacking: true, freeCancelHours: 0, maxCancellations: 0, feeCapPaise: 0, requireReason: false, restoreCouponOnFullCancel: true },
    returns: { enabled: true, faultReportDays: 0, waiveFeeForFault: true, reclaimCouponBelowMinimum: true, refundDeliveryOnFaultReturn: true, policyText: "" },
  };
  ok(await admin.call("PATCH", "/admin/settings", { cancellation: { ...base.cancellation, ...changes.more }, returns: { ...base.returns, ...changes.returns } }));
};
const one = (lineId, quantity = 1) => [{ lineId, quantity }];

await t("ten items cancelled one by one end at the same money as all at once (fees, coupon, delivery)", async () => {
  await allRules();
  await KidsCoupon.create({ code: "TEN200", type: "fixed", value: 20000, minOrderPaise: 200000, perBuyerLimit: 0 });
  const items = [];
  // Cheap items first: the delivery charge is more than one of them is worth.
  for (const price of [1000, 1000, 1500, 30000, 30000, 30000, 30000, 30000, 40000, 40000]) items.push(await makeProduct({ pricePaise: price, mrpPaise: price }));
  const lines = () => items.map((p) => line(p));
  const together = await payCart(lines(), { couponCode: "TEN200" });
  const apart = await payCart(lines(), { couponCode: "TEN200" });
  const all = await cartCancel(together);
  let refunded = 0;
  let fees = 0;
  for (let i = 1; i <= 10; i += 1) {
    const step = await cartCancel(apart, one(`L${i}`));
    refunded += step.quote.refundPaise;
    fees += step.quote.feePaise;
    await ledger(apart);
  }
  const whole = await ledger(together);
  assert.equal(refunded + fees, whole.amountPaise);
  assert.equal(all.quote.refundPaise + all.quote.feePaise, whole.amountPaise);
  const done = await dbOrder(apart.orderId);
  assert.equal(done.delivery.status, "cancelled");
  assert.equal(done.cancellations.length, 10);
  assert.deepEqual([refunded, fees], [all.quote.refundPaise, all.quote.feePaise], "one by one differs from all at once");
});

await t("a delivery charge too big for one cheap item is finished by the next cancellation", async () => {
  await allRules({ cancellation: { feeType: "none", feeValue: 0 } });
  const cheap = await makeProduct({ pricePaise: 1000, mrpPaise: 1000 });
  const mid = await makeProduct({ pricePaise: 90000, mrpPaise: 90000 });
  const keep = await makeProduct({ pricePaise: 60000, mrpPaise: 60000 });
  const o = await payCart([line(cheap), line(mid), line(keep)]); // 1,510: ships free from 1,500
  const first = await cartCancel(o, one("L1")); // keeps 1,500: still free
  assert.deepEqual([first.quote.deliveryChargedPaise, first.quote.refundPaise], [0, 1000]);
  const p = await payCart([line(cheap, 2), line(keep, 2), line(mid)]); // 2,120
  await cartCancel(p, one("L3")); // keeps 1,220: delivery due
  assert.equal((await ledger(p)).cart.shippingPaise, 4900);

  const small = await makeProduct({ pricePaise: 150000, mrpPaise: 150000 });
  const q = await payCart([line(cheap), line(small)]);
  const clipped = await cartCancel(q, one("L2")); // keeps 10.00
  assert.equal(clipped.quote.refundPaise, 150000 - 4900);
  const r = await payCart([line(cheap), line(keep, 3)]); // 1,810
  await KidsOrder.updateOne({ orderId: r.orderId }, { $set: { "cart.rules.freeAbovePaise": 181000 } });
  const a = await cartCancel(r, one("L1")); // item worth 10, charge 49: only 10 can be taken now
  assert.deepEqual([a.quote.deliveryChargedPaise, a.quote.refundPaise], [1000, 0]);
  const b = await cartCancel(r, one("L2")); // the other 39 is collected here
  assert.deepEqual([b.quote.deliveryChargedPaise, b.quote.refundPaise], [3900, 60000 - 3900]);
  assert.equal((await ledger(r)).cart.shippingPaise, 4900);
});

await t("printed books in the cart follow their own cancellable switch and fee setting", async () => {
  await allRules();
  const none = await printedBook({ cancellationFeeType: "none", cancellationFeePaise: 700 });
  const percent = await printedBook({ cancellationFeeType: "percent", cancellationFeePercent: 20 });
  const usual = await printedBook();
  const fixed = await printedBook({ cancellable: false });
  const game = await makeProduct();
  const quote = await quoteCart([line(none), line(percent), line(usual), line(fixed), line(game)]);
  assert.deepEqual(quote.lines.map((l) => [l.cancellable, l.feeRule.type, l.feeRule.value]), [
    [true, "none", 0], [true, "percent", 20], [true, "flat", 2000], [false, "flat", 2000], [true, "flat", 2000]]);
  const o = await payCart([line(none), line(percent), line(fixed), line(game)]);
  fails(await byKey(o, "cancel-quote", { lines: one("L3") }), 409, "NOT_CANCELLABLE");
  assert.equal(ok(await byKey(o, "cancel-quote", { lines: one("L1") })).feePaise, 0);
  assert.equal(ok(await byKey(o, "cancel-quote", { lines: one("L2") })).feePaise, Math.floor(29900 * 0.2));
  const done = await cartCancel(o);
  assert.deepEqual(done.order.items.map((i) => i.activeQuantity), [0, 0, 1, 0]);

  const single = await printedStart(fixed);
  await payFor(single);
  fails(await byKey(single, "cancel-quote"), 409, "NOT_CANCELLABLE");
});

await t("store controls: free window, fee cap, number of cancellations, reason, packed stage, staff's own fee", async () => {
  const a = await makeProduct();
  await allRules({ more: { freeCancelHours: 2 } });
  const early = await payCart([line(a, 2)]);
  assert.equal(ok(await byKey(early, "cancel-quote", { lines: one("L1") })).feePaise, 0);
  await KidsOrder.updateOne({ orderId: early.orderId }, { $set: { "payment.paidAt": new Date(Date.now() - 3 * 3600_000) } });
  assert.equal(ok(await byKey(early, "cancel-quote", { lines: one("L1") })).feePaise, 2000);

  await allRules({ more: { feeCapPaise: 3000 } });
  const capped = await payCart([line(a, 3)]);
  assert.equal((await cartCancel(capped, one("L1"))).quote.feePaise, 2000);
  assert.equal((await cartCancel(capped, one("L1"))).quote.feePaise, 1000);
  assert.equal((await cartCancel(capped, one("L1"))).quote.feePaise, 0);
  await ledger(capped);

  await allRules({ more: { maxCancellations: 1, requireReason: true } });
  const limited = await payCart([line(a, 3)]);
  const quote = ok(await byKey(limited, "cancel-quote", { lines: one("L1") }));
  fails(await byKey(limited, "cancel", { expectedRefundPaise: quote.refundPaise, lines: one("L1") }), 400, "VALIDATION_ERROR");
  ok(await byKey(limited, "cancel", { expectedRefundPaise: quote.refundPaise, lines: one("L1"), reason: "Changed my mind" }));
  fails(await byKey(limited, "cancel-quote", { lines: one("L1") }), 409, "NOT_CANCELLABLE");
  // staff are not limited, and may type their own fee
  const path = `/admin/orders/${limited.orderId}/cancel-items`;
  const mine = ok(await admin.call("POST", path, { lines: one("L1"), customFeePaise: 555, note: "Agreed on the phone" }));
  assert.equal(mine.order.cancellations.at(-1).feePaise, 555);
  await ledger(limited);

  await allRules({ more: { allowAfterPacking: false } });
  const packed = await payCart([line(a)]);
  ok(await byKey(packed, "address", ADDRESS));
  ok(await byKey(packed, "cancel-quote"));
  ok(await admin.call("PATCH", `/admin/orders/${packed.orderId}/delivery`, { status: "packed" }));
  fails(await byKey(packed, "cancel-quote"), 409, "NOT_CANCELLABLE");
});

await t("coupons: each can keep or re-check its discount; a full cancel can give the use back", async () => {
  await allRules({ cancellation: { reclaimCouponBelowMinimum: true } });
  await KidsCoupon.create({ code: "STAYS", type: "fixed", value: 20000, minOrderPaise: 200000, perBuyerLimit: 1, onPartialCancel: "keep" });
  await KidsCoupon.create({ code: "CHECKS", type: "fixed", value: 20000, minOrderPaise: 200000, perBuyerLimit: 1, usageLimit: 1, onPartialCancel: "recheck" });
  const a = await makeProduct();
  const kept = await payCart([line(a, 3)], { couponCode: "STAYS" });
  assert.equal((await cartCancel(kept, one("L1", 2))).quote.couponTakenBackPaise, 0);

  await allRules({ cancellation: { reclaimCouponBelowMinimum: false } });
  const email = "coupon-again@example.com";
  const checked = await payCart([line(a, 3)], { couponCode: "CHECKS", email });
  assert.equal((await cartCancel(checked, one("L1", 2))).quote.couponTakenBackPaise, 6667);
  assert.equal((await KidsCoupon.findOne({ code: "CHECKS" })).usedCount, 1);
  await cartCancel(checked);
  assert.equal((await KidsCoupon.findOne({ code: "CHECKS" })).usedCount, 0);
  assert.equal((await quoteCart([line(a, 3)], { couponCode: "CHECKS", email })).discountPaise, 20000);
});

const delivered = async (items, extra) => {
  const o = await payCart(items, extra);
  ok(await byKey(o, "address", ADDRESS));
  ok(await admin.call("PATCH", `/admin/orders/${o.orderId}/delivery`, { status: "shipped", courier: "Delhivery", trackingNumber: "TRK900" }));
  ok(await admin.call("PATCH", `/admin/orders/${o.orderId}/delivery`, { status: "delivered" }));
  return o;
};
const returnable = (returns, fields = {}) => makeProduct({ returns: { returnDays: 7, replacementDays: 10, returnFeeType: "flat", returnFeeValue: 3000, replacementFeePaise: 2500, ...returns }, ...fields });
const ask = (o, body) => byKey(o, "returns", { type: "refund", reason: "not_needed", lines: one("L1"), ...body });
const act = (o, id, action, body = {}) => admin.call("POST", `/admin/orders/${o.orderId}/returns/${id}/${action}`, body);
const daysAgo = (o, days) => KidsOrder.updateOne({ orderId: o.orderId }, { $set: { "delivery.deliveredAt": new Date(Date.now() - days * 86400_000) } });

await t("returns: only what each item offers, only after delivery, only in time", async () => {
  await allRules();
  const yes = await returnable();
  const swapOnly = await returnable({ returnDays: 0 });
  const never = await makeProduct();
  const early = await payCart([line(yes)]);
  fails(await ask(early), 409, "NOT_RETURNABLE");

  const o = await delivered([line(yes, 2), line(swapOnly), line(never)]);
  const shown = await view(o);
  assert.deepEqual(shown.items.map((i) => Boolean(i.returnOptions)), [true, true, false]);
  assert.equal(shown.items[1].returnOptions.refundUntil, null);
  fails(await ask(o, { lines: one("L2") }), 409, "NOT_RETURNABLE");
  fails(await ask(o, { lines: one("L3") }), 409, "NOT_RETURNABLE");
  fails(await ask(o, { lines: one("L3"), reason: "damaged" }), 409, "NOT_RETURNABLE");
  fails(await ask(o, { lines: one("L1", 3) }), 409, "NOT_RETURNABLE");
  fails(await ask(o, { reason: "because" }), 400, "VALIDATION_ERROR");
  ok(await byKey(o, "returns/quote", { type: "replacement", reason: "not_needed", lines: one("L2") }));

  await daysAgo(o, 8);
  fails(await ask(o), 409, "NOT_RETURNABLE"); // refund ended at 7 days
  ok(await ask(o, { type: "replacement" }));
  await daysAgo(o, 11);
  fails(await ask(o, { type: "replacement", lines: one("L2") }), 409, "NOT_RETURNABLE");

  // The store may still accept damaged items, if it chooses to.
  await allRules({ returns: { faultReportDays: 3 } });
  const faulty = await delivered([line(never)]);
  fails(await ask(faulty), 409, "NOT_RETURNABLE");
  ok(await ask(faulty, { reason: "damaged" }));

  await allRules({ returns: { enabled: false } });
  fails(await ask(await delivered([line(yes)])), 409, "NOT_RETURNABLE");
});

await t("returns: request, approve, receive, refund with the item's fee; rules are the ones agreed when ordering", async () => {
  await allRules();
  const item = await returnable();
  const o = await delivered([line(item, 3)]);
  await KidsProduct.updateOne({ _id: item._id }, { $set: { "returns.returnDays": 0, "returns.returnFeeValue": 9000 } });

  const sent = await Promise.all([ask(o, { lines: one("L1", 3) }), ask(o, { lines: one("L1", 3) })]);
  assert.equal(sent.filter((r) => r.status === 200).length, 1); // the same units can't be asked for twice
  fails(await ask(o), 409, "NOT_RETURNABLE");
  assert.equal(ok(await admin.call("GET", "/admin/attention")).attention.returnsToReview >= 1, true);
  const listed = ok(await admin.call("GET", `/admin/returns?search=${o.orderId}`)).returns[0];
  assert.deepEqual(listed.request.actions, ["approve", "reject"]);

  fails(await act(o, "R1", "reject"), 400, "VALIDATION_ERROR");
  fails(await act(o, "R1", "complete-refund"), 409, "INVALID_STATE");
  ok(await act(o, "R1", "reject", { message: "Please send photos to support" }));
  ok(await ask(o, { lines: one("L1", 2) })); // rejected units are free to ask about again
  ok(await act(o, "R2", "approve", { message: "Our courier will collect it" }));
  const stock = await productStock(item);
  ok(await act(o, "R2", "receive", { restock: true }));
  assert.equal(await productStock(item), stock + 2);

  const preview = ok(await admin.call("GET", `/admin/orders/${o.orderId}/returns/R2/refund-preview`)).quote;
  assert.deepEqual([preview.itemsPaise, preview.feePaise, preview.refundPaise], [200000, 6000, 194000]);
  fails(await act(o, "R2", "complete-refund", { expectedRefundPaise: 1 }), 409, "REFUND_CHANGED");
  const twice = await Promise.all([act(o, "R2", "complete-refund"), act(o, "R2", "complete-refund", { restock: true })]);
  assert.equal(twice.filter((r) => r.status === 200).length, 1);
  assert.equal(await productStock(item), stock + 2); // never put back twice
  let order = await ledger(o);
  assert.deepEqual([order.refund.status, order.refund.amountPaise, order.items[0].returnedQuantity], ["requested", 194000, 2]);
  ok(await refund(o));
  assert.equal(gateway.refunds.at(-1).amount, 194000);

  // the last one: a second refund with its own id
  ok(await ask(o));
  ok(await act(o, "R3", "approve", { chargeFee: false }));
  ok(await act(o, "R3", "complete-refund"));
  ok(await refund(o));
  order = await ledger(o);
  assert.equal(order.cart.subtotalPaise, 0);
  assert.notEqual(gateway.refunds.at(-1).receipt, gateway.refunds.at(-2).receipt);
  assert.equal(order.refundedBeforePaise + order.refund.amountPaise, 294000);
  fails(await admin.call("PATCH", `/admin/orders/${o.orderId}`, { stage: "shipped" }), 409, "INVALID_STATE");
});

await t("returns: coupon shares come off each refund; damaged items cost no fee unless staff decide otherwise", async () => {
  await allRules();
  await KidsCoupon.create({ code: "RET200", type: "fixed", value: 20000, minOrderPaise: 200000, perBuyerLimit: 0 });
  const item = await returnable();
  const changedMind = await delivered([line(item, 3)], { couponCode: "RET200" }); // 3,000 - 200
  ok(await ask(changedMind, { lines: one("L1", 2) }));
  ok(await act(changedMind, "R1", "approve"));
  ok(await act(changedMind, "R1", "complete-refund"));
  const a = (await ledger(changedMind)).returns[0].result;
  assert.deepEqual([a.couponSharePaise, a.couponTakenBackPaise, a.feePaise, a.refundPaise], [13333, 6667, 6000, 200000 - 13333 - 6667 - 6000]);

  const broken = await delivered([line(item, 3)], { couponCode: "RET200" });
  const q = ok(await byKey(broken, "returns/quote", { type: "refund", reason: "damaged", lines: one("L1", 2) })).quote;
  assert.deepEqual([q.couponTakenBackPaise, q.feePaise, q.refundPaise], [0, 0, 200000 - 13333]);
  ok(await ask(broken, { reason: "damaged", lines: one("L1", 2) }));
  ok(await act(broken, "R1", "approve", { chargeFee: true }));
  assert.equal(ok(await admin.call("GET", `/admin/orders/${broken.orderId}/returns/R1/refund-preview`)).quote.feePaise, 6000);
});

await t("replacement: the buyer pays the fee online, then it is sent from stock; a failed one pays the fee back", async () => {
  await allRules();
  const item = await returnable({}, { stock: 3 });
  const o = await delivered([line(item, 2)]);
  ok(await ask(o, { type: "replacement" }));
  fails(await byKey(o, "returns/R1/pay"), 409, "INVALID_STATE"); // not before approval
  ok(await act(o, "R1", "approve"));
  fails(await act(o, "R1", "ship", { courier: "Delhivery", trackingNumber: "TRK901" }), 409, "FEE_UNPAID");
  const pay = ok(await byKey(o, "returns/R1/pay"));
  assert.equal(pay.amountPaise, 2500);
  assert.equal(ok(await byKey(o, "returns/R1/pay")).checkout.orderId, pay.checkout.orderId);
  assert.equal(ok(await byKey(o, "returns/R1/verify")).state, "pending");
  assert.equal(ok(await byKey(o, "returns/R1/verify", { payload: rzpPay(pay.checkout.orderId) })).state, "paid");
  fails(await byKey(o, "returns/R1/withdraw"), 409, "INVALID_STATE");
  const before = await productStock(item);
  ok(await act(o, "R1", "ship", { courier: "Delhivery", trackingNumber: "TRK901" }));
  assert.equal(await productStock(item), before - 1);
  ok(await act(o, "R1", "complete-replacement"));
  assert.equal((await dbOrder(o.orderId)).refund, undefined); // a replacement refunds nothing
  fails(await ask(o, { lines: one("L1", 2) }), 409, "NOT_RETURNABLE"); // the replaced piece is used up

  // no stock to send: becomes a refund, and the fee paid is returned once
  ok(await ask(o, { type: "replacement" }));
  ok(await act(o, "R2", "approve"));
  const second = ok(await byKey(o, "returns/R2/pay"));
  rzpPay(second.checkout.orderId); // paid, then the page was closed
  await KidsProduct.updateOne({ _id: item._id }, { $set: { stock: 0 } });
  fails(await act(o, "R2", "ship", { courier: "Delhivery", trackingNumber: "TRK902" }), 409, "NOT_ENOUGH_STOCK");
  const switched = ok(await act(o, "R2", "switch-to-refund", { message: "Sold out, so we'll refund you" })).order.returns[1];
  assert.deepEqual([switched.type, switched.fee.status, switched.chargeFee], ["refund", "refund_due", false]);
  const sentBefore = gateway.refunds.length;
  const both = await Promise.all([act(o, "R2", "refund-fee"), act(o, "R2", "refund-fee")]);
  assert.ok(both.some((r) => r.status === 200));
  assert.equal(gateway.refunds.length, sentBefore + 1);
  assert.equal(gateway.refunds.at(-1).amount, 2500);
  ok(await act(o, "R2", "complete-refund"));
  assert.equal((await ledger(o)).returns[1].result.feePaise, 0);
});

await t("returns work for the single printed-book button too", async () => {
  await allRules();
  const book = await printedBook({ returnDays: 7, returnFeeType: "percent", returnFeeValue: 10 });
  const o = await printedStart(book, { quantity: 2 });
  await payFor(o);
  ok(await byKey(o, "address", ADDRESS));
  ok(await admin.call("PATCH", `/admin/orders/${o.orderId}/delivery`, { status: "shipped", courier: "Delhivery", trackingNumber: "TRK903" }));
  ok(await admin.call("PATCH", `/admin/orders/${o.orderId}/delivery`, { status: "delivered" }));
  ok(await ask(o));
  ok(await act(o, "R1", "approve"));
  ok(await act(o, "R1", "complete-refund"));
  const order = await dbOrder(o.orderId);
  assert.deepEqual([order.returns[0].result.feePaise, order.refund.amountPaise], [2990, 29900 - 2990]);
  ok(await refund(o));
});

/* ---------------- printed bundles: one set, one line ---------------- */

await t("cart: each line says how many can be had, and follows the stock as others buy", async () => {
  await storeRules();
  const game = await makeProduct({ stock: 5 });
  const most = async (items) => (await quoteCart(items)).lines.map((l) => [l.maxQuantity, l.problem?.code ?? null]);
  assert.deepEqual(await most([line(game, 5)]), [[5, null]]);
  assert.deepEqual(await most([line(game, 6)]), [[5, "OUT_OF_STOCK"]]);
  assert.equal(ok(await request("GET", `/store/products/${game.slug}`)).product.maxPerOrder, 5);

  await payCart([line(game, 3)]); // someone else buys
  assert.deepEqual(await most([line(game, 5)]), [[2, "OUT_OF_STOCK"]]);
  await payCart([line(game, 2)]);
  assert.deepEqual(await most([line(game, 5)]), [[0, "OUT_OF_STOCK"]]);

  const endless = await makeProduct({ stock: 0, allowBackorder: true, maxPerOrder: 4 });
  const uncounted = await makeProduct({ stock: 0, trackStock: false, maxPerOrder: 3 });
  assert.deepEqual(await most([line(endless, 4), line(uncounted, 3)]), [[4, null], [3, null]]);
});

let sets = 0;
const printedSet = async (books, physical = {}) => {
  const n = ++sets;
  return KidsBundle.create({
    title: `Set ${n}`, slug: `set-${n}`, status: "published", books: books.map((b) => b._id), createdBy: new mongoose.Types.ObjectId(),
    formats: { physical: { enabled: true, pricePaise: 100000, sku: `SET-${n}`, maxPerOrder: 5, ...physical } },
  });
};
const setBook = (fields = {}) => printedBook({ pricePaise: 60000, mrpPaise: 70000, stock: 5, returnDays: 7, replacementDays: 10, returnFeeType: "flat", returnFeeValue: 1000, cancellationFeePaise: 1500, ...fields });
const setLine = (set, quantity = 1) => ({ kind: "bundle", slug: set.slug, quantity });
const copies = async (b) => (await KidsBook.findById(b._id)).formats.physical.stock;

await t("printed bundles: priced as a set, shown in the shop, with rules taken from every book", async () => {
  await allRules();
  const a = await setBook();
  const b = await setBook({ returnDays: 3, stock: 2 });
  const set = await printedSet([a, b]);
  const q = await quoteCart([setLine(set, 2)]);
  const l = q.lines[0];
  assert.deepEqual([l.unitPricePaise, l.mrpPaise, l.totalPaise], [100000, 140000, 200000]);
  assert.deepEqual(l.feeRule, { type: "flat", value: 3000 });
  assert.deepEqual([l.returnPolicy.returnDays, l.returnPolicy.replacementDays, l.returnPolicy.returnFeeValue], [3, 10, 2000]);
  assert.equal((await quoteCart([setLine(set, 3)])).lines[0].problem.code, "OUT_OF_STOCK"); // the scarcer book has 2
  // a single copy of a book plus sets that hold it must fit together
  const both = await quoteCart([setLine(set, 2), line(b, 1)]);
  assert.equal(both.lines[0].problem.code, "OUT_OF_STOCK");
  assert.deepEqual(both.lines.map((x) => x.maxQuantity), [1, 1]); // the book bought alone leaves 1 for sets
  assert.equal(both.ready, false);

  const listed = ok(await request("GET", "/store/bundles?format=physical")).bundles.find((x) => x.slug === set.slug);
  assert.deepEqual([listed.pricePaise, listed.separatePaise, listed.canBuy, listed.cancellable], [100000, 120000, true, true]);
  assert.equal("stock" in listed, false);
  const offered = ok(await request("GET", `/store/books/${a.slug}`)).book.bundles;
  assert.deepEqual(offered.map((x) => [x.slug, x.format, x.pricePaise, x.items.length]), [[set.slug, "physical", 100000, 2]]);
  assert.equal(ok(await request("GET", `/store/bundles/${set.slug}?format=any`)).bundle.format, "physical");
  assert.equal(ok(await request("GET", `/store/bundles/${set.slug}?format=physical`)).bundle.books.length, 2);
  assert.equal(ok(await request("GET", "/store/bundles")).bundles.some((x) => x.slug === set.slug), false); // not a digital one
  fails(await request("GET", `/store/bundles/${set.slug}`), 404, "NOT_FOUND");

  await KidsBook.updateOne({ _id: b._id }, { $set: { "formats.physical.cancellable": false } });
  assert.equal((await quoteCart([setLine(set)])).lines[0].cancellable, false);
  await KidsBook.updateOne({ _id: a._id }, { $set: { status: "draft" } });
  assert.equal((await quoteCart([setLine(set)])).lines[0].problem.code, "NOT_FOR_SALE");
});

await t("books page shelf: books and sets in one list, filtered, searched, sorted and paged together", async () => {
  const tag = "Zebrashelf";
  const list = [];
  for (let i = 0; i < 5; i += 1) {
    const book = await setBook();
    await KidsBook.updateOne({ _id: book._id }, { $set: { title: `${tag} ${i}`, categories: [i ? "Shelf plain" : "Shelf rare"] } });
    list.push(await KidsBook.findById(book._id));
  }
  const printed = await printedSet([list[0], list[1]]);
  const pdfs = [await makeBook({ price: 5000 }), await makeBook({ price: 6000 })];
  const printable = await makeBundle(pdfs, 7000);
  await KidsBundle.updateOne({ _id: printable._id }, { title: `${tag} download pack` });
  const shelf = async (query) => ok(await request("GET", `/store/shelf?${query}`));
  const names = (r) => r.items.map((x) => x.slug);

  // the printed set matches through its books, the printable one by its own name
  const all = await shelf(`search=${tag}&limit=48`);
  assert.deepEqual([all.total, all.bookCount, all.bundleCount], [7, 5, 2]);
  assert.deepEqual(all.items.map((x) => x.type), ["book", "book", "bundle", "book", "book", "book", "bundle"]);
  const pages = [await shelf(`search=${tag}&limit=3`), await shelf(`search=${tag}&limit=3&page=2`), await shelf(`search=${tag}&limit=3&page=3`)];
  assert.deepEqual(pages.flatMap(names), names(all));
  assert.equal(pages[0].pages, 3);

  const only = await shelf(`search=${tag}&format=bundles`);
  assert.deepEqual([only.bookCount, names(only).sort()], [0, [printed.slug, printable.slug].sort()]);
  // (these printed books are also sold as printable ones, so they show there too)
  const downloads = await shelf(`search=${tag}&format=digital&limit=48`);
  assert.deepEqual([downloads.bookCount, downloads.items.filter((x) => x.type === "bundle").map((x) => x.slug)], [5, [printable.slug]]);
  const physical = await shelf(`search=${tag}&format=physical&limit=48`);
  assert.deepEqual([physical.bookCount, physical.items.filter((x) => x.type === "bundle").map((x) => x.slug)], [5, [printed.slug]]);

  // a filter keeps the sets that hold a matching book
  const rare = await shelf("category=Shelf%20rare");
  assert.deepEqual(names(rare), [list[0].slug, printed.slug]);

  const cheap = (await shelf(`search=${tag}&sort=price_low&limit=48`)).items;
  const priceOf = (x) => (x.type === "bundle" ? x.pricePaise : Math.min(...[x.physical?.pricePaise, x.digital?.pricePaise].filter((v) => v !== undefined)));
  assert.deepEqual(cheap.map(priceOf), cheap.map(priceOf).toSorted((a, b) => a - b));
  assert.equal(cheap[0].slug, printable.slug);
  fails(await request("GET", "/store/shelf?format=nope"), 400, "VALIDATION_ERROR");
  await KidsBundle.deleteMany({ _id: { $in: [printed._id, printable._id] } });
  await KidsBook.deleteMany({ _id: { $in: [...list, ...pdfs].map((b) => b._id) } });
});

await t("printed bundles: stock leaves every book and comes back per set; part cancels refund a set each", async () => {
  await allRules();
  const a = await setBook();
  const b = await setBook();
  const set = await printedSet([a, b]);
  const o = await payCart([setLine(set, 2), line(a, 1)]);
  assert.deepEqual([await copies(a), await copies(b)], [2, 3]);
  assert.equal((await KidsBundle.findById(set._id)).stats.unitsSold, 2);
  const shown = await view(o);
  assert.deepEqual([shown.items[0].kind, shown.items[0].includes.length, shown.items[0].canReview], ["bundle", 2, false]);

  const one1 = await cartCancel(o, one("L1"));
  assert.equal(one1.quote.feePaise, 3000);
  assert.deepEqual([await copies(a), await copies(b)], [3, 4]);
  await ledger(o);
  await cartCancel(o);
  assert.deepEqual([await copies(a), await copies(b)], [5, 5]);
  assert.equal((await KidsBundle.findById(set._id)).stats.unitsSold, 0);
  await ledger(o);
  const listed = ok(await admin.call("GET", `/admin/orders?search=${o.orderId}`)).orders[0];
  assert.deepEqual([listed.items[0].kind, listed.items[0].includes.length], ["bundle", 2]);
  ok(await admin.call("GET", "/admin/dashboard?days=7&mode=test"));
});

await t("printed bundles: returned and replaced as whole sets; the books can then be reviewed; deleting restocks", async () => {
  await allRules();
  const a = await setBook();
  const b = await setBook();
  const set = await printedSet([a, b]);
  const o = await delivered([setLine(set, 2)]);
  const { hasBought } = await import("../../services/kids/reviews.js");
  const buyer = await KidsUser.create({ name: "Set Buyer", email: (await dbOrder(o.orderId)).customer.email, passwordHash: "x", emailVerifiedAt: new Date() });
  assert.equal(await hasBought(buyer, a._id), true);

  ok(await ask(o, { type: "replacement" }));
  ok(await act(o, "R1", "approve", { chargeFee: false }));
  await KidsBook.updateOne({ _id: b._id }, { $set: { "formats.physical.stock": 0 } });
  fails(await act(o, "R1", "ship", { courier: "Delhivery", trackingNumber: "TRK950" }), 409, "NOT_ENOUGH_STOCK");
  assert.equal(await copies(a), 3); // nothing kept back from the other book
  await KidsBook.updateOne({ _id: b._id }, { $set: { "formats.physical.stock": 3 } });
  ok(await act(o, "R1", "ship", { courier: "Delhivery", trackingNumber: "TRK950" }));
  assert.deepEqual([await copies(a), await copies(b)], [2, 2]);

  ok(await ask(o));
  ok(await act(o, "R2", "approve"));
  ok(await act(o, "R2", "receive", { restock: true }));
  assert.deepEqual([await copies(a), await copies(b)], [3, 3]);
  ok(await act(o, "R2", "complete-refund"));
  const order = await ledger(o);
  assert.deepEqual([order.returns[1].result.feePaise, order.returns[1].result.refundPaise], [2000, 98000]);

  const fresh = await payCart([setLine(set)]);
  const before = [await copies(a), await copies(b)];
  ok(await admin.call("DELETE", `/admin/orders/${fresh.orderId}`, { confirm: fresh.orderId }));
  assert.deepEqual([await copies(a), await copies(b)], [before[0] + 1, before[1] + 1]);
});

await t("brand: store emails are sent as thedoodle, with the logo and no Target Trek name", async () => {
  const keep = process.env.KIDS_PRODUCT_NAME;
  delete process.env.KIDS_PRODUCT_NAME;
  try {
    redisServer.flush();
    const before = mails.length;
    const o = await printedStart(await printedBook());
    await payFor(o);
    await until(async () => mails.slice(before).some((m) => m.subject.includes(o.orderId)), "brand mail");
    const mail = mails.slice(before).find((m) => m.subject.includes(o.orderId));
    assert.equal(mail.from, "thedoodle <purchases@thedoodle.in>"); // order emails, with no setting at all
    assert.match(mail.subject, /\| thedoodle$/);
    // The logo is the live public file, even when the site itself runs on localhost.
    assert.match(mail.html, /<img src="https:\/\/thedoodle\.in\/email-logo\.png"[^>]*alt="thedoodle"/);
    assert.doesNotMatch(`${mail.from} ${mail.subject} ${mail.html} ${mail.text}`, /target\s*trek/i);
    process.env.KIDS_PURCHASE_MAIL_FROM = "orders@thedoodle.in";
    ok(await admin.call("POST", `/admin/orders/${o.orderId}/resend-email`));
    await until(async () => mails.slice(before).some((m) => m.from === "thedoodle <orders@thedoodle.in>"), "changed address");
  } finally {
    delete process.env.KIDS_PURCHASE_MAIL_FROM;
    process.env.KIDS_PRODUCT_NAME = keep;
  }
});

await t("emails: refunds on an order that carries on say so, are sent once per change, and are phone-ready", async () => {
  const { purchaseEmail } = await import("../../services/kids/orders/mailTemplate.js");
  const base = {
    orderId: "KID_x", kind: "physical", guest: false, customer: { name: "Asha Verma", email: "a@example.com" }, amountPaise: 34900, shippingPaise: 5000,
    payment: { paidAt: new Date() }, items: [{ title: "<b>Mango</b> Tree", quantity: 1, pricePaise: 29900, files: [] }],
    delivery: { status: "delivered" }, refund: { status: "processing", amountPaise: 29900, gatewayRefundId: "rfnd_9" }, email: { about: "refund" },
  };
  const send = (extra) => purchaseEmail({ order: { ...base, ...extra }, attached: [], later: [], part: 1, parts: 1 });
  const started = send({});
  assert.match(started.subject, /refund has started/);
  assert.match(started.text, /Refund amount: Rs 299/);
  assert.match(started.text, /Refund reference: rfnd_9/);
  assert.doesNotMatch(started.text, /has arrived/);
  assert.match(send({ refund: { status: "refunded", amountPaise: 29900 } }).subject, /refund is complete/);
  assert.match(send({ email: {} }).subject, /has arrived/);
  assert.match(started.html, /name="viewport"/);
  assert.match(started.html, /padding:12px 14px 4px/);
  assert.ok(!started.html.includes("<b>Mango</b>"), "titles are escaped");
  const store = send({ delivery: { status: "cancelled" }, email: {}, refund: { status: "requested", amountPaise: 34900 }, cancellation: { by: "store", feePaise: 0, refundPaise: 34900 } });
  assert.match(store.subject, /We cancelled your order/);
  assert.match(store.text, /Cancellation fee: None/);

  const o = await cancelledOrder();
  gateway.refundMode = "slow";
  ok(await adminRefund(o.orderId));
  const count = () => mails.filter((m) => m.subject.includes(o.orderId) && /refund has started/.test(m.subject)).length;
  await until(async () => count() === 1, "refund started mail");
  ok(await adminCheck(o.orderId));
  await checkOpenRefunds({ olderThanMs: 0, limit: 50 });
  await sleep(150);
  assert.equal(count(), 1);
});

await t("emails: a bundle purchase lists each book's files, under the book", async () => {
  const { purchaseEmail } = await import("../../services/kids/orders/mailTemplate.js");
  const items = [{ title: "Book A", files: [] }, { title: "Book <B>", files: [], expiresAt: new Date("2030-01-05T12:00:00Z"), maxDownloads: 1 }];
  const message = purchaseEmail({
    order: { orderId: "KID_b", kind: "digital", guest: true, customer: { name: "Asha" }, amountPaise: 19900, payment: { paidAt: new Date() }, bundle: { title: "Story Pack" }, items, email: {} },
    files: [{ item: items[0], name: "Book A.pdf", size: 2_500_000, attached: true }, { item: items[1], name: "Book <B>.pdf", size: 900, attached: false }],
  });
  assert.match(message.subject, /Your printable books: Story Pack \| /);
  assert.match(message.text, /Book A\n- Book A\.pdf \(2\.4 MB · Attached to this email\)/);
  assert.match(message.text, /Book <B>\n- Book <B>\.pdf \(1 KB · Get it from the download button\)/);
  assert.match(message.html, /Your bundle is ready/);
  assert.ok(!message.html.includes("<B>"), "titles are escaped");
  assert.match(message.text, /1 of your 2 files is attached/);
  assert.match(message.text, /Download your files by 5 Jan 2030/);
  assert.match(message.text, /downloaded 1 time from our website/);
  assert.match(message.text, /#key=/);
});

await t("emails: account messages render, and the code stays out of the preview line", async () => {
  const kit = await import("../../services/kids/emails/account.js");
  const code = kit.otpMessage({ purpose: "reset", name: "Asha Verma", code: "482913" });
  assert.match(code.subject, /Reset your password/);
  assert.match(code.text, /\n482913\n/);
  assert.doesNotMatch(/display:none[^>]*>([^<]*)</.exec(code.html)[1], /482913/);
  for (const m of [kit.welcomeMessage({ name: "Asha" }), kit.passwordChangedMessage({ name: "Asha" }), kit.alreadyRegisteredMessage()]) assert.ok(m.subject && m.text && m.html.includes("email-logo.png"));
});

await t("emails: marking a parcel delivered tells the buyer once", async () => {
  const { updateDelivery } = await import("../../services/kids/orders/delivery.js");
  const source = await KidsOrder.findOne({ kind: "physical", status: "paid", "delivery.address.line1": { $exists: true } }).lean();
  delete source._id;
  const shippedOrder = await KidsOrder.create({
    ...source, orderId: "KID_delivered_mail", payment: { ...source.payment, paymentId: "pay_delivered_mail" },
    delivery: { status: "shipped", address: source.delivery.address, courier: "India Post", trackingNumber: "IP1" },
  });
  await updateDelivery(shippedOrder, { status: "delivered" });
  const arrived = () => mails.filter((m) => m.subject.includes("KID_delivered_mail") && /has arrived/.test(m.subject)).length;
  await until(async () => arrived() === 1, "delivered mail");
  await assert.rejects(async () => updateDelivery(await KidsOrder.findById(shippedOrder._id), { status: "delivered" }));
  assert.equal(arrived(), 1);
});

/* ---------------- printable books in the cart ---------------- */

const printableLine = (b) => ({ kind: "printable", slug: b.slug, quantity: 1 });
const keyDownload = (o, fileId) => byKey(o, `files/${fileId}/download`);
const deliver = async (o) => {
  ok(await byKey(o, "address", ADDRESS));
  ok(await admin.call("PATCH", `/admin/orders/${o.orderId}/delivery`, { status: "shipped", courier: "India Post", trackingNumber: "IP123" }));
  ok(await admin.call("PATCH", `/admin/orders/${o.orderId}/delivery`, { status: "delivered" }));
};

await t("printable only cart: no delivery, a download order, files at once, one copy each", async () => {
  await storeRules();
  const a = await makeBook({ price: 20000 });
  const b = await makeBook({ price: 10000 });
  await KidsCoupon.create({ code: "PRINT30", type: "fixed", value: 3000, perBuyerLimit: 0 });
  const quote = await quoteCart([printableLine(a), printableLine(b)], { couponCode: "PRINT30" });
  assert.deepEqual([quote.printableOnly, quote.shippingPaise, quote.totalPaise, quote.freeDelivery.chargePaise], [true, 0, 27000, 0]);
  assert.equal((await quoteCart([{ ...printableLine(a), quantity: 2 }])).lines[0].problem.code, "QUANTITY_LIMIT");

  const o = await payCart([printableLine(a), printableLine(b)], { couponCode: "PRINT30" });
  const order = await view(o);
  assert.equal(order.kind, "digital");
  assert.deepEqual(order.items.map((i) => [i.printable, i.unitPricePaise, i.files.length]), [[true, 18000, 1], [true, 9000, 1]]);
  assert.ok(!JSON.stringify(order).includes("kids/catalog/ebook"), "no storage keys to the buyer");
  // No S3 here: signing needs no network, so a link is still made.
  ok(await keyDownload(o, order.items[0].files[0].id));
});

await t("mixed cart: delivery judged on the parcel only, stock untouched for downloads, files before delivery", async () => {
  await storeRules();
  const game = await makeProduct(); // 1,000: below free delivery on its own
  const pdf = await makeBook({ price: 90000 });
  const quote = await quoteCart([line(game), printableLine(pdf)]);
  assert.deepEqual([quote.printableOnly, quote.subtotalPaise, quote.shippingPaise, quote.freeDelivery.shortPaise], [false, 190000, 4900, 50000]);

  const o = await payCart([line(game), printableLine(pdf)]);
  let order = await view(o);
  assert.equal(order.kind, "physical");
  assert.equal(order.delivery.status, "awaiting_address");
  assert.equal(order.items[1].files.length, 1);
  assert.equal(order.items[1].canCancel, false);
  assert.equal(await productStock(game), 9);
  fails(await byKey(o, "cancel-quote", { lines: [{ lineId: "L2", quantity: 1 }] }), 409, "NOT_CANCELLABLE");

  // The buyer cancels "everything": only the parcel goes, delivery comes back, the download stays.
  const done = await cartCancel(o);
  assert.deepEqual([done.quote.feePaise, done.quote.refundPaise], [2000, 100000 + 4900 - 2000]);
  order = done.order;
  assert.equal(order.delivery.status, "cancelled");
  assert.equal(order.cancellation, null);
  assert.equal(order.items[1].files.length, 1);
  assert.equal(await productStock(game), 10);
  await balanced(o);
  ok(await keyDownload(o, order.items[1].files[0].id));
});

await t("the store cancelling a whole mixed order takes the download back too", async () => {
  await storeRules();
  const game = await makeProduct();
  const pdf = await makeBook({ price: 30000 });
  const o = await payCart([line(game), printableLine(pdf)]);
  const fileId = (await view(o)).items[1].files[0].id;
  ok(await admin.call("PATCH", `/admin/orders/${o.orderId}/delivery`, { status: "cancelled", note: "Can't send it" }));
  const order = await view(o);
  assert.equal(order.items[1].files.length, 0);
  fails(await keyDownload(o, fileId), 403, "ACCESS_REMOVED");
  await balanced(o);
});

await t("printable books are final: no cancel, no return, no refund, even where an older setting offered one", async () => {
  await storeRules();
  // A book still carrying the old per-book refund setting, and a store with returns on and fault reports on.
  await storeRules({ returns: { enabled: true, faultReportDays: 30 } });
  const old = await makeBook({ price: 20000, returnDays: 7, returnFeeType: "percent", returnFeeValue: 10 });
  const game = await makeProduct();
  const shown = ok(await request("GET", `/store/books/${old.slug}`)).book.digital;
  assert.equal(shown.returnPolicy.returnDays, 0);
  assert.equal(ok(await request("POST", "/checkout/quote", { body: { type: "book", slug: old.slug } })).returnPolicy.returnDays, 0);
  assert.equal((await quoteCart([printableLine(old)])).lines[0].returnPolicy.returnDays, 0);

  const refused = async (o, lineId) => {
    for (const [type, reason] of [["refund", "not_needed"], ["refund", "damaged"], ["replacement", "defective"]]) {
      fails(await byKey(o, "returns/quote", { type, reason, lines: [{ lineId, quantity: 1 }] }), 409, "NOT_RETURNABLE");
      fails(await byKey(o, "returns", { type, reason, lines: [{ lineId, quantity: 1 }] }), 409, "NOT_RETURNABLE");
    }
  };
  for (const items of [[printableLine(old)], [printableLine(old), line(game)]]) {
    const o = await payCart(items);
    const checkLine = async (label) => {
      const item = (await view(o)).items.find((i) => i.printable);
      assert.deepEqual([item.canCancel, item.cancellableQuantity, item.returnOptions, item.returnPolicy], [false, 0, null, null], label);
      assert.equal(item.files.length, 1, `${label}: still theirs`);
    };
    await checkLine("new order");
    // As an order sold earlier with a refund window recorded it.
    await KidsOrder.updateOne({ orderId: o.orderId }, { $set: { "items.0.returnPolicy": { returnDays: 30, returnFeeType: "none" } } });
    await checkLine("older order");
    await refused(o, "L1");
    // Even when it was paid twice, the buyer has no button: staff handle that.
    await KidsOrder.updateOne({ orderId: o.orderId }, { duplicateOf: "KID_other" });
    assert.equal((await view(o)).items[0].canCancel, false);
    const quote = await byKey(o, "cancel-quote", { lines: [{ lineId: "L1", quantity: 1 }] });
    assert.ok([409, 400].includes(quote.status), JSON.stringify(quote.body));
  }
  // A single printable book bought directly.
  const buyer = await person();
  const started = await paidOrder(buyer, old);
  fails(await buyer.call("POST", `/orders/${started.orderId}/cancel-quote`), 409, "NOT_CANCELLABLE");
  fails(await buyer.call("POST", `/orders/${started.orderId}/returns`, { type: "refund", reason: "not_needed", lines: [{ lineId: "L1", quantity: 1 }] }), 409, "NOT_RETURNABLE");
});

await t("a printable refund request made before this rule can still be settled by staff", async () => {
  await storeRules();
  const o = await payCart([printableLine(await makeBook({ price: 15000 }))]);
  await KidsOrder.updateOne({ orderId: o.orderId }, { $set: { returns: [{ id: "R1", type: "refund", status: "requested", lines: [{ lineId: "L1", title: "Book", quantity: 1 }], reason: "not_needed", at: new Date() }], returnVersion: 1 } });
  ok(await admin.call("POST", `/admin/orders/${o.orderId}/returns/R1/approve`, {}));
  ok(await admin.call("POST", `/admin/orders/${o.orderId}/returns/R1/complete-refund`, {}));
  assert.equal((await dbOrder(o.orderId)).refund.amountPaise, 15000);
  assert.equal((await view(o)).items[0].files.length, 0);
});

await t("an order placed while cancelling was off never gets it, though the switch is turned on later", async () => {
  await storeRules({ cancellation: { buyerCanCancel: false } });
  const item = await makeProduct();
  const book = await printedBook({ stock: 20 });
  const made = {};
  made["one printed book, paid"] = await printedStart(book);
  await payFor(made["one printed book, paid"]);
  made["one printed book, unpaid"] = await printedStart(book);
  made["cart, paid"] = await payCart([line(item)]);
  made["cart, unpaid"] = await startCart([line(item)]);

  await storeRules(); // on again
  for (const [name, o] of Object.entries(made)) {
    const shown = ok(await byKey(o, "verify")).order;
    assert.equal(shown.canCancel, false, name);
    assert.ok(shown.items.every((i) => !i.canCancel), `${name}: no item button`);
    fails(await byKey(o, "cancel-quote"), 409, "NOT_CANCELLABLE");
  }
  ok(await byKey(made["cart, paid"], "address", ADDRESS));
  assert.equal(ok(await byKey(made["cart, paid"], "verify")).order.canCancel, false, "still not, after it moves on");
  ok(await admin.call("PATCH", `/admin/orders/${made["cart, paid"].orderId}/delivery`, { status: "cancelled", note: "Asked by phone" }));

  // Orders placed with it on behave as before: off hides it, on brings it back.
  const later = await printedStart(book);
  await payFor(later);
  const cartLater = await payCart([line(item)]);
  for (const o of [later, cartLater]) assert.equal(ok(await byKey(o, "verify")).order.canCancel, true);
  await storeRules({ cancellation: { buyerCanCancel: false } });
  for (const o of [later, cartLater]) assert.equal(ok(await byKey(o, "verify")).order.canCancel, false);
  await storeRules();
  for (const o of [later, cartLater]) assert.equal(ok(await byKey(o, "verify")).order.canCancel, true);
});

await t("admin: an old printable refund setting no longer blocks saving or publishing a book", async () => {
  const book = await makeBook({ price: 10000, returnDays: 5, returnFeeType: "flat", returnFeeValue: 20000 });
  await KidsBook.updateOne({ _id: book._id }, { $set: { status: "draft" } });
  ok(await admin.call("PATCH", `/admin/books/${book._id}`, { version: (await KidsBook.findById(book._id)).__v, formats: { digital: { pricePaise: 12000 } } }));
});

await t("my orders list: one short line each with its stage; a private order page; never waits for the gateway", async () => {
  await storeRules();
  redisServer.flush();
  const buyer = await person({ emailVerifiedAt: new Date() });
  const list = async () => ok(await buyer.call("GET", "/library/orders"));
  assert.deepEqual((await list()).orders, []);
  const item = await makeProduct();
  const pdf = await makeBook({ price: 20000 });
  const mine = { email: buyer.email };
  const waiting = await payCart([line(item), printableLine(pdf)], mine);
  const shipped = await payCart([line(item)], mine);
  ok(await byKey(shipped, "address", ADDRESS));
  ok(await admin.call("PATCH", `/admin/orders/${shipped.orderId}/delivery`, { status: "shipped", courier: "Delhivery", trackingNumber: "TRK300400" }));
  const gone = await payCart([line(item)], mine);
  const quote = ok(await byKey(gone, "cancel-quote"));
  ok(await byKey(gone, "cancel", { expectedRefundPaise: quote.refundPaise }));
  const download = await payCart([printableLine(await makeBook({ price: 30000, sizes: [10, 20] }))], mine);
  const unpaid = await startCart([line(item)], mine);

  const first = await list(); // joins the orders made without signing in
  const byId = Object.fromEntries(first.orders.map((o) => [o.orderId, o]));
  assert.deepEqual([waiting, shipped, gone, download, unpaid].map((o) => byId[o.orderId]?.stage), ["awaiting_address", "shipped", "cancelled", "ready", "unpaid"]);
  assert.deepEqual([byId[waiting.orderId].printed, byId[waiting.orderId].printable, byId[waiting.orderId].files, byId[waiting.orderId].lines], [true, true, 1, 2]);
  assert.deepEqual([byId[download.orderId].printed, byId[download.orderId].files, byId[download.orderId].paid], [false, 2, true]);
  assert.equal(byId[unpaid.orderId].paid, false);
  const text = JSON.stringify(first);
  for (const secret of ["kids/catalog/ebook", "downloadCounts", "gatewayOrderId", "9876543210", "Rose Towers"]) assert.ok(!text.includes(secret), secret);
  assert.ok(text.length / first.orders.length < 700, "short lines");

  // A parcel cancelled out of a mixed cart leaves a download.
  await cartCancel(waiting);
  assert.equal((await list()).orders.find((o) => o.orderId === waiting.orderId).stage, "ready");

  gateway.slowMs = 3000;
  await KidsOrder.updateMany({ "customer.email": buyer.email }, { $unset: { "payment.lastCheckedAt": 1 } });
  const from = Date.now();
  await list();
  assert.ok(Date.now() - from < 1000, `the list took ${Date.now() - from} ms with a 3 s gateway`);
  const opened = Date.now();
  const one = ok(await buyer.call("GET", `/library/orders/${unpaid.orderId}`)).order;
  assert.ok(Date.now() - opened < 1500, "opening an order doesn't wait either");
  assert.equal(one.orderId, unpaid.orderId);
  gateway.slowMs = 0;

  const other = await person();
  assert.deepEqual(ok(await other.call("GET", "/library/orders")).orders, []);
  fails(await other.call("GET", `/library/orders/${download.orderId}`), 404, "NOT_FOUND");
  assert.equal((await request("GET", "/library/orders")).status, 401);
  assert.equal((await request("GET", `/library/orders/${download.orderId}`)).status, 401);
});

/* ================================================================ parcels ================================================================ */

Object.assign(process.env, { SHIPROCKET_EMAIL: "api@example.test", SHIPROCKET_PASSWORD: "pw", SHIPROCKET_WEBHOOK_TOKEN: "hook-token-0123456789", SHIPROCKET_PICKUP_LOCATION: "Home" });
const ship = { calls: [], next: 100, fail: {}, track: null };
const fetchBeforeShiprocket = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const target = new URL(String(url));
  if (target.host !== "apiv2.shiprocket.in") return fetchBeforeShiprocket(url, init);
  const path = target.pathname.replace("/v1/external", "");
  const body = init.body ? JSON.parse(init.body) : null;
  ship.calls.push({ path, body });
  const json = (o, status = 200) => new Response(JSON.stringify(o), { status });
  if (ship.fail[path]) return json({ message: "Their error" }, ship.fail[path]);
  if (path === "/auth/login") return json({ token: "t1" });
  if (path === "/orders/create/adhoc") { ship.next += 1; return json({ order_id: ship.next, shipment_id: ship.next + 5000 }); }
  if (path.startsWith("/courier/serviceability")) return json({ data: { available_courier_companies: [{ courier_company_id: 2, courier_name: "Xpressbees", rate: 80, etd: "Dec 05" }, { courier_company_id: 1, courier_name: "Delhivery", rate: 62.5 }] } });
  if (path === "/courier/assign/awb") return json({ awb_assign_status: 1, response: { data: { awb_code: `AWB${body.shipment_id}`, courier_name: "Delhivery", courier_company_id: 1 } } });
  if (path === "/courier/generate/pickup") return json({ pickup_status: 1, response: { pickup_scheduled_date: "2026-12-01 10:00:00" } });
  if (path === "/courier/generate/label") return json({ label_url: "https://files.example.test/label.pdf" });
  if (path.startsWith("/orders/cancel")) return json({ message: "ok" });
  if (path.startsWith("/courier/track/awb/")) return json({ tracking_data: ship.track });
  return json({ message: `unexpected ${path}` }, 404);
};
const { courierWebhook } = await import("../../controllers/kids/orders/courierWebhook.js");
app.post("/api/kids/delivery/updates", express.json(), courierWebhook);
const hook = async (body, token = "hook-token-0123456789") =>
  (await realFetch(`${BASE}/delivery/updates`, { method: "POST", headers: { "content-type": "application/json", "x-api-key": token }, body: JSON.stringify(body) })).status;

const two = async () => {
  await storeRules();
  redisServer.flush();
  const a = await makeProduct();
  const b = await makeProduct();
  const o = await payCart([line(a, 2), line(b)]);
  ok(await byKey(o, "address", ADDRESS));
  return { o, a, b };
};
const parcels = (o, path = "", body, method = "POST") => admin.call(method, `/admin/orders/${o.orderId}/parcels${path}`, body);
const add = async (o, body) => ok(await parcels(o, "", body));
const stage = async (o) => (await dbOrder(o.orderId)).delivery.status;
const parcelOf = async (o, id) => (await dbOrder(o.orderId)).shipments.find((p) => p.id === id);
const MEESHO = { source: "supplier", supplier: { platform: "meesho", orderRef: "MSH-9001", account: "98xxxx", costPaise: 12000, productUrl: "https://www.meesho.com/p/1" }, trackingNumber: "VL123456", trackingUrl: "https://www.meesho.com/track/1" };

await t("parcels: one order split between a supplier and Shiprocket; the order step follows them", async () => {
  const { o } = await two();
  const first = await add(o, { ...MEESHO, partner: "Delhivery", lines: one("L1", 2), status: "ordered" });
  assert.equal(await stage(o), "placed");
  fails(await parcels(o, "", { source: "own", lines: one("L1") }), 400, "VALIDATION_ERROR"); // already in a parcel
  const second = await add(o, { source: "shiprocket", lines: one("L2") });
  assert.deepEqual([first.parcelId, second.parcelId], ["S1", "S2"]);
  assert.equal((await dbOrder(o.orderId)).delivery.unassigned, 0);
  fails(await admin.call("PATCH", `/admin/orders/${o.orderId}/delivery`, { status: "packed" }), 409, "MANAGED_BY_PARCELS");
  fails(await admin.call("PATCH", `/admin/orders/${o.orderId}`, { stage: "delivered" }), 409, "MANAGED_BY_PARCELS");
  fails(await byKey(o, "address", { ...ADDRESS, line1: "Somewhere else" }), 409, "ADDRESS_LOCKED");

  // Shiprocket, step by step.
  fails(await parcels(o, "/S2/courier/assign", { courierId: "1" }), 409, "INVALID_STATE");
  ok(await parcels(o, "/S2/courier/book"));
  const sent = ship.calls.find((c) => c.path === "/orders/create/adhoc").body;
  assert.equal(sent.order_id, `${o.orderId}-S2`);
  assert.equal(sent.payment_method, "Prepaid");
  assert.equal(sent.billing_pincode, "560038");
  assert.equal(sent.order_items.length, 1);
  fails(await parcels(o, "/S2/courier/book"), 409, "INVALID_STATE");
  const rates = ok(await parcels(o, "/S2/courier/rates", undefined, "GET")).couriers;
  assert.deepEqual(rates.map((c) => c.name), ["Delhivery", "Xpressbees"]);
  ok(await parcels(o, "/S2/courier/assign", { courierId: "1" }));
  ok(await parcels(o, "/S2/courier/pickup"));
  assert.equal(ok(await parcels(o, "/S2/courier/document", { type: "label" })).url, "https://files.example.test/label.pdf");
  assert.equal((await parcelOf(o, "S2")).status, "packed");
  assert.equal(await stage(o), "placed"); // the supplier parcel is only ordered

  ok(await parcels(o, "/S1/status", { status: "shipped", notifyBuyer: true }));
  assert.equal(await stage(o), "shipped");
  ok(await parcels(o, "/S1/status", { status: "delivered" }));
  assert.equal(await stage(o), "shipped"); // one parcel still to arrive

  const awb = (await parcelOf(o, "S2")).sr.awb;
  const update = (current_status, current_timestamp, extra = {}) => ({ awb, courier_name: "Delhivery", current_status, current_timestamp, scans: [], ...extra });
  assert.equal(await hook(update("IN TRANSIT", "2026-12-01 10:00:00"), "wrong"), 401);
  assert.equal((await parcelOf(o, "S2")).status, "packed");
  const scans = [{ date: "2026-12-01 10:00:00", status: "18", "sr-status-label": "IN TRANSIT", activity: "Reached hub", location: "Pune" }, { date: "2026-12-01 09:00:00", "sr-status-label": "PICKED UP", activity: "Picked up by Shiprocket partner", location: "Pune" }];
  assert.equal(await hook(update("IN TRANSIT", "01 12 2026 10:00:00", { scans })), 200);
  assert.equal(await hook(update("IN TRANSIT", "01 12 2026 10:00:00", { scans })), 200); // the same message twice
  let parcel = await parcelOf(o, "S2");
  assert.equal(parcel.status, "in_transit");
  assert.equal(parcel.events.filter((e) => e.text === "Reached hub").length, 1);
  assert.equal(await hook(update("PICKUP SCHEDULED", "2026-11-30 08:00:00")), 200); // late and old
  assert.equal((await parcelOf(o, "S2")).status, "in_transit");
  assert.equal(await hook(update("UNDELIVERED", "2026-12-02 10:00:00")), 200);
  parcel = await parcelOf(o, "S2");
  assert.deepEqual([parcel.status, parcel.todo.type], ["delivery_failed", "delivery_failed"]);
  assert.ok(ok(await admin.call("GET", "/admin/fulfilment?view=attention")).rows.some((r) => r.orderId === o.orderId));
  assert.equal(await hook(update("DELIVERED", "2026-12-03 10:00:00")), 200);
  parcel = await parcelOf(o, "S2");
  assert.equal(parcel.status, "delivered");
  assert.equal(parcel.todo?.type, undefined);
  assert.equal(await stage(o), "delivered");
  assert.ok((await dbOrder(o.orderId)).delivery.deliveredAt);
  assert.equal(await hook(update("IN TRANSIT", "2026-12-04 10:00:00")), 200); // delivered stays delivered
  assert.equal((await parcelOf(o, "S2")).status, "delivered");
  assert.equal(await hook({ awb: "NOBODY", current_status: "DELIVERED" }), 200);
});

await t("parcels: nothing a buyer gets names the supplier or the booking service", async () => {
  const { o } = await two();
  fails(await parcels(o, "", { source: "supplier", lines: one("L1", 2), partner: "Mee-sho Express" }), 400, "VALIDATION_ERROR");
  await add(o, { ...MEESHO, supplier: { ...MEESHO.supplier, name: "Rainbow Traders" }, partner: "Xpressbees", adminNote: "paid by UPI", lines: one("L1", 2), status: "ordered" });
  fails(await parcels(o, "/S1", { buyerNote: "Coming from rainbow traders" }, "PATCH"), 400, "VALIDATION_ERROR");
  fails(await parcels(o, "/S1/status", { status: "shipped", text: "Shipped by MEESHO" }), 400, "VALIDATION_ERROR");
  await add(o, { source: "shiprocket", lines: one("L2") });
  ok(await parcels(o, "/S2/courier/book"));
  ok(await parcels(o, "/S2/courier/assign", { courierId: "1" }));
  mails.length = 0;
  ok(await parcels(o, "/S1/status", { status: "shipped", notifyBuyer: true }));
  const awb = (await parcelOf(o, "S2")).sr.awb;
  assert.equal(await hook({ awb, current_status: "SHIPPED", current_timestamp: "2026-12-01 10:00:00", scans: [{ date: "2026-12-01 10:00:00", "sr-status-label": "SHIPPED", activity: "Handed over via ShipRocket", location: "Delhi" }] }), 200);

  const buyer = await view(o);
  assert.equal(buyer.delivery.parcels.length, 2);
  assert.deepEqual([buyer.delivery.parcels[0].partner, buyer.delivery.parcels[0].trackingNumber, buyer.delivery.parcels[0].trackingUrl], ["Xpressbees", null, null]);
  assert.equal(buyer.delivery.parcels[1].trackingNumber, awb);
  assert.equal(buyer.delivery.courier, null);
  await until(() => mails.length >= 1, "parcel email");
  const seen = JSON.stringify(buyer) + JSON.stringify(mails);
  for (const secret of [/mee.?sho/i, /shiprocket/i, /rainbow/i, /MSH-9001/, /paid by UPI/, /12000/, /VL123456/]) assert.doesNotMatch(seen, secret);

  // Staff can choose to show the supplier parcel's number, but a link that names the supplier stays hidden.
  ok(await parcels(o, "/S1", { showTracking: true }, "PATCH"));
  const shown = (await view(o)).delivery.parcels[0];
  assert.deepEqual([shown.trackingNumber, shown.trackingUrl], ["VL123456", null]);
  assert.deepEqual(ok(await parcels(o, "/preview", undefined, "GET")).parcels.map((p) => p.partner), ["Xpressbees", "Delhivery"]);
});

await t("parcels: the delivery code is shown only when staff say so, never kept in history, gone after delivery", async () => {
  const { o } = await two();
  await add(o, { ...MEESHO, lines: [{ lineId: "L1", quantity: 2 }, { lineId: "L2", quantity: 1 }], status: "ordered" });
  fails(await parcels(o, "/S1/code", { code: "12" }, "PUT"), 400, "VALIDATION_ERROR");
  ok(await parcels(o, "/S1/code", { code: "482913", visible: false }, "PUT"));
  assert.equal((await view(o)).delivery.parcels[0].deliveryCode, null);
  const saved = ok(await parcels(o, "/S1/code", { code: "482913", visible: true }, "PUT"));
  assert.equal(saved.order.fulfilment.parcels[0].otp.code, "482913");
  assert.equal((await view(o)).delivery.parcels[0].deliveryCode, "482913");
  assert.doesNotMatch(JSON.stringify((await dbOrder(o.orderId)).history), /482913/);
  ok(await parcels(o, "/S1/updates", { text: "Left the warehouse", location: "Surat", visible: true }));
  const added = (await parcelOf(o, "S1")).events.find((e) => e.text === "Left the warehouse");
  assert.ok((await view(o)).delivery.parcels[0].updates.some((u) => u.text === "Left the warehouse"));
  ok(await parcels(o, `/S1/updates/${added.id}`, { visible: false }, "PATCH"));
  assert.ok(!(await view(o)).delivery.parcels[0].updates.some((u) => u.text === "Left the warehouse"));
  ok(await parcels(o, "/S1/status", { status: "delivered" }));
  assert.equal((await view(o)).delivery.parcels[0].deliveryCode, null);
  assert.equal((await parcelOf(o, "S1")).otp?.code, undefined);
  assert.equal(await stage(o), "delivered");
  // Staff can correct a mistake.
  ok(await parcels(o, "/S1/status", { status: "in_transit" }));
  assert.equal(await stage(o), "shipped");
});

await t("parcels: cancelling the order stops every parcel (courier automatically, supplier by hand)", async () => {
  const { o } = await two();
  await add(o, { ...MEESHO, lines: one("L1", 2), status: "ordered" });
  await add(o, { source: "shiprocket", lines: one("L2") });
  ok(await parcels(o, "/S2/courier/book"));
  ok(await parcels(o, "/S2/courier/assign", { courierId: "1" }));
  ship.calls.length = 0;
  ok(await admin.call("PATCH", `/admin/orders/${o.orderId}/delivery`, { status: "cancelled", note: "Buyer called" }));
  assert.deepEqual(ship.calls.filter((c) => c.path.startsWith("/orders/cancel")).map((c) => c.path), ["/orders/cancel/shipment/awbs", "/orders/cancel"]);
  const [meesho, courier] = (await dbOrder(o.orderId)).shipments;
  assert.deepEqual([courier.status, courier.void], ["cancelled", true]);
  assert.deepEqual([meesho.status, meesho.void, meesho.todo.type], ["ordered", true, "cancel_supplier"]);
  assert.equal((await view(o)).delivery.parcels.length, 0);
  fails(await admin.call("DELETE", `/admin/orders/${o.orderId}`, { confirm: o.orderId, acknowledgeRefundOwed: true }), 409, "PARCEL_OPEN");
  ok(await parcels(o, "/S1/resolve", { note: "Cancelled on the app" }));
  assert.equal((await parcelOf(o, "S1")).status, "cancelled");
  ok(await admin.call("DELETE", `/admin/orders/${o.orderId}`, { confirm: o.orderId, acknowledgeRefundOwed: true }));
});

await t("parcels: a failed courier cancellation stays visible, is retried, and a buyer's part cancel shrinks parcels", async () => {
  const { o } = await two();
  await add(o, { source: "own", lines: one("L1", 2) });
  await add(o, { source: "shiprocket", lines: one("L2") });
  ok(await parcels(o, "/S2/courier/book"));
  ship.fail["/orders/cancel"] = 500;
  await cartCancel(o, one("L2"));
  let p = await parcelOf(o, "S2");
  assert.deepEqual([p.void, p.todo.type], [true, "cancel_courier"]);
  delete ship.fail["/orders/cancel"];
  const { checkOpenParcels } = await import("../../services/kids/fulfilment/booking.js");
  await checkOpenParcels();
  p = await parcelOf(o, "S2");
  assert.equal(p.status, "cancelled");
  assert.equal(p.todo?.type, undefined);
  await cartCancel(o, one("L1"));
  const own = await parcelOf(o, "S1"); // nothing ordered yet: the unit is simply taken out
  assert.deepEqual([own.lines[0].quantity, own.todo?.type], [1, undefined]);
});

await t("parcels: a buyer can't cancel what has already arrived", async () => {
  const { o } = await two();
  await add(o, { source: "own", lines: one("L1", 2), partner: "India Post" });
  await add(o, { source: "own", lines: one("L2"), partner: "India Post" });
  ok(await parcels(o, "/S1/status", { status: "delivered" }));
  const seen = await view(o);
  assert.deepEqual(seen.items.map((i) => i.cancellableQuantity), [0, 1]);
  fails(await byKey(o, "cancel-quote", { lines: one("L1") }), 409, "NOT_CANCELLABLE");
  const quote = ok(await byKey(o, "cancel-quote", {}));
  assert.deepEqual(quote.lines.map((l) => l.lineId), ["L2"]);
});

await t("parcels: unclear booking answers, linking, sync, cancelling one parcel and rebooking", async () => {
  const { o } = await two();
  await add(o, { source: "shiprocket", lines: [{ lineId: "L1", quantity: 2 }, { lineId: "L2", quantity: 1 }] });
  ship.fail["/orders/create/adhoc"] = 504;
  fails(await parcels(o, "/S1/courier/book"), 502, "COURIER_ERROR");
  assert.equal((await parcelOf(o, "S1")).todo.type, "check_booking");
  ship.fail["/orders/create/adhoc"] = 422;
  fails(await parcels(o, "/S1/courier/book"), 502, "COURIER_ERROR");
  delete ship.fail["/orders/create/adhoc"];
  ok(await parcels(o, "/S1/courier/link", { shiprocketOrderId: "777001", shipmentId: "888001", awb: "LINKAWB1" }));
  ship.track = { shipment_track: [{ current_status: "Out For Delivery", courier_name: "Delhivery" }], shipment_track_activities: [{ date: "2026-12-02 09:00:00", activity: "Out for delivery", location: "Bengaluru", "sr-status-label": "OUT FOR DELIVERY" }] };
  ok(await parcels(o, "/S1/courier/sync"));
  assert.equal((await parcelOf(o, "S1")).status, "out_for_delivery");
  // Paused: scans are recorded but hidden, and the step stays put.
  ok(await parcels(o, "/S1", { autoUpdate: false }, "PATCH"));
  await hook({ awb: "LINKAWB1", current_status: "DELIVERED", current_timestamp: "2026-12-09 10:00:00" });
  assert.equal((await parcelOf(o, "S1")).status, "out_for_delivery");
  ship.fail["/orders/cancel/shipment/awbs"] = 400;
  fails(await parcels(o, "/S1/cancel", { reason: "Wrong box" }), 502, "COURIER_ERROR");
  assert.equal((await parcelOf(o, "S1")).status, "out_for_delivery");
  ok(await parcels(o, "/S1/cancel", { reason: "Cancelled in their dashboard", localOnly: true }));
  delete ship.fail["/orders/cancel/shipment/awbs"];
  assert.equal(await stage(o), "placed");
  assert.ok(ok(await admin.call("GET", "/admin/fulfilment?view=to_order")).rows.some((r) => r.orderId === o.orderId));
  assert.equal((await add(o, { source: "shiprocket", lines: one("L2") })).parcelId, "S2");
  ok(await parcels(o, "/S2", undefined, "DELETE"));
});

await t("parcels: two clicks at once can't put the same unit in two parcels", async () => {
  const { o } = await two();
  const results = await Promise.all([1, 2, 3].map(() => parcels(o, "", { source: "own", lines: one("L2") })));
  assert.equal(results.filter((r) => r.status === 200).length, 1);
  assert.equal((await dbOrder(o.orderId)).shipments.length, 1);
  fails(await admin.call("PATCH", `/admin/orders/${o.orderId}/parcels/S9`, {}), 404, "NOT_FOUND");
});

await t("parcels: an address change by staff is flagged on open parcels, and only admins can touch parcels", async () => {
  const { o } = await two();
  await add(o, { ...MEESHO, lines: one("L2"), status: "ordered" });
  ok(await admin.call("PATCH", `/admin/orders/${o.orderId}`, { address: { ...ADDRESS, line1: "Flat 99, New Towers" } }));
  assert.equal((await parcelOf(o, "S1")).todo.type, "address_changed");
  const parent = await person();
  assert.equal((await parent.call("GET", "/admin/fulfilment")).status, 403);
  assert.equal((await parent.call("POST", `/admin/orders/${o.orderId}/parcels`, { source: "own", lines: one("L1") })).status, 403);
  const board = ok(await admin.call("GET", "/admin/fulfilment?view=all&search=MSH-9001"));
  assert.ok(board.rows.length >= 1);
  const settings = ok(await admin.call("PATCH", "/admin/settings", { fulfilment: { hiddenWords: ["wholesale"] } })).settings;
  assert.deepEqual(settings.fulfilment.hiddenWords, ["wholesale"]);
  fails(await parcels(o, "/S1", { buyerNote: "From the wholesale market" }, "PATCH"), 400, "VALIDATION_ERROR");
});

await t("parcels: cancelling what was never put in a parcel brings the order step up to date", async () => {
  const { o } = await two();
  await add(o, { source: "own", lines: one("L1", 2) });
  ok(await parcels(o, "/S1/status", { status: "delivered" }));
  assert.equal(await stage(o), "shipped"); // L2 is not sent yet
  await cartCancel(o, one("L2"));
  assert.equal(await stage(o), "delivered");
  assert.equal((await dbOrder(o.orderId)).delivery.unassigned, 0);
});

await t("parcels: saving without changes adds nothing, and refresh uses the newest scan in any order", async () => {
  const { o } = await two();
  await add(o, { source: "shiprocket", lines: one("L2") });
  const before = (await dbOrder(o.orderId)).history.length;
  const p = await parcelOf(o, "S1");
  ok(await parcels(o, "/S1", { package: { weightKg: p.sr.package.weightKg, lengthCm: p.sr.package.lengthCm, breadthCm: p.sr.package.breadthCm, heightCm: p.sr.package.heightCm }, pickupLocation: "Home" }, "PATCH"));
  assert.equal((await dbOrder(o.orderId)).history.length, before);
  ok(await parcels(o, "/S1/courier/book"));
  ok(await parcels(o, "/S1/courier/assign", { courierId: "1" }));
  const awb = (await parcelOf(o, "S1")).sr.awb;
  await hook({ awb, current_status: "PICKED UP", current_timestamp: "2026-12-01 12:00:00" });
  ship.track = { shipment_track: [{ current_status: "Delivered" }], shipment_track_activities: [{ date: "2026-12-01 08:00:00", activity: "Manifested" }, { date: "2026-12-03 15:00:00", activity: "Delivered to customer" }] };
  ok(await parcels(o, "/S1/courier/sync"));
  assert.equal((await parcelOf(o, "S1")).status, "delivered");
});

globalThis.fetch = fetchBeforeShiprocket;

/* ---------- the books: costs, other income, order spend, profit and the balance sheet ---------- */
const books$ = (query = "") => admin.call("GET", `/admin/finance/report${query}`).then(ok);
const entryBody = (extra = {}) => ({ type: "expense", category: "printing", title: "Print run", amountPaise: 50000, day: "2026-01-15", ...extra });
const addEntry = (extra) => admin.call("POST", "/admin/finance/entries", entryBody(extra)).then((r) => ok(r, 201).entry);

await t("finance: only admins reach the books", async () => {
  const buyer = await person();
  for (const [m, p] of [["GET", "/admin/finance/report"], ["GET", "/admin/finance/entries"], ["POST", "/admin/finance/entries"], ["PUT", "/admin/orders/x/spend"]]) {
    assert.equal((await buyer.call(m, p, m === "GET" ? undefined : {})).status, 403, p);
    assert.equal((await request(m, p)).status, 401, p);
  }
});

await t("finance: entries are checked, edited, trashed, restored and deleted", async () => {
  for (const bad of [{ category: "offline_sales" }, { category: "toString" }, { amountPaise: 0 }, { amountPaise: 10.5 }, { day: "2026-02-31" }, { day: "2999-01-01" }, { paidOn: "2999-01-01" }, { title: " " }, { extra: 1 }]) {
    fails(await admin.call("POST", "/admin/finance/entries", entryBody(bad)), 400, "VALIDATION_ERROR");
  }
  const made = await addEntry();
  assert.equal(made.paidOn, "2026-01-15", "left out = paid that day");
  const path = `/admin/finance/entries/${made.id}`;
  const edited = ok(await admin.call("PATCH", path, { amountPaise: 60000, paidOn: null })).entry;
  assert.deepEqual([edited.amountPaise, edited.paidOn, edited.title], [60000, null, "Print run"]);
  fails(await admin.call("PATCH", path, { type: "income" }), 400, "VALIDATION_ERROR"); // its category no longer fits
  const owner = ok(await admin.call("PATCH", path, { type: "owner_in", category: "investment" })).entry;
  assert.equal(owner.paidOn, "2026-01-15", "owner money has always moved");

  fails(await admin.call("DELETE", `${path}/permanent`), 404, "NOT_FOUND"); // not in the trash yet
  ok(await admin.call("DELETE", path));
  fails(await admin.call("PATCH", path, { amountPaise: 1 }), 404, "NOT_FOUND");
  const list = (q) => admin.call("GET", `/admin/finance/entries${q}`).then(ok);
  assert.equal((await list("")).entries.some((e) => e.id === made.id), false);
  assert.equal((await list("?trash=1")).entries.some((e) => e.id === made.id), true);
  ok(await admin.call("POST", `${path}/restore`));
  assert.equal((await list("?search=print&type=owner_in")).total, 1);
  ok(await admin.call("DELETE", path));
  ok(await admin.call("DELETE", `${path}/permanent`));
  assert.equal((await list("?trash=1")).total, 0);
});

await t("finance: hand-typed entries move profit, cash and the balance sheet, which always balances", async () => {
  const before = await books$();
  assert.equal(before.balanceSheet.differencePaise, 0);
  const made = [
    await addEntry({ type: "owner_in", category: "opening_balance", amountPaise: 1000000 }),
    await addEntry({ amountPaise: 30000 }),
    await addEntry({ amountPaise: 20000, paidOn: null }),
    await addEntry({ type: "income", category: "offline_sales", amountPaise: 90000 }),
    await addEntry({ type: "income", category: "events", amountPaise: 10000, paidOn: null }),
    await addEntry({ type: "asset", category: "equipment", amountPaise: 40000 }),
    await addEntry({ type: "loan_in", category: "loan", amountPaise: 70000 }),
    await addEntry({ type: "loan_repaid", category: "repayment", amountPaise: 25000 }),
    await addEntry({ type: "owner_out", category: "withdrawal", amountPaise: 5000 }),
  ];
  const after = await books$();
  const diff = (pick) => pick(after) - pick(before);
  assert.equal(diff((r) => r.profitAndLoss.netProfitPaise), 90000 + 10000 - 30000 - 20000);
  assert.equal(diff((r) => r.balanceSheet.assets.cashPaise), 1000000 - 30000 + 90000 - 40000 + 70000 - 25000 - 5000);
  assert.equal(diff((r) => r.balanceSheet.assets.receivablePaise), 10000);
  assert.equal(diff((r) => r.balanceSheet.assets.fixedPaise), 40000);
  assert.equal(diff((r) => r.balanceSheet.liabilities.billsPaise), 20000);
  assert.equal(diff((r) => r.balanceSheet.liabilities.loansPaise), 45000);
  assert.equal(diff((r) => r.balanceSheet.equity.ownerPaise), 995000);
  assert.equal(after.balanceSheet.differencePaise, 0);

  const january = await books$("?from=2026-01-01&to=2026-01-31");
  assert.equal(january.profitAndLoss.netProfitPaise, 50000);
  assert.deepEqual(january.months.map((m) => [m.month, m.profitPaise]), [["2026-01", 50000]]);
  assert.equal(january.balanceSheet.assets.cashPaise, after.balanceSheet.assets.cashPaise, "the balance sheet is not cut to the period");
  assert.equal((await books$("?mode=test")).profitAndLoss.otherIncomePaise, 0, "no hand-typed money in the test view");

  for (const e of made) ok(await admin.call("DELETE", `/admin/finance/entries/${e.id}`));
  assert.equal((await books$()).profitAndLoss.netProfitPaise, before.profitAndLoss.netProfitPaise, "trashed entries don't count");
});

await t("finance: spend on an order gives its profit, refunds lower sales, and buyers never see it", async () => {
  const buyer = await person();
  const started = await paidOrder(buyer, await makeBook({ price: 14900 }));
  const path = `/admin/orders/${started.orderId}/spend`;
  const row = async (view = "all") => ok(await admin.call("GET", `/admin/finance/orders?mode=test&view=${view}&search=${started.orderId}`));
  const before = await books$("?mode=test");

  assert.equal((await row("missing")).total, 1);
  assert.equal((await row()).orders[0].spend, null);
  fails(await admin.call("PUT", path, { goodsPaise: -1 }), 400, "VALIDATION_ERROR");
  fails(await admin.call("PUT", path, { totalPaise: 1 }), 400, "VALIDATION_ERROR");

  const saved = ok(await admin.call("PUT", path, { goodsPaise: 9000, courierPaise: 8000, note: "reprint" })).order;
  assert.equal(saved.spend.totalPaise, 17000);
  assert.match(saved.history[0].changes[0], /Order spend: \(not set\) → ₹170\.00/);
  assert.deepEqual([(await row("loss")).total, (await row("missing")).total], [1, 0]);
  assert.equal((await row()).orders[0].profitPaise, 14900 - 17000);
  assert.equal(saved.salesPaise, 14900, "the order page and the reports agree");

  const after = await books$("?mode=test");
  assert.equal(after.profitAndLoss.orderSpendPaise - before.profitAndLoss.orderSpendPaise, 17000);
  assert.equal(after.profitAndLoss.netProfitPaise - before.profitAndLoss.netProfitPaise, -17000);
  assert.equal(after.balanceSheet.differencePaise, 0);
  assert.ok(!JSON.stringify(ok(await buyer.call("GET", "/library"))).includes("reprint"), "spend stays with staff");

  // Money owed back is not a sale, even before it is sent.
  await KidsOrder.updateOne({ orderId: started.orderId }, { refund: { status: "requested", amountPaise: 4900 } });
  assert.equal((await row()).orders[0].salesPaise, 10000);
  const owed = await books$("?mode=test");
  assert.equal(owed.balanceSheet.liabilities.refundsOwedPaise - after.balanceSheet.liabilities.refundsOwedPaise, 4900);
  assert.equal(owed.balanceSheet.assets.cashPaise, after.balanceSheet.assets.cashPaise, "no money has left yet");
  assert.equal(owed.balanceSheet.differencePaise, 0);
  await KidsOrder.updateOne({ orderId: started.orderId }, { "refund.status": "refunded" });
  const sent = await books$("?mode=test");
  assert.equal(owed.balanceSheet.assets.cashPaise - sent.balanceSheet.assets.cashPaise, 4900);
  assert.equal(sent.balanceSheet.differencePaise, 0);

  assert.equal(ok(await admin.call("DELETE", path)).order.spend, null);
  assert.equal((await row("recorded")).total, 0);
  const unpaid = await buy(await person(), await makeBook());
  fails(await admin.call("PUT", `/admin/orders/${unpaid.orderId}/spend`, { otherPaise: 1 }), 409, "INVALID_STATE");
});

await t("store switches off: existing orders lose cancel and return at once", async () => {
  await allRules();
  const item = await returnable();
  const open = await payCart([line(item)]);
  ok(await byKey(open, "address", ADDRESS));
  const single = await printedStart(await printedBook());
  await payFor(single);
  const arrived = await delivered([line(item)]);
  assert.equal((await view(open)).canCancel, true);
  assert.equal(Boolean((await view(arrived)).items[0].returnOptions), true);

  await allRules({ more: { buyerCanCancel: false }, returns: { enabled: false } });
  for (const o of [open, single]) {
    const shown = await view(o);
    assert.equal(shown.canCancel, false);
    assert.ok(!shown.cancelPolicy?.blocked);
    assert.ok(shown.items.every((i) => !i.canCancel));
    fails(await byKey(o, "cancel-quote"), 409, "NOT_CANCELLABLE");
  }
  const back = (await view(arrived)).items[0];
  assert.deepEqual([back.returnOptions, back.returnPolicy], [null, null]);
  fails(await ask(arrived), 409, "NOT_RETURNABLE");

  const quoted = ok(await request("POST", "/checkout/cart/quote", { body: { items: [{ kind: "product", slug: item.slug, quantity: 1 }] } }));
  assert.deepEqual([quoted.lines[0].cancellable, quoted.returnsEnabled, quoted.cancellation.buyerCanCancel], [false, false, false]);
  const book = await printedBook();
  assert.equal(ok(await request("GET", `/store/books/${book.slug}`)).book.physical.cancellable, false);
  assert.equal(ok(await request("POST", "/checkout/quote", { body: { type: "book", slug: book.slug, format: "physical", quantity: 1 } })).cancellable, false);
  await allRules();
});

/* ---------------- download all ---------------- */

const { ZIP_LINK_SECONDS: zipLinkSecondsForTests } = await import("../../services/kids/orders/downloads.js");
const fetchZip = async (link, method = "GET") => {
  const res = await realFetch(BASE + link.path, { method });
  return { status: res.status, headers: res.headers, data: Buffer.from(await res.arrayBuffer()) };
};
/* Reads our ZIP the way an unzipper does: from the list at the end. */
const unzip = async (data) => {
  const { inflateRawSync } = await import("node:zlib");
  const end = data.length - 22;
  assert.equal(data.readUInt32LE(end), 0x06054b50, "a complete ZIP");
  let at = data.readUInt32LE(end + 16);
  return Array.from({ length: data.readUInt16LE(end + 10) }, () => {
    const packed = data.readUInt32LE(at + 20);
    const nameLength = data.readUInt16LE(at + 28);
    const name = data.subarray(at + 46, at + 46 + nameLength).toString("utf8");
    const local = data.readUInt32LE(at + 42);
    const start = local + 30 + data.readUInt16LE(local + 26);
    at += 46 + nameLength;
    return { name, bytes: inflateRawSync(data.subarray(start, start + packed)) };
  });
};

await t("a combo of several books arrives as one email with every book's files, each under its own name", async () => {
  unlimited();
  await settings({ sendAfterPurchase: true, attachFiles: true, maxAttachmentMb: 7 });
  process.env.SQS_EMAIL_QUEUE_NAME = "tt-email";
  const list = [await makeBook({ price: 10000, sizes: [1000, 1200] }), await makeBook({ price: 12000 }), await makeBook({ price: 9000 })];
  await KidsBook.updateOne({ _id: list[1]._id }, { title: "Twin: Tales / One" });
  await KidsBook.updateOne({ _id: list[2]._id }, { title: "Twin Tales One" });
  const bundle = await makeBundle(list, 25000);
  const before = mails.length;
  const started = ok(await checkout(buyerForm(bundle, { type: "bundle", email: "combo@example.com" })), 201);
  const done = await pay(started);
  await worker(jobs().find((j) => j.orderId === started.orderId));
  assert.equal(mails.length, before + 1);
  const mail = mails.at(-1);
  const expected = [`${list[0].title} - Part 1.pdf`, `${list[0].title} - Part 2.pdf`, "Twin Tales One.pdf", "Twin Tales One 2.pdf"];
  assert.deepEqual(mail.attachments.map((a) => a.filename), expected);
  assert.deepEqual(done.order.files.map((f) => f.saveName), expected, "the website saves them under the same names");
  assert.match(mail.html, /Download all 4 files/);
  assert.match(mail.html, /#key=/, "no account: the button is the private link");
  process.env.SQS_EMAIL_QUEUE_NAME = "";
});

await t("download all: one ZIP with every file; counted once, however often the link is fetched", async () => {
  unlimited();
  const list = [await makeBook({ price: 10000, sizes: [150000, 1] }), await makeBook({ price: 20000 })];
  await KidsBook.updateOne({ _id: list[1]._id }, { title: "चाँद की कहानी" });
  const bundle = await makeBundle(list, 25000);
  const started = ok(await checkout(buyerForm(bundle, { type: "bundle", email: "zip@example.com" })), 201);
  await pay(started);

  const link = ok(await keyed("POST", `${started.orderId}/download-all`, started.orderKey));
  assert.deepEqual([link.fileCount, link.size, link.skipped, link.expiresIn], [3, 151001, 0, zipLinkSecondsForTests]);
  assert.deepEqual(Object.values(link.left), [2, 2, 2]);
  const first = await fetchZip(link);
  assert.equal(first.status, 200);
  assert.equal(first.headers.get("content-type"), "application/zip");
  assert.match(first.headers.get("content-disposition"), /^attachment; filename="Bundle \d+ - kids\.zip"/);
  assert.equal(Number(first.headers.get("content-length")), first.data.length);
  assert.match(first.headers.get("cache-control"), /private, no-store/);
  const files = await unzip(first.data);
  assert.deepEqual(files.map((f) => [f.name, f.bytes.length]), [[`${list[0].title} - Part 1.pdf`, 150000], [`${list[0].title} - Part 2.pdf`, 1], ["चाँद की कहानी.pdf", 1000]]);
  assert.ok(files[0].bytes.every((b) => b === 65));

  // A phone's download manager may ask again, or only ask for the headers.
  assert.equal((await fetchZip(link, "HEAD")).status, 200);
  assert.equal((await fetchZip(link)).data.length, first.data.length);
  const counts = (await dbOrder(started.orderId)).downloadCounts;
  assert.deepEqual([...counts.values()], [1, 1, 1]);

  const forged = await fetchZip({ path: `${link.path.slice(0, -2)}${link.path.endsWith("A") ? "BB" : "AA"}` });
  assert.equal(forged.status, 410);
  assert.match(forged.headers.get("content-type"), /text\/html/);
  assert.ok(!forged.data.toString().includes("kids/catalog"));
  fails(await keyed("POST", `${started.orderId}/download-all`, "wrong"), 404, "NOT_FOUND");

  // The link stops working the moment access is removed.
  ok(await admin.call("PATCH", `/admin/orders/${started.orderId}/access`, { action: "revoke", reason: "Refunded" }));
  assert.equal((await fetchZip(link)).status, 410);
  fails(await keyed("POST", `${started.orderId}/download-all`, started.orderKey), 403, "ACCESS_REMOVED");
});

await t("download all: limits and expired books are left out; another buyer gets nothing", async () => {
  unlimited();
  const buyer = await person();
  const list = [await makeBook({ price: 10000, maxDownloads: 1 }), await makeBook({ price: 20000 })];
  const bundle = await makeBundle(list, 25000);
  const token = (await request("POST", "/auth/login", { body: { email: buyer.email, password: PASS } })).body.token;
  const started = ok(await checkout(buyerForm(bundle, { type: "bundle" }), token), 201);
  await pay(started);
  const all = () => buyer.call("POST", `/library/${started.orderId}/download-all`);
  fails(await (await person()).call("POST", `/library/${started.orderId}/download-all`), 404, "NOT_FOUND");
  assert.equal((await request("POST", `/library/${started.orderId}/download-all`)).status, 401);

  assert.equal(ok(await all()).fileCount, 2);
  const second = ok(await all());
  assert.deepEqual([second.fileCount, second.skipped], [1, 1]);
  assert.equal((await unzip((await fetchZip(second)).data)).length, 1);

  await KidsOrder.updateOne({ orderId: started.orderId }, { "items.1.expiresAt": new Date(Date.now() - 1000) });
  assert.equal((await fetchZip(second)).status, 410, "its book ran out after the link was made");
  fails(await all(), 403, "DOWNLOAD_LIMIT");
});

await t("download all: many taps at once can't pass a limit; a file missing from storage costs nothing", async () => {
  const buyer = await person();
  const book = await makeBook({ sizes: [10, 20] });
  const { orderId } = await paidOrder(buyer, book);
  const all = () => buyer.call("POST", `/library/${orderId}/download-all`);
  const key = book.formats.digital.files[1].key;
  const saved = bucket.get(key);
  bucket.delete(key);
  fails(await all(), 503, "FILE_UNAVAILABLE");
  assert.equal((await dbOrder(orderId)).downloadCounts.size, 0);
  bucket.set(key, saved);
  const results = await Promise.all(Array.from({ length: 8 }, all));
  assert.ok(results.some((r) => r.status === 200));
  assert.deepEqual([...(await dbOrder(orderId)).downloadCounts.values()], [3, 3]);
  fails(await all(), 403, "DOWNLOAD_LIMIT");
});

await t("a cart with printed and printable: the first email carries the books, later parcel news doesn't", async () => {
  await storeRules();
  await settings({ sendAfterPurchase: true, attachFiles: true });
  const game = await makeProduct();
  const pdf = await makeBook({ price: 30000 });
  process.env.SQS_EMAIL_QUEUE_NAME = "tt-email";
  const o = await payCart([line(game), printableLine(pdf)]);
  // The address is added before the first email has gone: the books must not be lost with the replaced request.
  ok(await byKey(o, "address", ADDRESS));
  const before = mails.length;
  await worker(jobs().findLast((j) => j.orderId === o.orderId));
  assert.equal(mails.length, before + 1);
  assert.deepEqual(mails.at(-1).attachments.map((a) => a.filename), [`${pdf.title}.pdf`]);
  assert.match(mails.at(-1).text, /Download my file: .*\/downloads\?order=/);
  assert.equal(mails.at(-1).from, "kids <purchases@thedoodle.in>");

  ok(await admin.call("PATCH", `/admin/orders/${o.orderId}/delivery`, { status: "shipped", courier: "India Post", trackingNumber: "IP123" }));
  await worker(jobs().findLast((j) => j.orderId === o.orderId));
  assert.ok(!mails.at(-1).attachments);
  assert.match(mails.at(-1).text, /Download my printable books: .*\/downloads/);
  process.env.SQS_EMAIL_QUEUE_NAME = "";
});

/* ---------------- the email centre ---------------- */

const { default: KidsEmailLog } = await import("../../models/kids/KidsEmailLog.js");
const { sendKidsMail, sendWaitingNotices } = await import("../../services/kids/mail.js");
const accountMail = await import("../../services/kids/emails/account.js");
const { explain } = await import("../../services/kids/emails/log.js");

const logsOf = (orderId) => KidsEmailLog.find({ orderId }).sort({ createdAt: 1 });
const emails = async (query = "") => ok(await admin.call("GET", `/admin/emails${query ? `?${query}` : ""}`));
const mailEntry = async (id) => ok(await admin.call("GET", `/admin/emails/${id}`)).email;
const mailAct = (id, what, body = {}) => admin.call("POST", `/admin/emails/${id}/${what}`, body);

/* A paid download order whose email is driven by hand through the queue worker. */
const mailedOrder = async (extra = {}) => {
  redisServer.flush();
  await settings({ sendAfterPurchase: true, attachFiles: true, maxAttachmentMb: 7 });
  process.env.SQS_EMAIL_QUEUE_NAME = "tt-email";
  const o = ok(await checkout(buyerForm(await makeBook(extra), { email: `mail${Math.random().toString(36).slice(2, 8)}@example.com` })), 201);
  await pay(o);
  const job = jobs().findLast((j) => j.orderId === o.orderId);
  return { ...o, job, send: (count = 1) => worker(job, count) };
};

await t("email centre: only admins; an older order without a record is brought in", async () => {
  redisServer.flush();
  assert.equal((await request("GET", "/admin/emails")).status, 401);
  const buyer = await person();
  for (const [m, path] of [["GET", "/admin/emails"], ["GET", `/admin/emails/${"a".repeat(24)}`], ["POST", `/admin/emails/${"a".repeat(24)}/retry`], ["POST", "/admin/emails/bulk"]]) {
    assert.equal((await buyer.call(m, path, m === "GET" ? undefined : {})).status, 403, path);
  }
  const old = await mailedOrder();
  await old.send();
  await KidsEmailLog.deleteMany({ orderId: old.orderId });
  await KidsOrder.updateOne({ orderId: old.orderId }, { "email.status": "failed", "email.attempts": 6, "email.error": "User is not authorized to perform ses:SendEmail" });
  const found = (await emails(`orderId=${old.orderId}`)).emails;
  assert.equal(found.length, 1);
  assert.deepEqual([found[0].status, found[0].tries, found[0].problem.type], ["failed", 6, "permission"]);
  assert.equal((await mailEntry(found[0].id)).imported, true);
});

await t("every try is recorded with its reason in plain words, then the admin retries it", async () => {
  const o = await mailedOrder({ sizes: [1000, 2000] });
  let [log] = await logsOf(o.orderId);
  assert.deepEqual([log.status, log.attemptCount, log.kind, log.category], ["waiting", 0, "purchase", "order"]);

  mailError = "Email address is not verified. The following identities failed the check";
  await o.send();
  mailError = "Maximum sending rate exceeded.";
  await o.send(2);
  [log] = await logsOf(o.orderId);
  assert.equal(log.status, "retrying");
  assert.ok(log.nextAttemptAt > new Date());
  assert.deepEqual(log.attempts.map((a) => [a.n, a.outcome, a.trigger, explain(a.error).type]), [[1, "failed", "auto", "unverified"], [2, "failed", "auto", "limit"]]);
  assert.ok(log.attempts.every((a) => a.endedAt && a.durationMs >= 0));

  // Out of tries: it asks for an admin.
  for (let n = 3; n <= 6; n += 1) await o.send(n);
  [log] = await logsOf(o.orderId);
  assert.deepEqual([log.status, log.attemptCount, log.nextAttemptAt], ["failed", 6, null]);
  const attention = ok(await admin.call("GET", "/admin/attention")).attention;
  assert.ok(attention.mailFailed >= 1);
  const listed = await emails(`view=attention&search=${o.orderId}`);
  assert.equal(listed.total, 1);
  assert.deepEqual([listed.emails[0].tries, listed.emails[0].maxTries, listed.emails[0].failedTries, listed.emails[0].problem.type], [6, 6, 6, "limit"]);
  assert.ok(listed.overview.problems.some((x) => x.type === "limit" && x.count >= 1 && x.fix));
  assert.ok(listed.overview.day.failed >= 6);

  const shown = await mailEntry(listed.emails[0].id);
  assert.deepEqual(shown.attempts.map((a) => a.n), [6, 5, 4, 3, 2, 1]);
  assert.equal(shown.order.orderId, o.orderId);
  assert.equal(shown.order.items[0].files.length, 2);
  assert.deepEqual([shown.actions.retry, shown.actions.withFiles, shown.actions.handle], [true, true, true]);
  assert.ok(shown.preview.includes("#key=hidden"));
  assert.ok(!shown.preview.includes(o.orderKey), "the private link is never kept readable");
  assert.ok(!JSON.stringify(await KidsEmailLog.findById(listed.emails[0].id)).includes(o.orderKey));
  assert.ok(!JSON.stringify(shown).includes("kids/catalog/ebook"));

  mailError = null; // the problem is fixed
  const before = mails.length;
  const done = ok(await mailAct(shown.id, "retry"));
  assert.equal(done.message, "Sent.");
  assert.equal(done.email.id, shown.id, "the same email, with its history");
  assert.deepEqual([done.email.status, done.email.tries, done.email.attempts[0].trigger, done.email.attempts[0].by, done.email.attempts[0].outcome], ["sent", 7, "admin", "Asha Parent", "sent"]);
  assert.deepEqual([done.email.attempts[0].provider, done.email.attempts[0].attached], ["resend", 2]);
  assert.ok(done.email.attempts[0].messageId);
  assert.equal(mails.length, before + 1);
  assert.ok(mails.at(-1).html.includes(o.orderKey), "the real email still has the working link");
  assert.equal((await dbOrder(o.orderId)).email.status, "sent");
});

await t("retry without attachments; send again makes a new email and settles nothing twice", async () => {
  const o = await mailedOrder();
  mailError = "Request timed out";
  await o.send();
  mailError = null;
  const [first] = await logsOf(o.orderId);
  const before = mails.length;
  const sent = ok(await mailAct(String(first._id), "retry", { files: "links" })).email;
  assert.equal(sent.status, "sent");
  assert.ok(!mails.at(-1).attachments);
  assert.equal(sent.attempts[0].attached, 0);
  assert.deepEqual([sent.actions.retry, sent.actions.again], [false, true]);
  await o.send(3); // the old queue job comes back
  assert.equal(mails.length, before + 1);

  process.env.SQS_EMAIL_QUEUE_NAME = "";
  const again = ok(await mailAct(sent.id, "retry", { files: "attach" })).email;
  await until(async () => (await KidsEmailLog.findById(again.id)).status === "sent", "sent again");
  assert.notEqual(again.id, sent.id);
  const fresh = await mailEntry(again.id);
  assert.deepEqual([fresh.isResend, fresh.requestedBy, fresh.attempts[0].trigger], [true, "Asha Parent", "admin"]);
  assert.equal(mails.at(-1).attachments.length, 1);
  assert.equal(fresh.others.length, 1);
});

await t("stop ends the retries; correcting the buyer's email and retrying sends to the new address", async () => {
  const o = await mailedOrder();
  mailError = "Invalid destination address";
  await o.send();
  const [log] = await logsOf(o.orderId);
  const stopped = ok(await mailAct(String(log._id), "stop")).email;
  assert.deepEqual([stopped.status, stopped.problem.type], ["stopped", "stopped"]);
  mailError = null;
  const buyer = (await dbOrder(o.orderId)).customer.email;
  const toBuyer = () => mails.filter((m) => [].concat(m.to).includes(buyer)).length;
  await o.send(2);
  await sleep(1100);
  await sendWaitingEmails();
  assert.equal(toBuyer(), 0, "nothing goes once stopped");
  fails(await mailAct(stopped.id, "stop"), 409, "INVALID_STATE");

  await KidsOrder.updateOne({ orderId: o.orderId }, { "customer.email": "fixed@example.com" });
  const done = ok(await mailAct(stopped.id, "retry")).email;
  assert.deepEqual([done.status, done.to], ["sent", "fixed@example.com"]);
  assert.deepEqual([].concat(mails.at(-1).to), ["fixed@example.com"]);
});

await t("a newer email replaces an unsent one; asking for the old one can't lose the newer", async () => {
  const o = await mailedOrder();
  const [first] = await logsOf(o.orderId);
  ok(await admin.call("POST", `/admin/orders/${o.orderId}/resend-email`)); // queued, not sent yet
  const all = await logsOf(o.orderId);
  assert.deepEqual(all.map((l) => l.status), ["replaced", "waiting"]);
  assert.equal(all[1].requestedBy, "Asha Parent");
  const r = fails(await mailAct(String(first._id), "retry"), 409, "INVALID_STATE");
  assert.match(r.message, /newer email/);
  await worker(jobs().findLast((j) => j.orderId === o.orderId));
  assert.deepEqual((await logsOf(o.orderId)).map((l) => l.status), ["replaced", "sent"]);
});

await t("handled: leaves Needs attention, comes back if asked; two clicks send one email", async () => {
  const o = await mailedOrder();
  mailError = "security token included in the request is invalid";
  for (let n = 1; n <= 6; n += 1) await o.send(n);
  mailError = null;
  const [log] = await logsOf(o.orderId);
  const id = String(log._id);
  const waiting = async () => (await emails(`view=attention&search=${o.orderId}`)).total;
  assert.equal(await waiting(), 1);
  assert.equal(ok(await mailAct(id, "handled", { handled: true })).email.handled.by, "Asha Parent");
  assert.equal(await waiting(), 0);
  ok(await mailAct(id, "handled", { handled: false }));
  assert.equal(await waiting(), 1);

  const before = mails.length;
  const both = await Promise.all([mailAct(id, "retry"), mailAct(id, "retry")]);
  assert.ok(both.some((r) => r.status === 200));
  await sleep(300);
  assert.equal(mails.length, before + 1);
  assert.equal(await waiting(), 0);
});

await t("many at once: the ones that can go are sent one by one, the rest say why", async () => {
  const orders = [await mailedOrder(), await mailedOrder()];
  mailDown = true;
  for (const o of orders) for (let n = 1; n <= 6; n += 1) await o.send(n);
  mailDown = false;
  redisServer.flush();
  mailError = "provider down";
  await sendKidsMail("code@example.com", accountMail.otpMessage({ purpose: "login", name: "A", code: "123456" })).catch(() => {});
  mailError = null;
  const code = await KidsEmailLog.findOne({ to: "code@example.com" });
  const ids = [...(await Promise.all(orders.map(async (o) => String((await logsOf(o.orderId))[0]._id)))), String(code._id)];
  const before = mails.length;
  const r = ok(await admin.call("POST", "/admin/emails/bulk", { ids, action: "retry" }));
  assert.equal(r.done, 2);
  assert.match(r.failures[0].message, /one-time code/);
  await until(async () => (await KidsEmailLog.countDocuments({ _id: { $in: ids }, status: "sent" })) === 2, "both sent");
  assert.equal(mails.length, before + 2);
  assert.equal(ok(await admin.call("POST", "/admin/emails/bulk", { ids: [ids[2]], action: "handled" })).done, 1);
  fails(await admin.call("POST", "/admin/emails/bulk", { ids: [], action: "retry" }), 400, "VALIDATION_ERROR");
});

await t("account emails: codes keep no copy; welcome retries by itself and can be sent again", async () => {
  redisServer.flush();
  const before = mails.length;
  await sendKidsMail("new@example.com", accountMail.otpMessage({ purpose: "signup", name: "Neha", code: "918273" }));
  const code = await KidsEmailLog.findOne({ to: "new@example.com" });
  assert.deepEqual([code.kind, code.status, code.secret, code.html, code.text], ["signup_code", "sent", true, undefined, undefined]);
  assert.equal((await mailEntry(String(code._id))).maxTries, 1, "a code is never retried");
  assert.ok(!JSON.stringify(code).includes("918273"));
  const shown = await mailEntry(String(code._id));
  assert.deepEqual([shown.preview, shown.actions.retry, shown.actions.again], [null, false, false]);
  fails(await mailAct(shown.id, "retry"), 409, "INVALID_STATE");
  assert.ok(mails.at(-1).text.includes("918273"), "the email itself carries the code");

  mailDown = true;
  await sendKidsMail("hello@example.com", accountMail.welcomeMessage({ name: "Hema" })).catch(() => {});
  let welcome = await KidsEmailLog.findOne({ to: "hello@example.com" });
  assert.deepEqual([welcome.status, welcome.attemptCount], ["retrying", 1]);
  await sendWaitingNotices();
  assert.equal((await KidsEmailLog.findById(welcome._id)).attemptCount, 1, "not before its time");
  for (let i = 0; i < 2; i += 1) {
    await KidsEmailLog.updateOne({ _id: welcome._id }, { nextAttemptAt: new Date(Date.now() - 1000) });
    await sendWaitingNotices();
  }
  welcome = await KidsEmailLog.findById(welcome._id);
  assert.deepEqual([welcome.status, welcome.attemptCount], ["failed", 3]);
  mailDown = false;
  const sent = ok(await mailAct(String(welcome._id), "retry")).email;
  assert.deepEqual([sent.status, sent.tries, sent.attempts[0].trigger], ["sent", 4, "admin"]);
  assert.equal(mails.length, before + 2);
  assert.match(mails.at(-1).subject, /Welcome/);
});

await t("account retries: a development server leaves the live ones alone; a lost send is closed", async () => {
  redisServer.flush();
  mailDown = true;
  await sendKidsMail("live-welcome@example.com", accountMail.welcomeMessage({ name: "L" })).catch(() => {});
  mailDown = false;
  const entry = await KidsEmailLog.findOne({ to: "live-welcome@example.com" });
  await KidsEmailLog.updateOne({ _id: entry._id }, { nextAttemptAt: new Date(Date.now() - 1000) });
  const before = mails.length;
  process.env.NODE_ENV = "development";
  try {
    await sendWaitingNotices();
    assert.equal(mails.length, before);
  } finally {
    process.env.NODE_ENV = "test";
  }
  await sendWaitingNotices();
  assert.equal((await KidsEmailLog.findById(entry._id)).status, "sent");

  await KidsEmailLog.collection.updateOne({ _id: entry._id }, { $set: { status: "sending", "attempts.1.outcome": "sending", updatedAt: new Date(Date.now() - 11 * 60_000) } });
  await sendWaitingNotices();
  const after = await KidsEmailLog.findById(entry._id);
  assert.deepEqual([after.status, after.attempts[1].outcome, explain(after.lastError).type], ["failed", "interrupted", "interrupted"]);
});

await t("a send cut off by a restart is shown as interrupted, and never left stuck", async () => {
  const o = await mailedOrder();
  const [log] = await logsOf(o.orderId);
  // As a server killed in the middle leaves it.
  const cut = async (attempts) => {
    await KidsOrder.updateOne({ orderId: o.orderId }, { "email.status": "sending", "email.attempts": attempts, "email.lockedUntil": new Date(Date.now() - 1000) });
    await KidsEmailLog.updateOne({ _id: log._id }, { status: "sending", attemptCount: attempts, attempts: [{ n: attempts, at: new Date(), outcome: "sending", trigger: "auto" }] });
  };
  await cut(1);
  await o.send(2);
  let after = await KidsEmailLog.findById(log._id);
  assert.deepEqual(after.attempts.map((a) => a.outcome), ["interrupted", "sent"]);
  assert.equal(explain(after.attempts[0].error).type, "interrupted");

  await KidsOrder.updateOne({ orderId: o.orderId }, { "email.mailsSent": 0 });
  await cut(6);
  await sendWaitingEmails();
  after = await KidsEmailLog.findById(log._id);
  assert.deepEqual([after.status, (await dbOrder(o.orderId)).email.status], ["failed", "failed"]);
});

await t("problems are explained; deleting an order removes its emails too", async () => {
  for (const [error, type] of [
    ["User `arn:aws:iam::1:user/x' is not authorized to perform `ses:SendEmail'", "permission"],
    ["Amazon SES is missing: AMAZON_REGION", "not_setup"], ["The security token included in the request is invalid.", "keys"],
    ["Amazon SES request timed out", "slow"], ["fetch failed", "network"], ["Message is too large", "size"], ["NoSuchKey", "file"],
    ["Sending paused for this account", "paused"], ["Missing final '@domain'", "address"], ["something odd", "other"],
  ]) assert.equal(explain(error).type, type, error);
  const o = await mailedOrder();
  await o.send();
  const before = (await logsOf(o.orderId)).length;
  assert.ok(before >= 1);
  ok(await admin.call("DELETE", `/admin/orders/${o.orderId}`, { confirm: o.orderId }));
  assert.equal((await logsOf(o.orderId)).length, 0);
  fails(await admin.call("GET", "/admin/emails/not-an-id"), 400, "VALIDATION_ERROR");
  process.env.SQS_EMAIL_QUEUE_NAME = "";
});

server.close();
redisServer.close();
await mongoose.disconnect();
await mongod.stop();
console.log(failures ? `\n${failures} test(s) failed` : "\nAll kids order tests passed");
process.exit(failures ? 1 : 0);
