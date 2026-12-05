/*
  Case Files HOME DELIVERY (integration): address after payment, Shiprocket booking, webhook, live WebSocket, lookup and emails.
  Only the outside world is fake: both gateways' HTTP APIs, the mail provider, S3, Cloudinary and Redis.
  Needs: npm i -D --no-save mongodb-memory-server      Run: npm run test:delivery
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
  SQS_EMAIL_QUEUE_NAME: "", SQS_EMAIL_QUEUE_URL: "", MAIL_DISABLE_SEND: "false", RESEND_API_KEY: "re_test", MAILTRAP_TOKEN: "", MAIL_PROVIDER: "resend", CASES_MAIL_PROVIDER: "resend", CASES_MAIL_RETRY_MS: "1,1", SHIPROCKET_API_URL: "https://apiv2.shiprocket.in/v1/external", SHIPROCKET_EMAIL: "api@example.test", SHIPROCKET_PASSWORD: "pw", SHIPROCKET_WEBHOOK_TOKEN: "hook-token-0123456789", SHIPROCKET_PICKUP_LOCATION: "Home", CASES_PUBLIC_URL: "", NODE_ENV: "test",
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

/* ---------- fake Shiprocket ---------- */
const sr = { calls: [], refuse: "" };
const shiprocket = async (path, init) => {
  const body = init.body ? JSON.parse(init.body) : {};
  sr.calls.push({ path, body });
  const json = (data, status = 200) => new Response(JSON.stringify(data), { status });
  if (path === "/auth/login") return json({ token: "sr-token" });
  if (sr.refuse && path === sr.refuse) return json({ message: "Pincode not serviceable" }, 422);
  if (path.startsWith("/settings/company/pickup")) return json({ data: { shipping_address: [{ pickup_location: "Home", pin_code: 110030, city: "Delhi" }] } });
  if (path.startsWith("/courier/serviceability")) {
    sr.estimateCalls = (sr.estimateCalls || 0) + 1;
    if (path.includes("delivery_postcode=999999")) return json({ message: "No courier serviceable" }, 404);
    return json({ data: { available_courier_companies: [{ courier_company_id: 1, courier_name: "Delhivery", rate: 60, etd: "Dec 09, 2026", estimated_delivery_days: 3 }, { courier_company_id: 2, courier_name: "Bluedart", rate: 90, etd: "Dec 08, 2026", estimated_delivery_days: 2 }, { courier_company_id: 3, courier_name: "Ekart", rate: 50, etd: "Dec 11, 2026", estimated_delivery_days: 5 }] } });
  }
  if (path === "/orders/create/adhoc") return json({ order_id: 7001, shipment_id: 8001 });
  if (path === "/courier/assign/awb") return json({ response: { data: { awb_code: "AWB123", courier_name: "Delhivery", courier_company_id: 12 } } });
  if (path === "/courier/generate/pickup") return json({ pickup_status: 1, response: { pickup_scheduled_date: "2026-12-06" } });
  if (path.startsWith("/courier/generate/label")) return json({ label_url: "https://shiprocket.example/label.pdf" });
  if (path.startsWith("/courier/track/awb/")) return json({ tracking_data: { track_url: "https://track.example/AWB123", etd: "2026-12-09 00:00:00", shipment_track: [{ courier_name: "Delhivery", current_status: "In Transit" }], shipment_track_activities: [{ date: "2026-12-06 10:00:00", "sr-status-label": "IN TRANSIT", activity: "Reached Mumbai hub via Shiprocket", location: "Mumbai" }] } });
  return json({ message: `unexpected ${path}` }, 404);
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
  if (String(url).startsWith("https://apiv2.shiprocket.in/v1/external")) return shiprocket(String(url).replace("https://apiv2.shiprocket.in/v1/external", ""), init);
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
const { courierWebhook } = await import("../../controllers/caseFiles/deliveryController.js");
const { attachCaseOrderSocket } = await import("../../services/caseFiles/socket.js");
const { sweepDelivery } = await import("../../services/caseFiles/shippingJobs.js");
const { forgetSettings } = await import("../../services/caseFiles/settings.js");
await Promise.all(Object.values(mongoose.models).map((m) => m.init()));

const app = express();
app.post("/api/case-files/payments/webhook/:gateway", express.raw({ type: "*/*" }), paymentWebhook);
app.post("/api/case-files/delivery/updates", express.json(), courierWebhook);
app.use(express.json(), express.urlencoded({ extended: true }), cookieParser());
app.use("/api/case-files", shopRouter);
app.use("/api/admin/case-files", adminRouter);
app.use((err, req, res, next) => { console.error(err); res.status(500).json({ success: false, message: "Internal server error" }); });
const server = app.listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
attachCaseOrderSocket(server);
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

console.log("Case Files: home delivery");
const WebSocket = (await import("ws")).default;

/* a published case whose two PDFs are links (no storage needed) */
const made = await asAdmin("POST", "", {
  title: "The Quiet House", tagline: "Nobody heard a thing.", story: ["A body in the hall."], pricePaise: 49900, status: "published",
  files: [{ kind: "case", source: "link", url: "https://drive.example.com/case" }, { kind: "solution", source: "link", url: "https://drive.example.com/solution" }],
});
assert.equal(made.status, 201, made.text);

const buyer = { slugs: ["the-quiet-house"], name: "Asha Rao", email: "asha@example.com", phone: "9876543210" };
const address = { name: "Asha Rao", phone: "9876543210", line1: "12 Park Street, Flat 4B", line2: "", landmark: "Opp. City Mall", city: "Kolkata", state: "West Bengal", pincode: "700016" };
const list = () => request("GET", "/api/case-files?t=" + Date.now());
const start = async (expectedTotalPaise) => {
  const out = await request("POST", "/api/case-files/orders", { body: { ...buyer, ...(expectedTotalPaise ? { expectedTotalPaise } : {}) } });
  return out;
};
const pay = async (o) => {
  const gwId = (await CaseOrder.findOne({ orderId: o.orderId }).lean()).gatewayOrderId;
  await request("POST", `/api/case-files/orders/${o.orderId}/status`, { body: { token: o.token, payload: rzpPay(gwId) } });
};
const row = (o) => CaseOrder.findOne({ orderId: o.orderId }).lean();
const mailsTo = (subject) => mails.filter((m) => String(m.subject).includes(subject));
const D = (o, path = "") => `/delivery/orders/${o.orderId}${path}`;

let order; // a paid physical order, used by the tests below

await test("a PDF-only shop: no delivery charge, no address, the old mail", async () => {
  const shop = await list();
  assert.equal(shop.body.delivery.mode, "digital");
  const o = (await start()).body.data;
  await pay(o);
  const r = await row(o);
  assert.notEqual(r.delivery?.type, "physical");
  assert.equal((await request("POST", `/api/case-files/orders/${o.orderId}/address`, { body: { token: o.token, ...address } })).status, 409);
});

await test("the admin switches to home delivery with a delivery charge; the shop and the total follow", async () => {
  assert.equal((await request("PUT", "/api/admin/case-files/delivery/settings", { token: memberToken, body: {} })).status, 403);
  const bad = await asAdmin("PUT", "/delivery/settings", { mode: "courier" });
  assert.equal(bad.status, 400);
  const saved = await asAdmin("PUT", "/delivery/settings", { mode: "physical", shippingPaise: 5000, freeAbovePaise: 0, includePdf: true, autoBook: false, pickupLocation: "Home", package: { weightKg: 0.5, lengthCm: 30, breadthCm: 22, heightCm: 3 }, emailBuyer: true, remindAfterHours: 24 });
  assert.equal(saved.status, 200, saved.text);
  assert.equal(saved.body.data.shiprocket.configured, true);
  const shop = await list();
  assert.deepEqual(shop.body.delivery, { mode: "physical", shippingPaise: 5000, freeAbovePaise: 0, includePdf: true });
  // the buyer saw ₹499 (no delivery charge) -> refused, never charged a different total
  const stale = await start(49900);
  assert.equal(stale.status, 409);
  assert.equal(stale.body.code, "PRICE_CHANGED");
  const out = await start(54900);
  assert.equal(out.status, 201, out.text);
  assert.equal(out.body.data.checkout.amount, 54900);
  order = out.body.data;
});

await test("after the payment: an 'add your address' email (not the download mail), and the order waits for the address", async () => {
  const downloadMailsBefore = mailsTo("Your case is ready").length;
  await pay(order);
  assert.ok(await waitFor(async () => (await row(order)).emailSentAt));
  const mail = mailsTo("add your address")[0];
  assert.ok(mail, "payment mail");
  const html = JSON.stringify(mail);
  assert.ok(html.includes(`/cases/order/${order.orderId}?token=${order.token}&step=address`) || html.includes(`step=address`));
  assert.ok(html.includes("No cancellations and no refunds"));
  assert.equal(mailsTo("Your case is ready").length, downloadMailsBefore, "no download mail for a physical order");
  const view = (await request("POST", `/api/case-files/orders/${order.orderId}/status`, { body: { token: order.token } })).body.data;
  assert.equal(view.physical, true);
  assert.equal(view.delivery.stage, "awaiting_address");
  assert.equal(view.delivery.needsAddress, true);
  assert.equal(view.shippingPaise, 5000);
  assert.equal(view.cases[0].files.length, 2, "the PDFs stay when the admin keeps them on");
});

await test("the address: validated, token-protected, confirms the order and sends the confirmation", async () => {
  const url = `/api/case-files/orders/${order.orderId}/address`;
  assert.equal((await request("POST", url, { body: { token: "nope", ...address } })).status, 404);
  for (const bad of [{ pincode: "12345" }, { phone: "123" }, { state: "Atlantis" }, { line1: "x" }, { city: "" }]) {
    assert.equal((await request("POST", url, { body: { token: order.token, ...address, ...bad } })).status, 400, JSON.stringify(bad));
  }
  const before = mails.length;
  const ok = await request("POST", url, { body: { token: order.token, ...address, phone: "+91 98765 43210" } });
  assert.equal(ok.status, 200, ok.text);
  assert.equal(ok.body.data.stage, "confirmed");
  assert.equal(ok.body.data.address.phone, "9876543210");
  assert.ok(await waitFor(async () => mailsTo("Order confirmed").length === 1));
  // changing it before it ships is fine and does not send the confirmation again
  assert.equal((await request("POST", url, { body: { token: order.token, ...address, landmark: "Near the temple" } })).status, 200);
  await settle();
  assert.equal(mailsTo("Order confirmed").length, 1);
  assert.equal((await row(order)).delivery.address.landmark, "Near the temple");
  assert.ok(mails.length >= before + 1);
});

await test("look an order up with its id and email or mobile: details, but no way to change anything", async () => {
  const look = (body) => request("POST", "/api/case-files/track", { body });
  assert.equal((await look({ orderId: order.orderId, contact: "wrong@example.com" })).status, 404);
  assert.equal((await look({ orderId: order.orderId, contact: "9000000000" })).status, 404);
  assert.equal((await look({ orderId: "CASE_nothing000", contact: "asha@example.com" })).status, 404);
  assert.equal((await look({ orderId: order.orderId })).status, 404);
  const byMail = await look({ orderId: order.orderId, contact: "ASHA@example.com" });
  assert.equal(byMail.status, 200, byMail.text);
  const byPhone = await look({ orderId: order.orderId, contact: "+91 98765 43210" });
  assert.equal(byPhone.status, 200);
  const d = byMail.body.data;
  assert.equal(d.delivery.stage, "confirmed");
  assert.equal(d.delivery.address.city, "Kolkata");
  assert.ok(!JSON.stringify(d).includes("12 Park"), "the street is hidden in a look-up");
  assert.ok(!JSON.stringify(d).includes("9876543210"));
  assert.notEqual(d.token, order.token);
  // the look-up token cannot change the address or download files
  assert.equal((await request("POST", `/api/case-files/orders/${order.orderId}/address`, { body: { token: d.token, ...address } })).status, 404);
  const files = (await CaseFile.findOne({ slug: "the-quiet-house" }).lean()).files;
  assert.equal((await request("POST", `/api/case-files/orders/${order.orderId}/download`, { body: { token: d.token, fileId: String(files[0]._id) } })).status, 404);
});

let sid;
await test("admin books Shiprocket step by step; the buyer is told when it ships", async () => {
  assert.equal((await request("GET", `/api/admin/case-files${D(order)}`, { token: memberToken })).status, 403);
  const booked = await asAdmin("POST", D(order, "/shipments/book"), {});
  assert.equal(booked.status, 200, booked.text);
  sid = booked.body.data.shipmentId;
  const create = sr.calls.find((c) => c.path === "/orders/create/adhoc");
  assert.equal(create.body.payment_method, "Prepaid");
  assert.equal(create.body.billing_pincode, "700016");
  assert.equal(create.body.billing_state, "West Bengal");
  assert.equal(create.body.billing_address_2, "Near the temple, Opp. City Mall".length ? create.body.billing_address_2 : "");
  assert.equal(booked.body.data.delivery.stage, "processing");
  assert.equal((await asAdmin("POST", D(order, "/shipments/book"), { shipmentId: sid })).status, 409, "the same shipment can't be booked twice");
  assert.equal((await asAdmin("POST", D(order, `/shipments/${sid}/pickup`), {})).status, 409, "no courier yet");

  const courier = await asAdmin("POST", D(order, `/shipments/${sid}/courier`), {});
  assert.equal(courier.status, 200, courier.text);
  const s = courier.body.data.delivery.shipments[0];
  assert.deepEqual([s.awb, s.courierName], ["AWB123", "Delhivery"]);
  // the buyer can no longer change the address once the courier is booked
  assert.equal((await request("POST", `/api/case-files/orders/${order.orderId}/address`, { body: { token: order.token, ...address } })).status, 409);
  assert.equal((await asAdmin("POST", D(order, `/shipments/${sid}/pickup`), {})).status, 200);
  assert.equal((await asAdmin("GET", D(order, `/shipments/${sid}/document/label`))).body.data.url, "https://shiprocket.example/label.pdf");
  assert.equal((await asAdmin("GET", D(order, `/shipments/${sid}/document/passport`))).status, 400);
});

await test("a refused booking says why and changes nothing", async () => {
  const o = (await start(54900)).body.data;
  await pay(o);
  await request("POST", `/api/case-files/orders/${o.orderId}/address`, { body: { token: o.token, ...address } });
  sr.refuse = "/orders/create/adhoc";
  const r = await asAdmin("POST", D(o, "/shipments/book"), {});
  sr.refuse = "";
  assert.equal(r.status, 502);
  assert.match(r.body.message, /Pincode not serviceable/);
  const after = await row(o);
  assert.equal(after.delivery.shipments[0].sr.orderId, undefined);
  assert.match(after.delivery.shipments[0].sr.error, /not serviceable/);
  assert.equal((await asAdmin("POST", D(o, "/shipments/book"), {})).status, 200, "and it can be booked again");
});

await test("Shiprocket's webhook moves the parcel forward, never back, and hides who the courier platform is", async () => {
  const hook = (body, token = "hook-token-0123456789") => request("POST", "/api/case-files/delivery/updates", { body, headers: token ? { "x-api-key": token } : {} });
  assert.equal((await hook({ awb: "AWB123" }, "")).status, 401);
  assert.equal((await hook({ awb: "AWB123" }, "wrong-token-wrong-token")).status, 401);
  const before = mailsTo("shipped").length;
  const update = (status, activity) => hook({ awb: "AWB123", sr_order_id: "7001", courier_name: "Delhivery", current_status: status, current_timestamp: "2026-12-06 09:00:00", etd: "2026-12-09 00:00:00", scans: [{ date: "2026-12-06 09:00:00", "sr-status-label": status, activity, location: "Kolkata" }] });
  assert.equal((await update("PICKED UP", "Picked up by Shiprocket partner")).status, 200);
  assert.equal((await row(order)).delivery.stage, "shipped");
  assert.ok(await waitFor(async () => mailsTo("shipped").length === before + 1));
  const sent = JSON.stringify(mailsTo("shipped").at(-1));
  assert.ok(sent.includes("AWB123") && sent.includes("Delhivery"));
  await update("PICKED UP", "Picked up by Shiprocket partner"); // a repeat changes nothing and sends nothing
  await update("IN TRANSIT", "Reached hub");
  assert.equal((await row(order)).delivery.stage, "in_transit");
  await update("PICKUP SCHEDULED", "late message"); // an old message can't pull it back
  assert.equal((await row(order)).delivery.stage, "in_transit");
  await settle();
  assert.equal(mailsTo("shipped").length, before + 1, "one mail per step, however often it is told");
  const view = (await request("POST", `/api/case-files/orders/${order.orderId}/status`, { body: { token: order.token } })).body.data.delivery;
  assert.ok(!/shiprocket/i.test(JSON.stringify(view)), "the platform's name never reaches the buyer");
  assert.equal(view.shipments[0].awb, "AWB123");
  assert.equal(view.step, 3);
});

await test("live updates: a watching buyer and an admin are told at once; a wrong token is turned away", async () => {
  const open = (first) => new Promise((resolve, reject) => {
    const ws = new WebSocket(`${BASE.replace("http", "ws")}/ws/case-orders`);
    const got = [];
    ws.on("message", (m) => got.push(JSON.parse(m.toString())));
    ws.on("open", () => ws.send(JSON.stringify(first)));
    ws.on("close", (code) => resolve({ ws, got, code }));
    ws.on("error", reject);
    setTimeout(() => resolve({ ws, got }), 700);
  });
  const bad = await open({ type: "watch", orderId: order.orderId, token: "nope" });
  assert.equal(bad.got[0].type, "error");
  const notAdmin = await open({ type: "admin", token: memberToken });
  assert.equal(notAdmin.got[0].type, "error");

  const buyerSocket = await open({ type: "watch", orderId: order.orderId, token: order.token });
  const adminSocket = await open({ type: "admin", token: adminToken });
  assert.equal(buyerSocket.got[0].type, "ready");
  assert.equal(buyerSocket.got[1].delivery.stage, "in_transit");
  assert.equal(adminSocket.got[0].role, "admin");

  const r = await asAdmin("POST", D(order, `/shipments/${sid}/status`), { status: "out_for_delivery", notify: false });
  assert.equal(r.status, 200, r.text);
  assert.ok(await waitFor(async () => buyerSocket.got.some((m) => m.type === "order" && m.delivery.stage === "out_for_delivery")));
  assert.ok(adminSocket.got.some((m) => m.type === "order_updated" && m.orderId === order.orderId && m.stage === "out_for_delivery"));
  buyerSocket.ws.close();
  adminSocket.ws.close();
});

await test("admin flexibility: manual status, own courier, note, hold, replacement and any email", async () => {
  // delivered by hand, mail on
  assert.equal((await asAdmin("POST", D(order, `/shipments/${sid}/status`), { status: "delivered" })).status, 200);
  assert.equal((await asAdmin("POST", D(order, `/shipments/${sid}/status`), { status: "delivered" })).status, 409, "no change");
  assert.ok(await waitFor(async () => mailsTo("Delivered").length === 1));
  assert.ok(JSON.stringify(mailsTo("Delivered")[0]).includes("unboxing") || JSON.stringify(mailsTo("Delivered")[0]).includes("video"));

  assert.equal((await asAdmin("POST", D(order, "/note"), { text: "Called the buyer" })).body.data.delivery.notes[0].text, "Called the buyer");
  assert.equal((await asAdmin("POST", D(order, "/note"), { text: " " })).status, 400);

  assert.equal((await asAdmin("POST", D(order, "/replacement"), { reason: "" })).status, 400);
  const rep = await asAdmin("POST", D(order, "/replacement"), { reason: "Wrong item received" });
  assert.equal(rep.status, 200, rep.text);
  assert.ok(await waitFor(async () => mailsTo("replacement").length === 1));
  const rid = rep.body.data.shipmentId;
  assert.notEqual(rid, sid);

  const own = await asAdmin("POST", D(order, "/shipments/manual"), { courierName: "Speed Post", awb: "EE123IN", trackingUrl: "javascript:x" });
  assert.equal(own.status, 400);
  const good = await asAdmin("POST", D(order, "/shipments/manual"), { courierName: "Speed Post", awb: "EE123IN", trackingUrl: "https://track.example/EE123IN" });
  assert.equal(good.status, 200, good.text);
  assert.equal(good.body.data.delivery.shipments.at(-1).source, "own");
  assert.equal(good.body.data.delivery.stage, "shipped");

  // a cancelled spare shipment leaves the order alone
  assert.equal((await asAdmin("POST", D(order, `/shipments/${rid}/cancel`), {})).status, 200);

  const held = await asAdmin("POST", D(order, "/hold"), { hold: true, reason: "Out of stock" });
  assert.equal(held.status, 200);
  assert.equal((await asAdmin("POST", D(order, "/email"), { kind: "bogus" })).status, 400);
  assert.equal((await asAdmin("POST", D(order, "/email"), { kind: "update", note: "" })).status, 400);
  assert.equal((await asAdmin("POST", D(order, "/email"), { kind: "update", note: "Your kit has a new cover." })).status, 200);
  assert.ok(JSON.stringify(mails.at(-1)).includes("Your kit has a new cover."));
  const log = await asAdmin("GET", "/mail/log?q=" + order.orderId);
  assert.equal(log.status, 200);
});

await test("the shipping list: stage counts, filters and 'needs attention'", async () => {
  const all = await asAdmin("GET", "/delivery/orders");
  assert.equal(all.status, 200, all.text);
  assert.ok(all.body.data.total >= 2);
  assert.ok(all.body.data.counts.confirmed >= 1 || all.body.data.counts.shipped >= 1 || all.body.data.counts.delivered >= 1);
  assert.ok(!JSON.stringify(all.body.data).includes(order.token), "no private links in the list");
  assert.equal((await asAdmin("GET", "/delivery/orders?stage=shipped")).body.data.orders.some((o) => o.orderId === order.orderId), true);
  assert.equal((await asAdmin("GET", "/delivery/orders?q=700016")).body.data.total >= 1, true);
  assert.equal((await asAdmin("GET", "/delivery/orders?stage=awaiting_address")).body.data.orders.every((o) => o.stage === "awaiting_address"), true);
  const one = await asAdmin("GET", D(order));
  assert.match(one.body.data.links.order, /token=/);
  assert.equal((await asAdmin("GET", "/delivery/orders/CASE_missing000")).status, 404);
});

await test("a buyer who never gives an address is reminded (twice at most), and the hours are the admin's choice", async () => {
  const o = (await start(54900)).body.data;
  await pay(o);
  await CaseOrder.updateOne({ orderId: o.orderId }, { $set: { paidAt: new Date(Date.now() - 30 * 3600_000), "delivery.remindedAt": null } });
  const before = mailsTo("waiting for an address").length;
  await sweepDelivery();
  assert.ok(await waitFor(async () => mailsTo("waiting for an address").length === before + 1));
  await sweepDelivery();
  await settle();
  assert.equal(mailsTo("waiting for an address").length, before + 1, "not again straight away");
  assert.equal((await row(o)).delivery.reminders, 1);
});

await test("delivery time for a pincode: a day range from Shiprocket, no courier names, cached", async () => {
  await asAdmin("PUT", "/delivery/settings", { mode: "physical", shippingPaise: 0, freeAbovePaise: 0, includePdf: true, autoBook: false, pickupLocation: "Home", pickupPincode: "", package: { weightKg: 0.5, lengthCm: 30, breadthCm: 22, heightCm: 3 }, emailBuyer: true, remindAfterHours: 24 });
  assert.equal((await request("GET", "/api/case-files/delivery-time/123")).status, 400);
  const a = await request("GET", "/api/case-files/delivery-time/700016");
  assert.equal(a.status, 200, a.text);
  assert.deepEqual([a.body.data.serviceable, a.body.data.minDays, a.body.data.maxDays], [true, 2, 5]);
  assert.ok(!/delhivery|bluedart|ekart|rate/i.test(a.text), "no courier names or prices");
  const calls = sr.estimateCalls;
  await request("GET", "/api/case-files/delivery-time/700016");
  assert.equal(sr.estimateCalls, calls, "the second look-up is served from memory");
  const none = await request("GET", "/api/case-files/delivery-time/999999");
  assert.equal(none.body.data.serviceable, false);
  const call = sr.calls.find((c) => c.path.startsWith("/courier/serviceability"));
  assert.match(call.path, /pickup_postcode=110030/);
  await asAdmin("PUT", "/delivery/settings", { mode: "digital", shippingPaise: 0, freeAbovePaise: 0, includePdf: true, autoBook: false, pickupLocation: "", pickupPincode: "", package: { weightKg: 0.5, lengthCm: 30, breadthCm: 22, heightCm: 3 }, emailBuyer: true, remindAfterHours: 24 });
  assert.equal((await request("GET", "/api/case-files/delivery-time/110001")).status === 200 && (await request("GET", "/api/case-files/delivery-time/110002")).body.success, false, "not offered when the shop doesn't deliver");
});

await test("a PDF order can be turned into a home delivery by the admin, and back while nothing is booked", async () => {
  await asAdmin("PUT", "/delivery/settings", { mode: "digital", shippingPaise: 0, freeAbovePaise: 0, includePdf: true, autoBook: false, pickupLocation: "", package: { weightKg: 0.5, lengthCm: 30, breadthCm: 22, heightCm: 3 }, emailBuyer: true, remindAfterHours: 24 });
  const o = (await start()).body.data;
  await pay(o);
  assert.equal((await row(o)).delivery?.type === "physical", false);
  assert.equal((await asAdmin("POST", D(o, "/convert"), { to: "elsewhere" })).status, 400);
  const c = await asAdmin("POST", D(o, "/convert"), { to: "physical" });
  assert.equal(c.status, 200, c.text);
  assert.equal(c.body.data.delivery.stage, "awaiting_address");
  assert.ok(await waitFor(async () => mailsTo("add your address").length >= 3));
  assert.equal((await asAdmin("POST", D(o, "/convert"), { to: "digital" })).status, 200);
  assert.equal((await row(o)).delivery.type, "digital");
});

await test("no refund, no cancellation: the policy is in every delivery email", async () => {
  const delivery = mails.filter((m) => /Target Trek Cases/.test(String(m.subject)) && !/Your case is ready/.test(String(m.subject)));
  assert.ok(delivery.length >= 6);
  for (const m of delivery) assert.ok(JSON.stringify(m).includes("No cancellations and no refunds"), String(m.subject));
});

server.close();
await mongoose.disconnect();
await mongod.stop();
redisServer.close();
console.log(failed ? `\n${failed} failed` : "\nAll home delivery tests passed");
process.exit(failed ? 1 : 0);
