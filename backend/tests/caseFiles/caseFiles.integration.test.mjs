/*
  Case Files (integration): the real routes, admin session check and Razorpay + Cashfree adapters (signature checks included).
  Only the outside world is fake: both gateways' HTTP APIs, the mail provider, S3, Cloudinary and Redis.
  Needs: npm i -D --no-save mongodb-memory-server      Run: npm run test:casefiles
*/
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import redisServer from "../kids/fakeRedis.mjs";

Object.assign(process.env, {
  MONGO_URI: "mongodb://x/x", JWT_SECRET: "0123456789012345678901234567890123456789",
  UPSTASH_REDIS_REST_URL: `http://127.0.0.1:${redisServer.address().port}`, UPSTASH_REDIS_REST_TOKEN: "fake",
  FRONTEND_URL: "http://localhost:5173", BACKEND_URL: "https://api.example.test", COOKIE_SECURE: "false", BCRYPT_ROUNDS: "6", LOGIN_OTP_ROLES: "",
  AMAZON_ACCESS_KEY_ID: "AKIDEXAMPLE", AMAZON_SECRET_ACCESS_KEY: "secret", AMAZON_REGION: "ap-south-1", S3_REGION: "ap-south-1", S3_BUCKET_NAME: "test-bucket", S3_KEY_PREFIX: "", MEDIA_CDN_DOMAIN: "",
  CLOUDINARY_CLOUD_NAME: "test", CLOUDINARY_API_KEY: "k", CLOUDINARY_API_SECRET: "s",
  PAYMENT_GATEWAY: "razorpay", CASEFILES_PAYMENT_GATEWAY: "", PAY_CREATE_HOURLY_LIMIT: "1000", PAY_CREATE_DAILY_LIMIT: "1000", PAY_VERIFY_HOURLY_LIMIT: "1000", PAY_STATUS_LIMIT: "1000",
  RAZORPAY_KEY_ID: "rzp_test_abc", RAZORPAY_KEY_SECRET: "rzp_secret", RAZORPAY_WEBHOOK_SECRET: "rzp_hook",
  CASEFILES_RAZORPAY_KEY_ID: "", CASEFILES_RAZORPAY_KEY_SECRET: "", CASEFILES_RAZORPAY_WEBHOOK_SECRET: "",
  CASHFREE_APP_ID: "cf_app", CASHFREE_SECRET_KEY: "cf_secret", CASHFREE_ENV: "sandbox", CASHFREE_API_VERSION: "2025-01-01",
  SQS_EMAIL_QUEUE_NAME: "", SQS_EMAIL_QUEUE_URL: "", MAIL_DISABLE_SEND: "false", RESEND_API_KEY: "re_test", MAILTRAP_TOKEN: "", MAIL_PROVIDER: "resend", CASES_MAIL_PROVIDER: "resend", CASES_MAIL_RETRY_MS: "1,1", CASES_PUBLIC_URL: "", NODE_ENV: "test",
});

/* ---------- fake gateways ---------- */
const gateway = { orders: new Map(), down: false };
const fakeHttp = async (config) => {
  const url = new URL(config.url, config.baseURL);
  const body = config.data ? (typeof config.data === "string" ? (() => { try { return JSON.parse(config.data); } catch { return Object.fromEntries(new URLSearchParams(config.data)); } })() : config.data) : null;
  const answer = (data, status = 200) => {
    const response = { data, status, statusText: "OK", headers: {}, config, request: {} };
    return status >= 400 ? Promise.reject(Object.assign(new Error("gateway error"), { response, config, isAxiosError: true })) : Promise.resolve(response);
  };
  if (gateway.down) return answer({ message: "down" }, 503);
  if (url.host === "api.razorpay.com") {
    if (url.pathname === "/v1/orders") {
      const id = `order_${gateway.orders.size + 1}`;
      gateway.orders.set(id, { amount: Number(body.amount), payments: [] });
      return answer({ id, amount: Number(body.amount), currency: body.currency });
    }
    const list = /^\/v1\/orders\/([^/]+)\/payments$/.exec(url.pathname);
    if (list) return answer({ items: gateway.orders.get(list[1]).payments });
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
  return { razorpay_payment_id: payment.id, razorpay_order_id: orderId, razorpay_signature: crypto.createHmac("sha256", "rzp_secret").update(`${orderId}|${payment.id}`).digest("hex") };
};

/* ---------- fake mail provider ---------- */
const mails = [];
let mailDown = false;
let mailFlaky = 0; // this many answers will be 503, then it works
let queueCalls = 0;
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  if (String(url).startsWith("https://sqs.")) queueCalls += 1;
  if (String(url).includes("amazonaws.com")) return new Response(JSON.stringify({ message: "provider down" }), { status: 500 });
  if (String(url).startsWith("https://api.resend.com")) {
    if (mailFlaky > 0) { mailFlaky -= 1; return new Response(JSON.stringify({ message: "try later" }), { status: 503 }); }
    if (mailDown) return new Response(JSON.stringify({ message: "provider down" }), { status: 500 });
    mails.push(JSON.parse(init.body));
    return new Response(JSON.stringify({ id: `r${mails.length}` }), { status: 200 });
  }
  return realFetch(url, init);
};

/* ---------- fake S3 + Cloudinary ---------- */
const { S3Client } = await import("@aws-sdk/client-s3");
const bucket = new Map();
S3Client.prototype.send = async (command) => {
  if (command.constructor.name === "HeadObjectCommand") {
    const size = bucket.get(command.input.Key);
    if (!size) throw Object.assign(new Error("NotFound"), { name: "NotFound" });
    return { ContentLength: size, ContentType: "application/pdf" };
  }
  if (command.constructor.name === "GetObjectCommand") {
    const size = bucket.get(command.input.Key);
    if (!size) throw Object.assign(new Error("NoSuchKey"), { name: "NoSuchKey" });
    return { ContentLength: size, Body: (async function* () { yield Buffer.alloc(size, 0x25); })() };
  }
  throw new Error(`unexpected S3 ${command.constructor.name}`);
};
const { v2: cloudinary } = await import("cloudinary");
cloudinary.uploader.upload_stream = (options, done) => ({ end: () => done(null, { secure_url: "https://res.cloudinary.com/test/image/upload/case-files/a.png" }) });

const { MongoMemoryServer } = await import("mongodb-memory-server");
const mongod = await MongoMemoryServer.create();
const mongoose = (await import("mongoose")).default;
await mongoose.connect(mongod.getUri(), { dbName: "casefiles" });

const express = (await import("express")).default;
const jwt = (await import("jsonwebtoken")).default;
const { default: redis } = await import("../../utils/redis.js");
const { authRedisKeys } = await import("../../Middleware/auth.js");
const cookieParser = (await import("cookie-parser")).default;
const { shopRouter, adminRouter } = await import("../../routes/caseFiles/caseFileRoutes.js");
const { paymentWebhook } = await import("../../controllers/caseFiles/shopController.js");
const { default: CaseFile } = await import("../../models/caseFiles/CaseFile.js");
const { default: CaseOrder } = await import("../../models/caseFiles/CaseOrder.js");
const { default: CaseFileSettings } = await import("../../models/caseFiles/CaseFileSettings.js");
const { sweepCaseOrders } = await import("../../services/caseFiles/orders.js");
await Promise.all(Object.values(mongoose.models).map((m) => m.init()));

const app = express();
app.post("/api/case-files/payments/webhook/:gateway", express.raw({ type: "*/*" }), paymentWebhook);
app.use(express.json(), express.urlencoded({ extended: true }), cookieParser());
app.use("/api/case-files", shopRouter);
app.use("/api/admin/case-files", adminRouter);
app.use((err, req, res, next) => { console.error(err); res.status(500).json({ success: false, message: "Internal server error" }); });
const server = app.listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const BASE = `http://127.0.0.1:${server.address().port}`;

const request = async (method, path, { body, token, headers, raw } = {}) => {
  const res = await realFetch(BASE + path, {
    method, redirect: "manual",
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers },
    body: raw ?? (body ? JSON.stringify(body) : undefined),
  });
  const text = await res.text();
  let json = {};
  try { json = JSON.parse(text); } catch { /* redirect */ }
  return { status: res.status, body: json, text, location: res.headers.get("location") };
};

/* A signed-in session exactly as Middleware/auth.js reads it. */
const signIn = async (role) => {
  const id = new mongoose.Types.ObjectId().toString();
  const sid = crypto.randomUUID();
  await redis.set(authRedisKeys.user(id), JSON.stringify({ role, status: "active", isDeleted: false, mustChangePassword: false, tokenVersion: 0 }));
  await redis.set(authRedisKeys.session(sid), JSON.stringify({ userId: id, tokenVersion: 0, state: "active", expiresAt: Date.now() + 3600_000 }));
  return jwt.sign({ sub: id, sid, tv: 0 }, process.env.JWT_SECRET, { algorithm: "HS256", expiresIn: "1h" });
};

let failed = 0;
const test = async (name, fn) => {
  try { await fn(); console.log(`  ✓ ${name}`); } catch (e) { failed++; console.error(`  ✗ ${name}\n    ${e.stack || e}`); }
};
const settle = () => new Promise((r) => setTimeout(r, 150)); // the email goes out after the response
const waitFor = async (fn) => { for (let i = 0; i < 40; i++) { if (await fn()) return true; await settle(); } return false; };

const adminToken = await signIn("admin");
const memberToken = await signIn("normal");
const asAdmin = (method, path, body) => request(method, `/api/admin/case-files${path}`, { body, token: adminToken });

const PDF_KEY = "case-files/pdf/abc-evidence.pdf";
const base = {
  title: "The Quiet House", tagline: "Nobody heard a thing.", story: ["A body in the hall."], pricePaise: 49900, mrpPaise: 79900,
  files: [{ kind: "case", source: "upload", key: PDF_KEY, fileName: "evidence.pdf" }, { kind: "solution", source: "link", url: "https://drive.example.com/solution" }],
};

console.log("Case Files");

await test("only an admin can reach the admin API", async () => {
  assert.equal((await request("GET", "/api/admin/case-files")).status, 401);
  assert.equal((await request("GET", "/api/admin/case-files", { token: memberToken })).status, 403);
  assert.equal((await request("POST", "/api/admin/case-files", { token: memberToken, body: base })).status, 403);
});

let item;
await test("publishing needs a real uploaded file, a price and https links", async () => {
  assert.equal((await asAdmin("POST", "", { ...base, status: "published" })).status, 400); // not uploaded yet
  bucket.set(PDF_KEY, 1234);
  assert.match((await asAdmin("POST", "", { ...base, files: [], status: "published" })).body.message, /both PDFs/);
  for (const one of base.files) assert.match((await asAdmin("POST", "", { ...base, files: [one], status: "published" })).body.message, /both PDFs|uploaded|found/);
  assert.equal((await asAdmin("POST", "", { ...base, files: [base.files[1], base.files[1]] })).status, 400, "two of the same kind");
  assert.match((await asAdmin("POST", "", { ...base, pricePaise: 0, status: "published" })).body.message, /price/i);
  assert.match((await asAdmin("POST", "", { ...base, mrpPaise: 100, status: "published" })).body.message, /regular price/);
  assert.equal((await asAdmin("POST", "", { ...base, files: [{ kind: "case", source: "link", url: "javascript:alert(1)" }] })).status, 400);
  assert.equal((await asAdmin("POST", "", { ...base, files: [{ kind: "case", source: "upload", key: "uploads/someone/resume.pdf" }] })).status, 400);
  const made = await asAdmin("POST", "", base);
  assert.equal(made.status, 201, made.text);
  item = made.body.data;
  assert.equal(item.slug, "the-quiet-house");
  assert.equal(item.files[0].size, 1234);
  assert.equal((await asAdmin("POST", "", base)).status, 409);
});

await test("drafts are hidden; published cases never expose file keys or links", async () => {
  assert.equal((await request("GET", "/api/case-files")).body.data.length, 0);
  assert.equal((await request("GET", "/api/case-files/the-quiet-house")).status, 404);
  const saved = await asAdmin("PUT", `/${item._id}`, { ...item, status: "published" });
  assert.equal(saved.status, 200, saved.text);
  for (const path of ["/api/case-files", "/api/case-files/the-quiet-house"]) {
    const out = await request("GET", path);
    assert.equal(out.status, 200);
    for (const secret of [PDF_KEY, "drive.example.com", "salesCount"]) assert.ok(!out.text.includes(secret), `${path} leaked ${secret}`);
  }
  assert.deepEqual((await request("GET", "/api/case-files/the-quiet-house")).body.data.fileTitles, ["Case file", "Hints & solution"]);
});

await test("admin uploads: PDF target is private and capped, pictures are checked by content", async () => {
  const target = await asAdmin("POST", "/uploads/pdf", { filename: "My Case.pdf", size: 5000, contentType: "application/pdf" });
  assert.equal(target.status, 201, target.text);
  assert.match(target.body.data.key, /^case-files\/pdf\/.+-my-case\.pdf$/);
  assert.equal((await asAdmin("POST", "/uploads/pdf", { filename: "a.exe", size: 5, contentType: "application/zip" })).status, 400);
  const send = async (bytes) => {
    const form = new FormData();
    form.append("image", new Blob([bytes], { type: "image/png" }), "a.png");
    const res = await realFetch(`${BASE}/api/admin/case-files/uploads/image`, { method: "POST", headers: { authorization: `Bearer ${adminToken}` }, body: form });
    return res.status;
  };
  assert.equal(await send(Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3])), 201);
  assert.equal(await send(Buffer.from("<script>alert(1)</script>")), 400);
});

const buyer = { slugs: ["the-quiet-house"], name: "Asha Rao", email: "asha@example.com", phone: "9876543210" };
const start = async () => {
  const out = await request("POST", "/api/case-files/orders", { body: { ...buyer, amountPaise: 1, pricePaise: 1 } });
  assert.equal(out.status, 201, out.text);
  return out.body.data;
};
const status = (o, extra = {}) => request("POST", `/api/case-files/orders/${o.orderId}/status`, { body: { token: o.token, ...extra } });
const filesOf = (out) => out.body.data.cases.flatMap((c) => c.files);
const download = (o, fileId, token = o.token) => request("POST", `/api/case-files/orders/${o.orderId}/download`, { body: { token, fileId } });
const row = (o) => CaseOrder.findOne({ orderId: o.orderId }).lean();

await test("bad buyer details are refused", async () => {
  for (const bad of [{ email: "nope" }, { phone: "12345" }, { name: "" }]) assert.equal((await request("POST", "/api/case-files/orders", { body: { ...buyer, ...bad } })).status, 400);
});

await test("Razorpay: server price, nothing unlocks before payment, then success, download and one email", async () => {
  const o = await start();
  assert.equal(o.checkout.type, "razorpay");
  assert.equal(o.checkout.amount, 49900);
  const before = await status(o);
  assert.equal(before.body.data.status, "PENDING");
  assert.equal(before.body.data.progress, "none");
  assert.deepEqual(filesOf(before), []);
  const files = (await CaseFile.findById(item._id).lean()).files;
  assert.equal((await download(o, String(files[0]._id))).status, 402);

  const mailsBefore = mails.length;
  const proof = rzpPay((await row(o)).gatewayOrderId);
  const [a, b] = await Promise.all([status(o, { payload: proof }), status(o)]); // browser and a second check at once
  assert.equal(a.body.data.status, "PAID");
  assert.equal(b.body.data.status, "PAID");
  assert.equal(filesOf(a).length, 2);
  assert.equal(a.body.data.email, "as•••@example.com");
  assert.ok(await waitFor(async () => (await row(o)).emailSentAt));
  await status(o);
  assert.equal(mails.length, mailsBefore + 1);
  assert.ok(JSON.stringify(mails.at(-1)).includes(`/cases/order/${o.orderId}?token=${o.token}`));
  assert.equal((await CaseFile.findById(item._id)).salesCount, 1);

  const pdf = await download(o, String(files[0]._id));
  assert.equal(pdf.status, 200, pdf.text);
  assert.match(pdf.body.data.url, /test-bucket.*case-files\/pdf\/abc-evidence\.pdf/);
  assert.match(pdf.body.data.url, /X-Amz-Expires=300/);
  assert.match(pdf.body.data.url, /response-content-disposition=attachment/);
  assert.equal((await download(o, String(files[1]._id))).body.data.url, "https://drive.example.com/solution");
  assert.equal((await row(o)).downloadCount, 2);
  assert.equal((await download(o, "000000000000000000000000")).status, 404);
});

await test("a wrong or missing token opens nothing", async () => {
  const o = await start();
  for (const token of ["", "a".repeat(64), undefined]) {
    assert.equal((await request("POST", `/api/case-files/orders/${o.orderId}/status`, { body: { token } })).status, 404);
    assert.equal((await download(o, "x", token ?? "")).status, 404);
  }
});

await test("a forged signature or a wrong amount unlocks nothing", async () => {
  const o = await start();
  const forged = await status(o, { payload: { razorpay_payment_id: "pay_fake", razorpay_order_id: (await row(o)).gatewayOrderId, razorpay_signature: "0".repeat(64) } });
  assert.equal(forged.body.data.status, "PENDING");
  const cheap = await start();
  rzpPay((await row(cheap)).gatewayOrderId, { amount: 100 });
  const out = await status(cheap);
  assert.equal(out.body.data.status, "FAILED");
  assert.deepEqual(filesOf(out), []);
  assert.equal((await row(cheap)).failureReason, "AMOUNT_MISMATCH");
});

const hook = (gw, text, headers) => request("POST", `/api/case-files/payments/webhook/${gw}`, { raw: text, headers });

await test("Razorpay webhook settles a buyer who closed the tab; bad signatures are refused", async () => {
  const o = await start();
  const gid = (await row(o)).gatewayOrderId;
  rzpPay(gid);
  const text = JSON.stringify({ event: "payment.captured", payload: { payment: { entity: { order_id: gid } } } });
  assert.equal((await hook("razorpay", text, { "x-razorpay-signature": "bad" })).status, 400);
  assert.equal((await row(o)).status, "PENDING");
  const signature = crypto.createHmac("sha256", "rzp_hook").update(text).digest("hex");
  assert.equal((await hook("razorpay", text, { "x-razorpay-signature": signature })).status, 200);
  assert.equal((await hook("razorpay", text, { "x-razorpay-signature": signature })).status, 200);
  assert.equal((await row(o)).status, "PAID");
  assert.equal((await CaseFile.findById(item._id)).salesCount, 2);
});

await test("the admin picks Cashfree: new orders use it, the return page settles success and failure", async () => {
  assert.equal((await asAdmin("PUT", "/settings", { gateway: "payu" })).status, 400);
  const saved = await asAdmin("PUT", "/settings", { gateway: "cashfree" });
  assert.equal(saved.body.data.gateway, "cashfree");
  assert.match(saved.body.data.webhookUrls.razorpay, /\/api\/case-files\/payments\/webhook\/razorpay$/);

  const bad = await start();
  assert.equal(bad.checkout.type, "cashfree");
  gateway.orders.get(bad.orderId).payments.push({ cf_payment_id: 1, payment_status: "USER_DROPPED", payment_amount: 499, payment_currency: "INR" });
  const back = await request("GET", `/api/case-files/payments/return?order=${bad.orderId}&token=${bad.token}&order_id=${bad.orderId}`);
  assert.equal(back.status, 303);
  assert.equal(back.location, `http://localhost:5173/cases/order/${bad.orderId}?token=${bad.token}`);
  assert.equal((await status(bad)).body.data.status, "FAILED");
  const sneaky = await request("GET", `/api/case-files/payments/return?order=${bad.orderId}&token=wrong`);
  assert.equal(sneaky.location, "http://localhost:5173/cases");

  // the buyer retries inside the same Cashfree order and it works
  gateway.orders.get(bad.orderId).payments.push({ cf_payment_id: 2, payment_status: "SUCCESS", payment_amount: 499, payment_currency: "INR", payment_group: "upi" });
  const at = String(Date.now());
  const text = JSON.stringify({ data: { order: { order_id: bad.orderId }, payment: { payment_status: "SUCCESS" } } });
  const signature = crypto.createHmac("sha256", "cf_secret").update(at + text).digest("base64");
  assert.equal((await hook("cashfree", text, { "x-webhook-signature": signature, "x-webhook-timestamp": at })).status, 200);
  assert.equal((await row(bad)).status, "PAID");
});

await test("gateway outage: no order is lost, and the buyer sees 'confirming'", async () => {
  const o = await start();
  gateway.down = true;
  const out = await status(o);
  assert.equal(out.body.data.status, "PENDING");
  assert.equal(out.body.data.progress, "processing");
  const create = await request("POST", "/api/case-files/orders", { body: buyer });
  assert.equal(create.status, 502);
  gateway.down = false;
});

await test("the sweeper settles forgotten payments and retries failed emails", async () => {
  await asAdmin("PUT", "/settings", { gateway: "razorpay" });
  const o = await start();
  rzpPay((await row(o)).gatewayOrderId);
  await CaseOrder.collection.updateOne({ orderId: o.orderId }, { $set: { createdAt: new Date(Date.now() - 10 * 60 * 1000) } });
  mailDown = true;
  await sweepCaseOrders();
  await settle(); await settle();
  assert.equal((await row(o)).status, "PAID");
  assert.ok(!(await row(o)).emailSentAt);
  const failed = await row(o);
  assert.match(failed.emailError, /provider down/);
  assert.equal(failed.emailAttempts, 1);
  assert.ok(failed.emailNextTryAt > new Date(), "the next try waits a little");
  mailDown = false;
  await sweepCaseOrders();
  assert.ok(!(await row(o)).emailSentAt, "not before its time");
  await CaseOrder.updateOne({ orderId: o.orderId }, { $set: { emailNextTryAt: new Date() } }); // time passes
  await sweepCaseOrders();
  const done = await row(o);
  assert.ok(done.emailSentAt);
  assert.equal(done.emailError, "");
  assert.ok(done.emailMessageId, "the provider's id is kept for looking it up");
});

await test("case emails go straight to the provider even when the shared mail queue is set up", async () => {
  Object.assign(process.env, { SQS_EMAIL_QUEUE_NAME: "shared-queue", SQS_REGION: "ap-south-1" });
  try {
    const o = await start();
    const [sentBefore, queueBefore] = [mails.length, queueCalls];
    const paid = await status(o, { payload: rzpPay((await row(o)).gatewayOrderId) });
    assert.equal(paid.body.data.status, "PAID");
    assert.equal(mails.length, sentBefore + 1, "sent before the buyer got the answer");
    assert.equal(queueCalls, queueBefore, "the queue was not used");
    assert.ok((await row(o)).emailSentAt);

    mailDown = true; // the admin sees why a send failed, and can try again at once
    const refused = await asAdmin("POST", `/orders/${o.orderId}/resend`);
    assert.equal(refused.status, 502);
    assert.match(refused.body.message, /provider down/);
    mailDown = false;
    assert.equal((await asAdmin("POST", `/orders/${o.orderId}/resend`)).status, 200);
  } finally {
    mailDown = false;
    process.env.SQS_EMAIL_QUEUE_NAME = "";
  }
});

await test("admin: orders, resend, copy link, turn downloads off", async () => {
  const list = await asAdmin("GET", "/orders?status=PAID&q=asha");
  assert.equal(list.status, 200);
  assert.ok(list.body.data.total >= 3);
  assert.equal(list.body.data.revenuePaise, 0, "test-mode payments are not revenue");
  assert.ok(!list.text.includes("accessNonce"));
  const id = list.body.data.orders[0].orderId;
  const count = mails.length;
  assert.equal((await asAdmin("POST", `/orders/${id}/resend`)).status, 200);
  assert.equal(mails.length, count + 1);
  const link = new URL((await asAdmin("GET", `/orders/${id}/link`)).body.data.url);
  const mine = { orderId: id, token: link.searchParams.get("token") };
  assert.equal((await asAdmin("PATCH", `/orders/${id}/access`, { blocked: true })).status, 200);
  const view = await status(mine);
  assert.equal(view.body.data.blocked, true);
  assert.deepEqual(filesOf(view), []);
  const files = (await CaseFile.findById(item._id).lean()).files;
  assert.equal((await download(mine, String(files[0]._id))).status, 403);
});

await test("a sold case can't be deleted or emptied; archived cases stay downloadable for buyers", async () => {
  assert.equal((await asAdmin("DELETE", `/${item._id}`)).status, 409);
  const fresh = (await asAdmin("GET", "")).body.data[0];
  assert.equal((await asAdmin("PUT", `/${item._id}`, { ...fresh, status: "draft", files: [] })).status, 400);
  const archived = await asAdmin("PUT", `/${item._id}`, { ...fresh, status: "archived" });
  assert.equal(archived.status, 200, archived.text);
  assert.equal((await request("POST", "/api/case-files/orders", { body: buyer })).body.code, "CASE_UNAVAILABLE");
  const paid = await CaseOrder.findOne({ status: "PAID", blocked: false }).lean();
  const link = new URL((await asAdmin("GET", `/orders/${paid.orderId}/link`)).body.data.url);
  assert.equal((await download({ orderId: paid.orderId }, String(fresh.files[0]._id), link.searchParams.get("token"))).status, 200);
});

await test("cart: buy 3 get 1 free, one payment unlocks every chosen case and nothing else", async () => {
  const make = async (n, pricePaise = 39900) => {
    const out = await asAdmin("POST", "", { title: `Cart Case ${n}`, story: ["x"], pricePaise, status: "published", files: [{ kind: "solution", source: "link", url: `https://files.example.com/${n}-solution` }, { kind: "case", source: "link", url: `https://files.example.com/${n}` }] });
    assert.equal(out.status, 201, out.text);
    return out.body.data;
  };
  const cases = [];
  for (const n of [1, 2, 3, 4, 5, 6]) cases.push(await make(n));
  const slugs = (count) => cases.slice(0, count).map((c) => c.slug);
  const order = (list, extra = {}) => request("POST", "/api/case-files/orders", { body: { ...buyer, slugs: list, ...extra } });

  const offer = (await request("GET", "/api/case-files")).body.offer;
  assert.deepEqual(offer, { enabled: true, size: 3, type: "free", amountPaise: 39900, repeat: true });
  assert.equal((await request("GET", `/api/case-files/${cases[0].slug}`)).body.offer.size, 3);

  for (const [count, total] of [[1, 39900], [2, 79800], [3, 79800], [4, 119700], [6, 159600]]) {
    const out = await order(slugs(count), { amountPaise: 1, discountPaise: 999999 });
    assert.equal(out.status, 201, out.text);
    assert.equal(out.body.data.checkout.amount, total, `${count} cases`);
  }
  // the same case twice is one copy, so it can't be used to reach the offer
  assert.equal((await order([cases[0].slug, cases[0].slug, cases[0].slug])).body.data.checkout.amount, 39900);
  assert.equal((await order([])).status, 400);
  assert.equal((await order(Array.from({ length: 11 }, (_, i) => `x${i}`))).status, 400);
  const gone = await order([cases[0].slug, "the-quiet-house"]); // archived
  assert.equal(gone.status, 409);
  assert.deepEqual(gone.body.missing, ["the-quiet-house"]);
  const stale = await order(slugs(3), { expectedTotalPaise: 119700 });
  assert.equal(stale.body.code, "PRICE_CHANGED");

  const o = (await order(slugs(3), { expectedTotalPaise: 79800 })).body.data;
  const locked = (await status(o)).body.data;
  assert.equal(locked.discountPaise, 39900);
  assert.ok(locked.cases.every((c) => !c.files.length));
  const before = mails.length;
  const paid = (await status(o, { payload: rzpPay((await row(o)).gatewayOrderId) })).body.data;
  assert.equal(paid.status, "PAID");
  assert.deepEqual(paid.cases.map((c) => c.files.map((f) => f.kind)), Array(3).fill(["case", "solution"]));
  for (const [i, c] of paid.cases.entries()) assert.equal((await download(o, c.files[0].id)).body.data.url, `https://files.example.com/${i + 1}`);
  assert.equal((await download(o, cases[3].files[0]._id)).status, 404, "a case that wasn't bought stays locked");
  assert.deepEqual((await CaseFile.find({ _id: { $in: cases.map((c) => c._id) } }).sort({ createdAt: 1 }).lean()).map((c) => c.salesCount), [1, 1, 1, 0, 0, 0]);
  assert.ok(await waitFor(async () => mails.length === before + 1));
  assert.match(mails.at(-1).subject, /Your 3 cases are ready/);
  assert.equal((await asAdmin("DELETE", `/${cases[2]._id}`)).status, 409, "any case inside a cart is protected");
  assert.ok((await asAdmin("GET", "/orders?q=Cart%20Case%203")).body.data.total >= 1);
});

await test("admin changes the offer and the price; the shop follows", async () => {
  const slugs = (await request("GET", "/api/case-files")).body.data.slice(0, 3).map((c) => c.slug);
  const total = async () => (await request("POST", "/api/case-files/orders", { body: { ...buyer, slugs } })).body.data.checkout.amount;
  const offer = { enabled: true, size: 3, type: "amount", amountPaise: 20000, repeat: false };
  assert.equal((await request("PUT", "/api/admin/case-files/settings/offer", { token: memberToken, body: offer })).status, 403);
  assert.equal((await asAdmin("PUT", "/settings/offer", { ...offer, size: 1 })).status, 400);
  assert.equal((await asAdmin("PUT", "/settings/offer", { ...offer, amountPaise: 0 })).status, 400);
  assert.equal((await asAdmin("PUT", "/settings/offer", offer)).status, 200);
  assert.equal(await total(), 99700);
  await asAdmin("PUT", "/settings/offer", { ...offer, amountPaise: 10_000_000 });
  assert.equal(await total(), 100, "a discount can never make an order free or negative");
  await asAdmin("PUT", "/settings/offer", { ...offer, enabled: false });
  assert.equal(await total(), 119700);

  assert.equal((await asAdmin("PUT", "/settings/price", { defaultPricePaise: 0 })).status, 400);
  const kept = await asAdmin("PUT", "/settings/price", { defaultPricePaise: 45000 });
  assert.equal(kept.body.data.updated, 0);
  assert.equal(await total(), 119700);
  const applied = await asAdmin("PUT", "/settings/price", { defaultPricePaise: 39900, applyToAll: true });
  assert.ok(applied.body.data.updated >= 1);
  assert.equal(await CaseFile.countDocuments({ pricePaise: { $ne: 39900 } }), 0);
  assert.equal(await CaseFile.countDocuments({ mrpPaise: { $ne: 0 } }), 0);
});

await test("a case's own page sections are saved, shown only on that case, and survive an edit", async () => {
  const extra = {
    scene: "A foggy hill town.", buyLine: "Can you prove it?", goodFor: "Date nights.",
    stages: [{ title: "Envelope A", text: "The morning after." }, { title: "", text: "ignored" }],
    peek: ["🎥 CCTV stills", ""], included: ["50-page case file"], playSteps: ["Read the briefing."],
  };
  const all = (await asAdmin("GET", "")).body.data.filter((c) => c.status === "published");
  const saved = await asAdmin("PUT", `/${all[0]._id}`, { ...all[0], ...extra });
  assert.equal(saved.status, 200, saved.text);
  const page = (await request("GET", `/api/case-files/${all[0].slug}`)).body.data;
  assert.deepEqual([page.scene, page.buyLine, page.stages.length, page.peek], ["A foggy hill town.", "Can you prove it?", 1, ["🎥 CCTV stills"]]);
  const other = (await request("GET", `/api/case-files/${all[1].slug}`)).body.data;
  assert.deepEqual([other.scene, other.stages, other.peek], ["", [], []]);
});

await test("the offer is only advertised when there are enough cases to get it", async () => {
  await asAdmin("PUT", "/settings/offer", { enabled: true, size: 10, type: "free", amountPaise: 0, repeat: true });
  const published = await CaseFile.countDocuments({ status: "published" });
  assert.ok(published < 10);
  assert.equal((await request("GET", "/api/case-files")).body.offer.enabled, false);
  await asAdmin("PUT", "/settings/offer", { enabled: true, size: 3, type: "free", amountPaise: 0, repeat: true });
  assert.equal((await request("GET", "/api/case-files")).body.offer.enabled, true);
});

await test("PAYMENT_GATEWAY decides who takes the payment, and checkout is told its name", async () => {
  const before = process.env.PAYMENT_GATEWAY;
  assert.equal((await asAdmin("PUT", "/settings", { gateway: "" })).status, 200); // follow the variable
  assert.equal((await asAdmin("PUT", "/settings", {})).status, 400);
  const slug = (await request("GET", "/api/case-files")).body.data[0].slug;
  for (const name of ["cashfree", "razorpay"]) {
    process.env.PAYMENT_GATEWAY = name;
    await asAdmin("PUT", "/settings", { gateway: "" }); // any admin save empties the shop's cache, so the change shows
    const list = await request("GET", "/api/case-files");
    assert.deepEqual(list.body.payment, { gateway: name });
    assert.ok(!/rzp_|cf_app|secret/i.test(list.text), "no keys in the public answer");
    const made = await request("POST", "/api/case-files/orders", { body: { ...buyer, slugs: [slug] } });
    assert.equal(made.body.data.checkout.type, name, made.text);
    assert.equal((await row(made.body.data)).gateway, name);
  }
  process.env.PAYMENT_GATEWAY = before;
  await asAdmin("PUT", "/settings", { gateway: "cashfree" }); // an admin choice overrides the variable...
  assert.equal((await request("GET", "/api/case-files")).body.payment.gateway, "cashfree");
  const cleared = await asAdmin("PUT", "/settings", { gateway: "" }); // ...until it is cleared
  assert.deepEqual([cleared.body.data.gateway, cleared.body.data.saved], [before, false]);
});

await test("retry reopens the same payment, never a second one, and never after it was paid", async () => {
  const retry = (o, token = o.token) => request("POST", `/api/case-files/orders/${o.orderId}/retry`, { body: { token } });
  const slugs = (await request("GET", "/api/case-files")).body.data.slice(0, 1).map((c) => c.slug);
  const fresh = async () => (await request("POST", "/api/case-files/orders", { body: { ...buyer, slugs } })).body.data;

  const o = await fresh();
  const gid = (await row(o)).gatewayOrderId;
  rzpPay(gid, { status: "failed" }); // the first attempt is declined
  assert.equal((await status(o)).body.data.canRetry, true);
  assert.equal((await retry(o, "wrong")).status, 404);
  const orders = await CaseOrder.countDocuments();
  const gatewayOrders = gateway.orders.size;
  const again = await retry(o);
  assert.equal(again.body.data.status, "RETRY", again.text);
  assert.equal(again.body.data.checkout.orderId, gid);
  assert.equal(again.body.data.checkout.amount, o.checkout.amount);
  assert.deepEqual([await CaseOrder.countDocuments(), gateway.orders.size], [orders, gatewayOrders], "no new order anywhere");
  assert.ok(!/secret/i.test(again.text));

  gateway.down = true;
  assert.equal((await retry(o)).body.code, "CHECK_FAILED", "unsure whether it was paid: don't reopen");
  gateway.down = false;

  rzpPay(gid); // it had gone through after all
  const paid = await retry(o);
  assert.deepEqual(paid.body.data, { status: "PAID" }, "a paid order is never reopened");
  assert.equal((await status(o)).body.data.canRetry, false);

  const old = await fresh();
  await CaseOrder.collection.updateOne({ orderId: old.orderId }, { $set: { createdAt: new Date(Date.now() - 24 * 3600_000) } });
  assert.equal((await retry(old)).body.code, "RETRY_UNAVAILABLE");
  assert.equal((await status(old)).body.data.canRetry, false);

  const cheap = await fresh();
  rzpPay((await row(cheap)).gatewayOrderId, { amount: 100 });
  assert.equal((await retry(cheap)).body.code, "RETRY_UNAVAILABLE", "a wrong-amount order is for support, not a retry");

  assert.ok(!(await asAdmin("GET", "/orders")).text.includes('"checkout"'));

  // Cashfree: the same session is handed back
  await asAdmin("PUT", "/settings", { gateway: "cashfree" });
  const cf = await fresh();
  gateway.orders.get(cf.orderId).payments.push({ cf_payment_id: 9, payment_status: "FAILED", payment_amount: cf.checkout.amount || 399, payment_currency: "INR" });
  const cfAgain = await retry(cf);
  assert.deepEqual(cfAgain.body.data.checkout, cf.checkout, cfAgain.text);
  await asAdmin("PUT", "/settings", { gateway: "" });
});

await test("sample cases arrive as drafts, once", async () => {
  assert.equal((await asAdmin("POST", "/samples")).body.data.added, 3);
  assert.equal((await asAdmin("POST", "/samples")).body.data.added, 0);
  assert.equal(await CaseFile.countDocuments({ slug: { $in: ["last-toast-at-hillview", "death-before-demo-day", "the-stepwell-ledger"] }, status: "draft", pricePaise: 39900, mrpPaise: 0 }), 3);
  const sample = (await asAdmin("GET", "")).body.data.find((c) => c.slug === "death-before-demo-day");
  const again = await asAdmin("PUT", `/${sample._id}`, sample); // a sample can be edited and saved as it is
  assert.equal(again.status, 200, again.text);
});

const startOn = async (slug = "cart-case-1") => {
  const out = await request("POST", "/api/case-files/orders", { body: { ...buyer, slugs: [slug] } });
  assert.equal(out.status, 201, out.text);
  return out.body.data;
};

await test("email always links to the live site, never to localhost, and has the details", async () => {
  const o = await startOn();
  await status(o, { payload: rzpPay((await row(o)).gatewayOrderId) });
  assert.ok(await waitFor(async () => (await row(o)).emailSentAt));
  const mail = mails.at(-1);
  assert.ok(!mail.html.includes("localhost"), "no localhost in the email");
  assert.ok(mail.html.includes(`https://www.targettrek.in/cases/order/${o.orderId}?token=${o.token}`));
  assert.ok(mail.html.includes("How it works") && mail.html.includes("Receipt") && mail.html.includes(o.orderId));
  assert.ok(mail.text.includes("https://www.targettrek.in/cases/order/"));
  const log = (await row(o)).emailLog;
  assert.equal(log.length, 1);
  assert.equal(log[0].ok, true);
  assert.equal(log[0].kind, "auto");
});

await test("a flaky provider is retried straight away, in the same send", async () => {
  const o = await startOn();
  mailFlaky = 2;
  const before = mails.length;
  await status(o, { payload: rzpPay((await row(o)).gatewayOrderId) });
  assert.ok(await waitFor(async () => (await row(o)).emailSentAt));
  assert.equal(mails.length, before + 1, "one email in the end");
  assert.equal(mailFlaky, 0);
  assert.equal((await row(o)).emailAttempts, 1, "still counts as one try");
});

await test("admin: send ONE case of an order, with the PDFs attached, to another address", async () => {
  const made = [];
  for (const n of [1, 2]) {
    const key = `case-files/pdf/mail-${n}.pdf`;
    bucket.set(key, 2048);
    const out = await asAdmin("POST", "", { title: `Mail Case ${n}`, story: ["x"], pricePaise: 39900, status: "published", files: [{ kind: "case", source: "upload", key, fileName: `m${n}.pdf` }, { kind: "solution", source: "link", url: "https://files.example.com/mail-solution.pdf" }] });
    assert.equal(out.status, 201, out.text);
    made.push(out.body.data);
  }
  const o = (await request("POST", "/api/case-files/orders", { body: { ...buyer, slugs: made.map((c) => c.slug) } })).body.data;
  await status(o, { payload: rzpPay((await row(o)).gatewayOrderId) });
  assert.ok(await waitFor(async () => (await row(o)).emailSentAt));

  const pdfFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => (String(url) === "https://files.example.com/mail-solution.pdf" ? new Response(Buffer.alloc(100, 0x25), { status: 200 }) : pdfFetch(url, init));
  try {
    const before = mails.length;
    assert.equal((await asAdmin("POST", `/orders/${o.orderId}/send`, { caseIds: ["nope"] })).status, 400);
    assert.equal((await asAdmin("POST", `/orders/${o.orderId}/send`, { caseIds: [made[0]._id], to: "not-an-email" })).status, 400);
    assert.equal((await asAdmin("POST", `/orders/${o.orderId}/send`, { caseIds: [String(new mongoose.Types.ObjectId())] })).status, 400, "a case that isn't in the order");
    const sent = await asAdmin("POST", `/orders/${o.orderId}/send`, { caseIds: [made[0]._id], attachFiles: true, note: "Here is your replacement file", to: "friend@example.com" });
    assert.equal(sent.status, 200, sent.text);
    assert.equal(mails.length, before + 1);
    const mail = mails.at(-1);
    assert.deepEqual(mail.to, ["friend@example.com"]);
    assert.match(mail.subject, /Your case is ready: Mail Case 1/);
    assert.ok(mail.html.includes("Mail Case 1") && !mail.html.includes("Mail Case 2"), "only the chosen case");
    assert.ok(mail.html.includes("Here is your replacement file"));
    assert.equal(mail.attachments.length, 2, "the case file and the hints & solution");
    assert.ok(mail.attachments.every((a) => a.filename.endsWith(".pdf") && a.content));
    assert.deepEqual(sent.body.data.attached.length, 2);
    const log = (await row(o)).emailLog.at(-1);
    assert.deepEqual([log.kind, log.ok, log.to, log.cases, log.attached.length], ["admin", true, "friend@example.com", ["Mail Case 1"], 2]);

    // too big to attach: the link still goes out, and the admin is told
    await CaseFile.updateOne({ slug: "mail-case-2", "files.kind": "case" }, { $set: { "files.$.size": 25 * 1024 * 1024 } });
    const big = await asAdmin("POST", `/orders/${o.orderId}/send`, { caseIds: [made[1]._id], attachFiles: true });
    assert.equal(big.status, 200, big.text);
    assert.match(big.body.data.skipped, /more than the 18 MB/);
    assert.ok(!mails.at(-1).attachments);

    const preview = await asAdmin("POST", `/orders/${o.orderId}/preview`, { caseIds: [made[0]._id] });
    assert.equal(preview.status, 200);
    assert.ok(preview.body.data.html.includes("Mail Case 1") && preview.body.data.html.includes("https://www.targettrek.in"));
    assert.equal(mails.length, before + 2, "a preview sends nothing");

    // a failed extra send must not make a delivered order look broken
    mailDown = true;
    assert.equal((await asAdmin("POST", `/orders/${o.orderId}/send`, {})).status, 502);
    mailDown = false;
    const after = await row(o);
    assert.equal(after.emailError, "");
    assert.equal(after.emailLog.at(-1).ok, false);
  } finally {
    globalThis.fetch = pdfFetch;
  }
});

await test("admin: delete a payment for good (typed confirmation), sold counts follow", async () => {
  const slugs = ["mail-case-1"];
  const o = (await request("POST", "/api/case-files/orders", { body: { ...buyer, slugs } })).body.data;
  await status(o, { payload: rzpPay((await row(o)).gatewayOrderId) });
  const before = (await CaseFile.findOne({ slug: slugs[0] }).lean()).salesCount;
  assert.equal((await request("DELETE", `/api/admin/case-files/orders/${o.orderId}`, { token: memberToken, body: { confirm: o.orderId } })).status, 403);
  assert.equal((await asAdmin("DELETE", `/orders/${o.orderId}`, {})).status, 400, "no confirmation");
  assert.equal((await asAdmin("DELETE", `/orders/${o.orderId}`, { confirm: "wrong" })).status, 400);
  assert.ok(await row(o));
  assert.equal((await asAdmin("DELETE", `/orders/${o.orderId}`, { confirm: o.orderId })).status, 200);
  assert.equal(await row(o), null, "gone from the database");
  assert.equal((await CaseFile.findOne({ slug: slugs[0] }).lean()).salesCount, before - 1);
  assert.equal((await asAdmin("DELETE", `/orders/${o.orderId}`, { confirm: o.orderId })).status, 404);

  const a = await startOn();
  const b = await startOn();
  assert.equal((await asAdmin("POST", "/orders/bulk-delete", { orderIds: [a.orderId, b.orderId] })).status, 400, "needs DELETE typed");
  const out = await asAdmin("POST", "/orders/bulk-delete", { orderIds: [a.orderId, b.orderId, "../x"], confirm: "DELETE" });
  assert.equal(out.body.data.deleted, 2);
  assert.equal(await row(a), null);
});

await test("admin: give a case away, free, and it is not counted as money", async () => {
  const c = await CaseFile.findOne({ slug: "mail-case-2" }).lean();
  const sold = c.salesCount;
  const before = mails.length;
  assert.equal((await asAdmin("POST", "/orders/gift", { name: "X", email: "bad", caseIds: [String(c._id)] })).status, 400);
  assert.equal((await asAdmin("POST", "/orders/gift", { name: "Priya Shah", email: "priya@example.com", caseIds: [] })).status, 400);
  const out = await asAdmin("POST", "/orders/gift", { name: "Priya Shah", email: "Priya@Example.com", caseIds: [String(c._id)], note: "Enjoy!" });
  assert.equal(out.status, 201, out.text);
  assert.equal(out.body.data.mail.ok, true);
  assert.equal(mails.length, before + 1);
  assert.ok(mails.at(-1).html.includes("Gift from Target Trek"));
  const order = await CaseOrder.findOne({ orderId: out.body.data.order.orderId }).lean();
  assert.deepEqual([order.status, order.amountPaise, order.gateway, order.mode, order.buyer.email], ["PAID", 0, "manual", "manual", "priya@example.com"]);
  assert.equal((await CaseFile.findById(c._id).lean()).salesCount, sold, "a gift is not a sale");
  const link = new URL((await asAdmin("GET", `/orders/${order.orderId}/link`)).body.data.url);
  const mine = { orderId: order.orderId, token: link.searchParams.get("token") };
  assert.equal((await status(mine)).body.data.status, "PAID");
  assert.equal((await asAdmin("GET", "/orders?kind=gift")).body.data.total, 1);
  assert.equal((await asAdmin("DELETE", `/orders/${order.orderId}`, { confirm: order.orderId })).status, 200);
  assert.equal((await CaseFile.findById(c._id).lean()).salesCount, sold, "deleting a gift changes no counts");
});

await test("admin: overview, customers, filters, CSV and mail health", async () => {
  const overview = await asAdmin("GET", "/overview");
  assert.equal(overview.status, 200, overview.text);
  assert.equal(overview.body.data.series.length, 30);
  assert.ok(overview.body.data.status.PAID >= 3);
  assert.ok(!overview.text.includes("accessNonce"));

  const people = await asAdmin("GET", "/customers?q=asha");
  assert.equal(people.status, 200, people.text);
  assert.equal(people.body.data.customers[0].email, "asha@example.com");
  assert.ok(people.body.data.customers[0].orders >= 3);

  assert.ok((await asAdmin("GET", "/orders?mail=sent")).body.data.total >= 3);
  assert.equal((await asAdmin("GET", "/orders?kind=live")).body.data.total, 0, "all test orders");
  const csv = await realFetch(`${BASE}/api/admin/case-files/orders/export.csv?status=PAID`, { headers: { authorization: `Bearer ${adminToken}` } });
  assert.equal(csv.status, 200);
  assert.match(csv.headers.get("content-type"), /text\/csv/);
  const text = await csv.text();
  assert.ok(text.includes("Order ID") && text.includes("asha@example.com"));
  assert.equal((await realFetch(`${BASE}/api/admin/case-files/orders/export.csv`)).status, 401);

  const mail = await asAdmin("GET", "/mail");
  assert.equal(mail.status, 200, mail.text);
  assert.equal(mail.body.data.provider, "resend");
  assert.equal(mail.body.data.siteUrl, "https://www.targettrek.in");

  const count = mails.length;
  assert.equal((await asAdmin("POST", "/mail/test", { to: "nope" })).status, 400);
  assert.equal((await asAdmin("POST", "/mail/test", { to: "me@example.com" })).status, 200);
  assert.match(mails.at(-1).subject, /^\[TEST\]/);
  assert.equal(mails.length, count + 1);
});

await test("admin: retry every stuck email at once", async () => {
  const o = await startOn();
  mailDown = true;
  await status(o, { payload: rzpPay((await row(o)).gatewayOrderId) });
  await settle();
  assert.ok(!(await row(o)).emailSentAt);
  assert.ok((await asAdmin("GET", "/mail")).body.data.stuck.some((s) => s.orderId === o.orderId));
  mailDown = false;
  const out = await asAdmin("POST", "/mail/retry-stuck");
  assert.equal(out.status, 200);
  assert.ok(out.body.data.sent >= 1);
  assert.ok((await row(o)).emailSentAt);
});


/* ====================================================================== storage, migration, mail log */
const fs = await import("node:fs");
const { Readable } = await import("node:stream");
const { PROVIDERS } = await import("../../services/kids/storage/index.js");
const { default: CaseFileLocation } = await import("../../models/caseFiles/CaseFileLocation.js");
const { default: CaseMailLog } = await import("../../models/caseFiles/CaseMailLog.js");

/* Google Cloud Storage, in memory. */
const gcsFiles = new Map();
PROVIDERS.gcs.config = () => ({ configured: true, missing: [], bucket: "fake-gcs" });
PROVIDERS.gcs.store = {
  headObject: async (k) => (gcsFiles.has(k) ? { key: k, size: gcsFiles.get(k).length } : null),
  uploadBuffer: async (k, b) => { gcsFiles.set(k, Buffer.from(b)); return b.length; },
  uploadFile: async (k, p) => { gcsFiles.set(k, await fs.promises.readFile(p)); },
  downloadToFile: async (k, p) => fs.promises.writeFile(p, gcsFiles.get(k)),
  getObjectBuffer: async (k) => { if (!gcsFiles.has(k)) throw new Error("NoSuchKey"); return gcsFiles.get(k); },
  getObjectStream: async (k) => { if (!gcsFiles.has(k)) throw Object.assign(new Error("NoSuchKey"), { name: "NoSuchKey" }); return Readable.from([gcsFiles.get(k)]); },
  createDownloadUrl: async (k) => ({ url: `https://gcs.fake/${k}`, expiresIn: 300 }),
  deleteObject: async (k) => { gcsFiles.delete(k); },
  createPostTarget: async ({ key }) => ({ key, url: "https://gcs.fake/upload", fields: { key }, method: "POST" }),
};

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(200, 7)]);
const withFakeFiles = async (fn) => {
  const before = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (String(url).startsWith("https://res.cloudinary.com/")) return new Response(PNG, { status: 200 });
    if (String(url) === "https://files.example.com/s.pdf") return new Response(Buffer.alloc(100, 0x25), { status: 200 });
    return before(url, init);
  };
  try { return await fn(); } finally { globalThis.fetch = before; }
};

await test("the mail after payment carries the PDFs, and the mail log records it", async () => {
  await withFakeFiles(async () => {
    const key = "case-files/pdf/auto-1.pdf";
    bucket.set(key, 2048);
    const made = await asAdmin("POST", "", { title: "Auto Attach", story: ["x"], pricePaise: 39900, status: "published", files: [{ kind: "case", source: "upload", key, fileName: "a.pdf" }, { kind: "solution", source: "link", url: "https://files.example.com/s.pdf" }] });
    assert.equal(made.status, 201, made.text);
    const o = (await request("POST", "/api/case-files/orders", { body: { ...buyer, slugs: [made.body.data.slug] } })).body.data;
    await status(o, { payload: rzpPay((await row(o)).gatewayOrderId) });
    assert.ok(await waitFor(async () => (await row(o)).emailSentAt));
    const mail = mails.at(-1);
    assert.equal(mail.attachments?.length, 2, "the case file and the hints & solution are attached with no admin action");
    const log = await CaseMailLog.findOne({ orderId: o.orderId }).lean();
    assert.equal(log.status, "sent");
    assert.equal(log.kind, "auto");
    assert.equal(log.attached.length, 2);
    assert.equal(log.attempts.at(-1).ok, true);
  });
});

await test("mail log: a failed email shows why, and can be retried through another service", async () => {
  const o = await (async () => {
    const out = (await request("POST", "/api/case-files/orders", { body: { ...buyer, slugs: ["auto-attach"] } })).body.data;
    return out;
  })();
  // the admin picks Amazon SES (which is down in this test) with no failover
  assert.equal((await asAdmin("PUT", "/mail/settings", { provider: "mailtrap" })).status, 400, "a service without keys can't be chosen");
  assert.equal((await asAdmin("PUT", "/mail/settings", { provider: "ses", fallback: false })).status, 200);
  assert.equal((await asAdmin("GET", "/mail/settings")).body.data.effective.provider, "ses");
  await withFakeFiles(async () => {
    await status(o, { payload: rzpPay((await row(o)).gatewayOrderId) });
    assert.ok(await waitFor(async () => (await CaseMailLog.findOne({ orderId: o.orderId, status: { $in: ["retrying", "failed"] } }))));
  });
  const failedMail = await CaseMailLog.findOne({ orderId: o.orderId }).lean();
  assert.equal(failedMail.status, "retrying", "an automatic mail will be tried again by itself");
  assert.ok(failedMail.nextTryAt);
  assert.equal(failedMail.attempts[0].provider, "ses");
  assert.ok(failedMail.error);
  assert.ok(!(await row(o)).emailSentAt);

  const list = (await asAdmin("GET", "/mail/log?status=retrying")).body.data;
  assert.ok(list.mails.some((m) => m.orderId === o.orderId));
  assert.ok(list.counts.retrying >= 1);

  // retry through Resend
  assert.equal((await asAdmin("POST", `/mail/log/${failedMail._id}/retry`, { provider: "mailtrap" })).status, 400);
  await withFakeFiles(async () => {
    const before = mails.length;
    const retried = await asAdmin("POST", `/mail/log/${failedMail._id}/retry`, { provider: "resend", attachFiles: true });
    assert.equal(retried.status, 200, retried.text);
    assert.equal(retried.body.data.provider, "resend");
    assert.equal(mails.length, before + 1);
    assert.equal(mails.at(-1).attachments.length, 2);
  });
  assert.ok((await row(o)).emailSentAt);
  const newest = await CaseMailLog.findOne({ orderId: o.orderId, kind: "retry" }).lean();
  assert.equal(newest.status, "sent");
  assert.equal(newest.provider, "resend");

  // with failover on, SES failing means Resend sends it
  await asAdmin("PUT", "/mail/settings", { provider: "ses", fallback: true });
  const before = mails.length;
  assert.equal((await asAdmin("POST", "/mail/test", { to: "me@example.com" })).status, 200);
  assert.equal(mails.length, before + 1);
  assert.equal((await CaseMailLog.findOne({ kind: "test" }).sort({ createdAt: -1 }).lean()).attempts.map((a) => a.provider).join(), "ses,ses,ses,resend");
  await asAdmin("PUT", "/mail/settings", { provider: "" });
  assert.equal((await asAdmin("GET", "/mail/settings")).body.data.effective.source, "server");
});

await test("mail log: delete hides an email, restore brings it back, delete permanently needs typing DELETE", async () => {
  const one = await CaseMailLog.findOne({ kind: "test" }).sort({ createdAt: -1 });
  assert.equal((await asAdmin("DELETE", `/mail/log/${one._id}`)).status, 200);
  assert.ok(!(await asAdmin("GET", "/mail/log")).body.data.mails.some((m) => m.id === String(one._id)));
  const bin = (await asAdmin("GET", "/mail/log?trash=1")).body.data;
  assert.ok(bin.mails.some((m) => m.id === String(one._id)) && bin.trashed >= 1);
  assert.equal((await asAdmin("POST", `/mail/log/${one._id}/restore`)).status, 200);
  assert.ok((await asAdmin("GET", "/mail/log")).body.data.mails.some((m) => m.id === String(one._id)));
  assert.equal((await asAdmin("DELETE", `/mail/log/${one._id}?permanent=1`, {})).status, 400, "no confirmation");
  assert.ok(await CaseMailLog.exists({ _id: one._id }));
  assert.equal((await asAdmin("DELETE", `/mail/log/${one._id}?permanent=1`, { confirm: "DELETE" })).status, 200);
  assert.ok(!(await CaseMailLog.exists({ _id: one._id })), "gone for good");
  const others = (await CaseMailLog.find().limit(2).lean()).map((m) => String(m._id));
  assert.equal((await asAdmin("POST", "/mail/log/bulk", { action: "purge", ids: others })).status, 400);
  assert.equal((await asAdmin("POST", "/mail/log/bulk", { action: "purge", ids: others, confirm: "DELETE" })).body.data.purge, 2);
});

await test("storage: new uploads follow the admin's choice (after a test file works)", async () => {
  const overview = (await asAdmin("GET", "/storage")).body.data;
  assert.equal(overview.picturesGoTo, "cloudinary");
  assert.equal(overview.pdfsGoTo, "aws");
  assert.equal(overview.options.find((o) => o.id === "gcs").configured, true);
  assert.equal((await asAdmin("PUT", "/storage", { provider: "nonsense" })).status, 400);
  assert.equal((await asAdmin("PUT", "/storage", { provider: "gcs" })).status, 200);
  const target = await asAdmin("POST", "/uploads/pdf", { filename: "G Case.pdf", size: 5000, contentType: "application/pdf" });
  assert.equal(target.status, 201, target.text);
  assert.equal(target.body.data.url, "https://gcs.fake/upload");
  assert.equal((await CaseFileLocation.findById(target.body.data.key).lean()).provider, "gcs", "the file's place is recorded");
  const form = new FormData();
  form.append("image", new Blob([PNG], { type: "image/png" }), "a.png");
  const sent = await realFetch(`${BASE}/api/admin/case-files/uploads/image`, { method: "POST", headers: { authorization: `Bearer ${adminToken}` }, body: form });
  const url = (await sent.json()).data.url;
  assert.match(url, /\/api\/case-files\/media\/[a-f0-9-]{36}\.png$/, "a picture in a bucket is served by this server");
  const served = await realFetch(`${BASE}/api/case-files/media/${url.split("/").pop()}`);
  assert.equal(served.status, 200);
  assert.equal(served.headers.get("content-type"), "image/png");
  assert.match(served.headers.get("cache-control"), /immutable/);
  assert.equal((await realFetch(`${BASE}/api/case-files/media/not-a-picture.png`)).status, 404);
  await asAdmin("PUT", "/storage", { provider: "aws" }).catch(() => {});
  await CaseFileSettings.updateOne({ key: "main" }, { $unset: { "storage.provider": "" } });
});

await test("storage: move a case's files AWS -> Google, then undo; downloads, emails and pictures follow", async () => {
  await withFakeFiles(async () => {
    const key = "case-files/pdf/move-1.pdf";
    bucket.set(key, 3000);
    const made = await asAdmin("POST", "", { title: "Move Me", story: ["x"], pricePaise: 39900, status: "published", images: [{ url: "https://res.cloudinary.com/test/image/upload/v1/case-files/pic.png", alt: "" }], files: [{ kind: "case", source: "upload", key, fileName: "m.pdf" }, { kind: "solution", source: "link", url: "https://files.example.com/s.pdf" }] });
    assert.equal(made.status, 201, made.text);
    const c = made.body.data;
    const o = (await request("POST", "/api/case-files/orders", { body: { ...buyer, slugs: [c.slug] } })).body.data;
    await status(o, { payload: rzpPay((await row(o)).gatewayOrderId) });
    const fileId = c.files.find((f) => f.kind === "case")._id;
    assert.doesNotMatch((await download(o, fileId)).body.data.url, /gcs\.fake/);

    // a plan changes nothing
    assert.equal((await asAdmin("POST", "/storage/moves/plan", { from: "gcs", to: "gcs" })).status, 400, "same place");
    const plan = await asAdmin("POST", "/storage/moves/plan", { from: "any", to: "gcs", caseIds: [c._id] });
    assert.equal(plan.status, 201, plan.text);
    assert.deepEqual(plan.body.data.items.map((i) => `${i.asset}:${i.from}`).sort(), ["image:cloudinary", "pdf:aws"]);
    assert.equal(await CaseFileLocation.findById(key), null, "planning moved nothing");

    assert.equal((await asAdmin("POST", `/storage/moves/${plan.body.data.id}/start`)).status, 200);
    assert.ok(await waitFor(async () => (await asAdmin("GET", `/storage/moves/${plan.body.data.id}`)).body.data.state !== "running"));
    const done = (await asAdmin("GET", `/storage/moves/${plan.body.data.id}`)).body.data;
    assert.equal(done.state, "done", JSON.stringify(done.items));
    assert.equal(done.done, 2);

    assert.equal((await CaseFileLocation.findById(key).lean()).provider, "gcs");
    assert.equal(gcsFiles.get(key).length, 3000, "an exact copy");
    assert.ok(bucket.has(key), "the original stays, so older servers keep working");
    const after = await CaseFile.findById(c._id).lean();
    assert.equal(after.files[0].key, key, "the key never changes");
    assert.match(after.images[0].url, /\/api\/case-files\/media\//, "the picture now points at this server");
    assert.equal((await realFetch(after.images[0].url.replace(/^https:\/\/[^/]+/, BASE))).status, 200);

    assert.equal((await download(o, fileId)).body.data.url, `https://gcs.fake/${key}`, "the download button follows the file");
    const before = mails.length;
    assert.equal((await asAdmin("POST", `/orders/${o.orderId}/send`, { attachFiles: true })).status, 200);
    assert.equal(mails.at(-1).attachments.length, 2, "the email reads the PDF from Google");
    assert.equal(mails.length, before + 1);

    // run again: nothing is left to move
    assert.equal((await asAdmin("POST", "/storage/moves/plan", { from: "any", to: "gcs", caseIds: [c._id] })).body.data.items.length, 0);

    const undone = await asAdmin("POST", `/storage/moves/${plan.body.data.id}/undo`);
    assert.equal(undone.status, 200, undone.text);
    assert.equal(undone.body.data.state, "rolled_back");
    assert.equal(await CaseFileLocation.findById(key), null, "back in AWS");
    assert.doesNotMatch((await download(o, fileId)).body.data.url, /gcs\.fake/);
    assert.match((await CaseFile.findById(c._id).lean()).images[0].url, /^https:\/\/res\.cloudinary\.com\//, "the picture's old address is back");
  });
});

await test("storage: a file that can't be copied is reported, nothing is re-pointed, and a re-run finishes the job", async () => {
  await withFakeFiles(async () => {
    const key = "case-files/pdf/move-2.pdf";
    const made = await asAdmin("POST", "", { title: "Move Two", story: ["x"], files: [{ kind: "case", source: "link", url: "https://files.example.com/s.pdf" }] });
    bucket.set(key, 500);
    const c = (await asAdmin("PUT", `/${made.body.data._id}`, { title: "Move Two", story: ["x"], files: [{ kind: "case", source: "upload", key, fileName: "x.pdf" }] })).body.data;
    const plan = (await asAdmin("POST", "/storage/moves/plan", { from: "aws", to: "gcs", caseIds: [c._id] })).body.data;
    bucket.delete(key); // vanishes before the move
    await asAdmin("POST", `/storage/moves/${plan.id}/start`);
    assert.ok(await waitFor(async () => (await asAdmin("GET", `/storage/moves/${plan.id}`)).body.data.state !== "running"));
    const failedJob = (await asAdmin("GET", `/storage/moves/${plan.id}`)).body.data;
    assert.equal(failedJob.state, "failed");
    assert.match(failedJob.items[0].error, /missing/);
    assert.equal(await CaseFileLocation.findById(key), null, "still read from where it was");
    bucket.set(key, 500);
    await asAdmin("POST", `/storage/moves/${plan.id}/start`);
    assert.ok(await waitFor(async () => (await asAdmin("GET", `/storage/moves/${plan.id}`)).body.data.state === "done"));
    assert.equal((await CaseFileLocation.findById(key).lean()).provider, "gcs");
    await CaseFileLocation.deleteMany({});
  });
});

server.close();
await mongoose.disconnect();
await mongod.stop();
redisServer.close();
console.log(failed ? `\n${failed} failed` : "\nAll Case Files tests passed");
process.exit(failed ? 1 : 0);
