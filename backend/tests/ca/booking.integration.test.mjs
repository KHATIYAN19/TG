/*
  CA booking, payment, cancellation and refunds (integration): real routes, in-memory MongoDB, fake Redis,
  stubbed email, and the REAL Razorpay / Cashfree / PayU adapters against fake gateway servers.
  Run: npm run test:ca
*/
import assert from "node:assert/strict";
import crypto from "node:crypto";
import redisServer from "../kids/fakeRedis.mjs";
import { storedGuide } from "./fixtures.mjs";

Object.assign(process.env, {
  MONGO_URI: "mongodb://x/x",
  JWT_SECRET: "0123456789012345678901234567890123456789",
  UPSTASH_REDIS_REST_URL: `http://127.0.0.1:${redisServer.address().port}`,
  UPSTASH_REDIS_REST_TOKEN: "fake",
  FRONTEND_URL: "http://localhost:5173",
  CA_FRONTEND_URL: "http://localhost:5175",
  CA_BACKEND_URL: "https://api.example.test",
  COOKIE_SECURE: "false", BCRYPT_ROUNDS: "6", CA_PRODUCT_NAME: "Target Trek CA", CA_JWT_SECRET: "",
  CA_LOGIN_OTP_ROLES: "", CA_DEV_LOG_OTP: "false",
  CA_PAYMENT_GATEWAY: "razorpay", PAYMENT_GATEWAY: "razorpay",
  RAZORPAY_KEY_ID: "rzp_test_key", RAZORPAY_KEY_SECRET: "rzp_secret", RAZORPAY_WEBHOOK_SECRET: "hook_secret",
  CASHFREE_APP_ID: "cf_app", CASHFREE_SECRET_KEY: "cf_secret", CASHFREE_ENV: "sandbox",
  PAYU_KEY: "payu_key", PAYU_SALT: "payu_salt", PAYU_MODE: "test",
  MAIL_PROVIDER: "resend", RESEND_API_KEY: "re_test", MAILTRAP_TOKEN: "", AMAZON_ACCESS_KEY_ID: "", AWS_ACCESS_KEY_ID: "",
  SQS_EMAIL_QUEUE_NAME: "", MAIL_DISABLE_SEND: "false",
});

const { gw, pay, razorpaySignature, settleRefund, payuFetch, payuOrder, blocked } = await import("./fakeGateways.mjs");

const sentMail = [];
let mailDown = false;
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (u.startsWith("https://api.resend.com")) {
    if (mailDown) return new Response(JSON.stringify({ message: "down" }), { status: 500 });
    sentMail.push(JSON.parse(init.body));
    return new Response(JSON.stringify({ id: `r-${sentMail.length}` }), { status: 200 });
  }
  if (u.includes("payu.in")) return payuFetch(u, init);
  if (!u.startsWith("http://127.0.0.1")) throw new Error(`unexpected network call: ${u}`);
  return realFetch(url, init);
};

const { MongoMemoryServer } = await import("mongodb-memory-server");
const mongod = await MongoMemoryServer.create();
const mongoose = (await import("mongoose")).default;
await mongoose.connect(mongod.getUri());
const express = (await import("express")).default;
const cookieParser = (await import("cookie-parser")).default;
const { default: caRoutes } = await import("../../routes/ca/caRoutes.js");
const { paymentWebhook } = await import("../../controllers/ca/booking/paymentController.js");
const { default: CaUser } = await import("../../models/ca/CaUser.js");
const { default: CaBooking } = await import("../../models/ca/CaBooking.js");
const { default: CaGuidanceSession } = await import("../../models/ca/CaGuidanceSession.js");
const { checkOpenPayments, checkOpenRefunds, resendMissedConfirmations } = await import("../../services/ca/booking/jobs.js");
const { refundPayment } = await import("../../services/payments/index.js");
const { hashPassword } = await import("../../utils/authUtils.js");
await Promise.all(Object.values(mongoose.models).map((m) => m.init()));

const app = express();
app.set("trust proxy", 1);
app.post("/api/ca/payments/webhook/:gateway", express.raw({ type: "*/*" }), paymentWebhook);
app.use(cookieParser());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use("/api/ca", caRoutes);
const server = app.listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const BASE = `http://127.0.0.1:${server.address().port}/api/ca`;

let nextIp = 1;
const call = async (path, { method = "GET", body, token, headers = {}, raw = false } = {}) => {
  const res = await realFetch(BASE + path, {
    method, redirect: "manual",
    headers: { "content-type": "application/json", "x-forwarded-for": `10.5.${Math.floor(nextIp / 250)}.${(nextIp++ % 250) + 1}`, ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
  if (raw) return res;
  return { status: res.status, body: await res.json() };
};
const post = (path, body, token) => call(path, { method: "POST", body, token });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PASS = "Correct#Pass1";
const passwordHash = await hashPassword(PASS);
let n = 0;
const person = async (role, extra = {}) => {
  const email = extra.email || `${role}${++n}@example.com`;
  const user = await CaUser.create({ name: extra.name || `${role} ${n}`, email, passwordHash, role, emailVerifiedAt: new Date(), guideProfile: role === "user" ? null : storedGuide(), ...extra });
  const login = await post("/auth/login", { email, password: PASS });
  assert.equal(login.status, 200, JSON.stringify(login.body));
  const token = login.body.token;
  return { id: String(user._id), email, token, as: (path, method = "GET", body) => call(path, { method, token, body }) };
};
const admin = await person("admin");
const A = (path, method, body) => admin.as(`/admin${path}`, method, body);
const host = await person("partner", { name: "Zubin Hiddenname" });
await A(`/hosts/${host.id}/access`, "PUT", { allowPaid: true, requiresReview: false, maxOpenSessions: 500 });

const DAY = 86400000;
let slot = 0;
const makeSession = async (extra = {}) => {
  const i = ++slot;
  const r = await A("/guidance-sessions", "POST", {
    hostId: host.id, publish: true, title: `Guidance slot ${i}`,
    description: "A calm one hour slot where you can ask anything about your CA preparation journey.",
    category: "study_planning", caLevels: ["intermediate"], priceInr: 500,
    startsAt: new Date(Date.now() + (5 + i) * DAY).toISOString(), durationMinutes: 60,
    meeting: { url: `https://meet.google.com/abc-${String(i).padStart(4, "0").replace(/\d/g, (d) => "abcdefghij"[d])}-xyz`, passcode: "PASS77", instructions: "Join early" },
    ...extra,
  });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.session;
};
const form = (session, extra = {}) => ({
  sessionId: session.id, name: "Riya Student", email: `riya${++n}@example.com`, countryCode: "+91", mobile: "9876543210",
  preparingFor: "intermediate", stage: "just_started", questions: "How do I plan both groups?", priceInr: session.priceInr, acceptTerms: true, ...extra,
});
const book = async (session, extra, token) => {
  const r = await post("/bookings", form(session, extra), token);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const ref = r.body.booking.reference;
  const saved = await CaBooking.findOne({ reference: ref });
  if (r.body.checkout?.type === "form_post") payuOrder(r.body.checkout.fields);
  return { ...r.body, ref, id: String(saved._id), orderId: saved.payment.gatewayOrderId, email: saved.email };
};
const proofFor = (orderId, paymentId) => ({ razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: razorpaySignature(orderId, paymentId) });
const check = (b, extra = {}) => post(`/bookings/${b.ref}/status`, { key: b.key, ...extra });
/* Book and pay. */
const paid = async (session, extra, token) => {
  const b = await book(session, extra, token);
  const paymentId = pay(b.orderId);
  const proof = b.checkout.type === "razorpay" ? { proof: proofFor(b.orderId, paymentId) } : {};
  await CaBooking.updateOne({ _id: b.id }, { $set: { "payment.lastCheckedAt": null } });
  const r = await check(b, proof);
  assert.equal(r.body.booking?.status, "confirmed", JSON.stringify(r.body));
  return b;
};
const saved = (b) => CaBooking.findById(b.id);
const rules = async (changes) => {
  const r = await A("/booking-settings", "PUT", changes);
  assert.equal(r.status, 200, JSON.stringify(r.body));
};
const defaults = { bookingEnabled: true, holdMinutes: 15, closeMinutesBefore: 30, cancellationEnabled: false, cancelCutoffHours: 24, cancelFeeType: "percent", cancelFeeValue: 0, autoRefund: false };
const mailsTo = (email) => sentMail.filter((m) => [].concat(m.to).includes(email));
const student = (email, extra = {}) => person("user", { email, ...extra });
const quoteOf = async (who, id) => (await who.as(`/me/bookings/${id}/cancel-quote`)).body.quote;
const cancel = (who, id, expectedRefundPaise, reason = "plans changed") => who.as(`/me/bookings/${id}/cancel`, "POST", { reason, expectedRefundPaise });
const detail = async (b) => (await A(`/bookings/${b.id}`)).body;

let failures = 0;
const t = async (name, fn) => {
  try {
    gw.refundMode = "ok";
    gw.down = false;
    process.env.CA_PAYMENT_GATEWAY = "razorpay";
    await rules(defaults);
    await fn();
    console.log(`PASS  ${name}`);
  } catch (e) {
    failures++;
    console.log(`FAIL  ${name}\n      → ${e.message.split("\n").slice(0, 8).join("\n        ")}`);
  }
};

await t("form: every field is checked, the price comes from the database, and the slot is shown as open", async () => {
  const s = await makeSession();
  for (const bad of [{ name: "A" }, { email: "x" }, { mobile: "12" }, { mobile: "" }, { preparingFor: "phd" }, { stage: undefined }, { acceptTerms: false }, { questions: "x".repeat(2001) }, { status: "confirmed" }, { amountPaise: 1 }]) {
    const r = await post("/bookings", form(s, bad));
    assert.equal(r.status, 400, `${JSON.stringify(bad)} -> ${JSON.stringify(r.body)}`);
  }
  assert.equal((await post("/bookings", form(s, { priceInr: 1 }))).body.code, "PRICE_CHANGED");
  const options = (await call("/bookings/options")).body;
  assert.ok(options.preparingFor.some((o) => o.key === "foundation") && options.stages.some((o) => o.key === "just_started"));
  const pub = (await call(`/guidance-sessions/${s.id}`)).body.session;
  assert.equal(pub.bookable, true);
  assert.equal(await CaBooking.countDocuments({ session: s.id }), 0);
});

await t("razorpay: slot held while paying; only a genuine signed payment confirms; the email has the meeting details", async () => {
  const s = await makeSession();
  const b = await book(s);
  assert.deepEqual([b.booking.status, b.checkout.type, b.checkout.amount], ["pending_payment", "razorpay", 50000]);
  assert.equal(b.booking.meeting, null, "no meeting link before payment");
  assert.ok(!JSON.stringify(b).includes("meet.google.com"));
  assert.equal((await call(`/guidance-sessions/${s.id}`)).body.session.bookable, false, "one slot, one student");
  assert.ok(!(await call("/guidance-sessions?limit=50")).body.sessions.some((x) => x.id === s.id), "a taken slot leaves the list");
  assert.equal((await post("/bookings", form(s))).body.code, "SLOT_TAKEN");
  assert.equal(mailsTo(b.email).length, 0);

  const paymentId = pay(b.orderId, { status: "created" });
  const forged = await check(b, { proof: { razorpay_order_id: b.orderId, razorpay_payment_id: paymentId, razorpay_signature: "0".repeat(64) } });
  assert.equal(forged.body.booking.status, "pending_payment");
  gw.orders.get(b.orderId).payments = [];
  const real = pay(b.orderId);
  const ok = await check(b, { proof: proofFor(b.orderId, real) });
  assert.equal(ok.body.booking.status, "confirmed", JSON.stringify(ok.body));
  assert.match(ok.body.booking.meeting.url, /meet\.google\.com/);

  const mail = mailsTo(b.email).find((m) => /booked/i.test(m.subject));
  // The guide's name reaches neither the student's screens nor their email.
  assert.ok(!JSON.stringify([b, ok.body]).includes("Zubin") && !mail.text.includes("Zubin"));
  assert.equal(ok.body.booking.guide.headline, "Cleared CA Final in the first attempt");
  // The emailed private link carries the key that opens this booking without signing in.
  const link = /booking\/status\?ref=(CAB[A-Z0-9]{8})#k=([a-f0-9]{48})/.exec(mail.text);
  assert.ok(link, "the email has the private link");
  assert.deepEqual([link[1], link[2]], [b.ref, b.key]);
  for (const text of [b.ref, "meet.google.com", "PASS77", "Join early", "₹500", "How do I plan both groups?", "my-bookings"]) assert.ok(mail.text.includes(text), `confirmation lacks ${text}`);
  const hostMail = mailsTo(host.email).at(-1);
  assert.ok(hostMail.text.includes("How do I plan both groups?") && !hostMail.text.includes(b.email) && !hostMail.text.includes("9876543210"));

  await check(b, { proof: proofFor(b.orderId, real) });
  assert.equal(mailsTo(b.email).filter((m) => /booked/i.test(m.subject)).length, 1, "confirmed and emailed exactly once");
  assert.equal((await post(`/bookings/${b.ref}/status`, { key: "a".repeat(48) })).body.code, "BOOKING_NOT_FOUND");
  assert.equal((await post("/bookings", form(s, { email: b.email }))).body.code, "ALREADY_BOOKED");
});

await t("razorpay webhook: a bad signature is refused; a good one confirms once", async () => {
  const s = await makeSession();
  const b = await book(s);
  const paymentId = pay(b.orderId);
  const body = JSON.stringify({ event: "payment.captured", payload: { payment: { entity: { id: paymentId, order_id: b.orderId } } } });
  const send = (signature) => call("/payments/webhook/razorpay", { method: "POST", body, headers: { "x-razorpay-signature": signature } });
  assert.equal((await send("nope")).status, 400);
  assert.equal((await saved(b)).status, "pending_payment");
  const good = crypto.createHmac("sha256", "hook_secret").update(body).digest("hex");
  await Promise.all([send(good), send(good), send(good)]);
  assert.equal((await saved(b)).status, "confirmed");
  assert.equal(mailsTo(b.email).filter((m) => /booked/i.test(m.subject)).length, 1);
});

await t("cashfree: confirms after the gateway says paid; a wrong amount never confirms", async () => {
  process.env.CA_PAYMENT_GATEWAY = "cashfree";
  const s = await makeSession();
  const b = await book(s);
  assert.equal(b.checkout.type, "cashfree");
  assert.equal(gw.orders.get(b.orderId).request.order_meta.return_url.startsWith(`https://api.example.test/api/ca/payments/callback/cashfree?ref=${b.ref}`), true);
  assert.ok(!JSON.stringify(gw.orders.get(b.orderId).request).includes(b.key), "the private key never goes to the gateway");
  pay(b.orderId, { amountPaise: 100 });
  assert.equal((await check(b)).body.booking.status, "pending_payment");
  gw.orders.get(b.orderId).payments = [];
  await paid(await makeSession());
});

await t("payu: the browser coming back confirms the booking and is redirected to the website", async () => {
  process.env.CA_PAYMENT_GATEWAY = "payu";
  const s = await makeSession();
  const b = await book(s);
  assert.equal(b.checkout.type, "form_post");
  pay(b.orderId);
  const res = await call(`/payments/callback/payu?ref=${b.ref}`, { method: "POST", raw: true, body: `txnid=${b.orderId}&status=success`, headers: { "content-type": "application/x-www-form-urlencoded" } });
  assert.equal(res.status, 303);
  assert.equal(res.headers.get("location"), `http://localhost:5175/booking/status?ref=${b.ref}`);
  assert.equal((await saved(b)).status, "confirmed");
  const evil = await call("/payments/callback/payu?ref=https://evil.example", { raw: true });
  assert.equal(evil.headers.get("location"), "http://localhost:5175/booking/status");
});

await t("free session: confirmed and emailed at once, no gateway", async () => {
  const s = await makeSession({ priceInr: 0 });
  const orders = gw.orders.size;
  const b = await book(s);
  assert.deepEqual([b.booking.status, b.checkout], ["confirmed", null]);
  assert.equal(gw.orders.size, orders);
  assert.ok(mailsTo(b.email)[0].text.includes("meet.google.com"));
});

await t("one slot can only be sold once, even when five people try together", async () => {
  const s = await makeSession();
  const results = await Promise.all([1, 2, 3, 4, 5].map(() => post("/bookings", form(s))));
  assert.equal(results.filter((r) => r.status === 201).length, 1, JSON.stringify(results.map((r) => r.body.code || r.status)));
  assert.ok(results.every((r) => r.status === 201 || r.body.code === "SLOT_TAKEN"), JSON.stringify(results.map((r) => r.body.code)));
});

await t("unpaid holds expire; a late payment after the seat was resold is cancelled with a full refund owed", async () => {
  const s = await makeSession();
  const slow = await book(s);
  await CaBooking.updateOne({ _id: slow.id }, { $set: { holdExpiresAt: new Date(Date.now() - 1000) } });
  assert.equal((await call(`/guidance-sessions/${s.id}`)).body.session.bookable, true);
  await paid(s);
  pay(slow.orderId);
  const late = await check(slow);
  assert.deepEqual([late.body.booking.status, late.body.booking.refundState, late.body.booking.cancellation.refundablePaise], ["cancelled", "due", 50000]);
  assert.equal(late.body.booking.meeting, null);

  await rules({ autoRefund: true });
  const s2 = await makeSession();
  const slow2 = await book(s2);
  await CaBooking.updateOne({ _id: slow2.id }, { $set: { holdExpiresAt: new Date(Date.now() - 1000) } });
  await paid(s2);
  const calls = gw.refundCalls.length;
  pay(slow2.orderId);
  assert.equal((await check(slow2)).body.booking.refundState, "processing");
  assert.equal(gw.refundCalls.length, calls + 1);
});

await t("pay again and release: retry makes a new order, never a second charge for a paid one", async () => {
  const s = await makeSession();
  const b = await book(s);
  const retry = await post(`/bookings/${b.ref}/pay`, { key: b.key });
  assert.equal(retry.status, 200, JSON.stringify(retry.body));
  assert.notEqual(retry.body.checkout.orderId, b.orderId);
  pay(b.orderId); // the FIRST order is the one that got paid
  const after = await post(`/bookings/${b.ref}/pay`, { key: b.key });
  assert.deepEqual([after.body.booking.status, after.body.checkout], ["confirmed", null]);
  // Then the second order is paid too: flagged for an admin to refund.
  pay(retry.body.checkout.orderId);
  await CaBooking.updateOne({ _id: b.id }, { $set: { "payment.lastCheckedAt": null } });
  const { checkPayment } = await import("../../services/ca/booking/service.js");
  await checkPayment(await saved(b), { confirmedBy: "test" });
  const d = await detail(b);
  assert.equal(d.booking.duplicatePayments.length, 1, JSON.stringify(d.booking.duplicatePayments));
  assert.equal(d.booking.refundState, "due");
  const fix = await A(`/bookings/${b.id}/refunds`, "POST", { amountInr: 500, reason: "paid twice", gatewayOrderId: d.booking.duplicatePayments[0].gatewayOrderId });
  assert.equal(fix.body.refund?.status, "pending", JSON.stringify(fix.body));
  assert.equal(fix.body.booking.status, "confirmed", "the booking itself stays");

  const other = await makeSession();
  const c = await book(other);
  assert.equal((await post(`/bookings/${c.ref}/release`, { key: c.key })).body.booking.status, "expired");
  assert.equal((await call(`/guidance-sessions/${other.id}`)).body.session.bookable, true);
});

await t("background job: confirms a payment whose browser never came back, and resends a failed email", async () => {
  const s = await makeSession();
  const b = await book(s);
  pay(b.orderId);
  await CaBooking.collection.updateOne({ reference: b.ref }, { $set: { createdAt: new Date(Date.now() - 10 * 60000) } });
  mailDown = true;
  await checkOpenPayments();
  mailDown = false;
  assert.equal((await saved(b)).status, "confirmed", "a mail failure never undoes a booking");
  assert.equal((await saved(b)).confirmationEmailAt, null);
  await CaBooking.updateOne({ _id: b.id }, { $set: { confirmedAt: new Date(Date.now() - 10 * 60000) } });
  await resendMissedConfirmations();
  assert.ok((await saved(b)).confirmationEmailAt);
});

await t("my bookings: only the owner (by account or VERIFIED email) sees them", async () => {
  const s = await makeSession();
  const b = await paid(s, { email: "owner@example.com" });
  const owner = await student("owner@example.com");
  const other = await student("other-person@example.com");
  const list = await owner.as("/me/bookings");
  assert.deepEqual(list.body.bookings.map((x) => x.reference), [b.ref]);
  assert.match(list.body.bookings[0].meeting.url, /meet\.google\.com/);
  assert.ok(!/gatewayOrderId|paymentId|accessHash/.test(JSON.stringify(list.body)));
  assert.equal((await other.as("/me/bookings")).body.bookings.length, 0);
  for (const r of [await other.as(`/me/bookings/${b.id}`), await other.as(`/me/bookings/${b.id}/cancel-quote`), await cancel(other, b.id, 0)]) assert.equal(r.body.code, "BOOKING_NOT_FOUND");
  assert.equal((await call("/me/bookings")).status, 401);

  await paid(await makeSession(), { email: "unverified@example.com" });
  const impostor = await student("unverified@example.com", { emailVerifiedAt: null });
  assert.equal((await impostor.as("/me/bookings")).body.bookings.length, 0, "an unverified email claims nothing");

  // Booked while signed in, for a different email: still theirs.
  const gift = await paid(await makeSession(), { email: "friend@example.com" }, other.token);
  assert.deepEqual((await other.as("/me/bookings")).body.bookings.map((x) => x.reference), [gift.ref]);

  const edited = await owner.as(`/me/bookings/${b.id}/questions`, "PATCH", { questions: "What about audit?" });
  assert.equal(edited.body.booking.questions, "What about audit?");
});

await t("cancellation is OFF by default; when on, the quote shows the fee and must match", async () => {
  const s = await makeSession();
  const owner = await student("cancel1@example.com");
  const b = await paid(s, { email: owner.email });
  let q = await quoteOf(owner, b.id);
  assert.deepEqual([q.canCancel, q.code], [false, "CANCELLATION_DISABLED"]);
  assert.equal((await cancel(owner, b.id, 0)).body.code, "CANCELLATION_DISABLED");

  await rules({ cancellationEnabled: true, cancelFeeValue: 10 });
  q = await quoteOf(owner, b.id);
  assert.deepEqual([q.canCancel, q.paidPaise, q.feePaise, q.refundPaise], [true, 50000, 5000, 45000]);
  assert.equal((await cancel(owner, b.id, 50000)).body.code, "QUOTE_CHANGED");
  assert.equal((await saved(b)).status, "confirmed");

  const calls = gw.refundCalls.length;
  const both = await Promise.all([cancel(owner, b.id, 45000), cancel(owner, b.id, 45000)]);
  assert.equal(both.filter((r) => r.status === 200).length, 1, JSON.stringify(both.map((r) => r.body.code || r.status)));
  const done = both.find((r) => r.status === 200).body.booking;
  assert.deepEqual([done.status, done.refundState, done.cancellation.feePaise, done.cancellation.refundablePaise], ["cancelled", "due", 5000, 45000]);
  assert.equal(done.meeting, null);
  assert.equal(gw.refundCalls.length, calls, "no automatic refund when that setting is off");
  assert.match(mailsTo(owner.email).at(-1).text, /Cancellation fee: ₹50[\s\S]*Refund: ₹450/);
  assert.equal((await call(`/guidance-sessions/${s.id}`)).body.session.bookable, true, "the slot is free again");
});

await t("admin refund: initiate, follow to completion, never more than is owed or paid", async () => {
  await rules({ cancellationEnabled: true, cancelFeeValue: 10 });
  const s = await makeSession();
  const owner = await student("refund1@example.com");
  const b = await paid(s, { email: owner.email });
  await cancel(owner, b.id, 45000);
  assert.equal((await A("/bookings?refundState=due")).body.bookings.some((x) => x.reference === b.ref), true);
  assert.equal((await A(`/bookings/${b.id}/refunds`, "POST", { amountInr: 501, reason: "too much" })).body.code, "REFUND_TOO_HIGH");

  const calls = gw.refundCalls.length;
  const both = await Promise.all([1, 2, 3].map(() => A(`/bookings/${b.id}/refunds`, "POST", { amountInr: 450, reason: "approved" })));
  assert.equal(both.filter((r) => r.status === 200).length, 1, JSON.stringify(both.map((r) => r.body.code || r.status)));
  assert.equal(gw.refundCalls.length, calls + 1, "the gateway was asked exactly once");
  let d = await detail(b);
  const made = d.booking.refunds[0];
  assert.deepEqual([made.status, made.amountPaise, d.booking.refundState], ["pending", 45000, "processing"]);

  settleRefund(made.refundId);
  const checked = await A(`/bookings/${b.id}/refunds/${made.refundId}/check`, "POST", {});
  assert.deepEqual([checked.body.refund.status, checked.body.booking.refundState], ["processed", "refunded"], JSON.stringify(checked.body));
  assert.match(mailsTo(owner.email).at(-1).subject, /refund is complete/i);
  d = await detail(b);
  assert.equal(d.booking.refundablePaise, 5000, "the fee can still be given back as goodwill");
  assert.ok(d.activity.some((l) => l.action === "booking.refund_started"));
});

await t("automatic refund: sent to the gateway the moment a student cancels, on all three gateways", async () => {
  await rules({ cancellationEnabled: true, cancelFeeType: "flat", cancelFeeValue: 120, autoRefund: true });
  for (const gateway of ["razorpay", "cashfree", "payu"]) {
    process.env.CA_PAYMENT_GATEWAY = gateway;
    const s = await makeSession();
    const owner = await student(`auto-${gateway}@example.com`);
    const b = await paid(s, { email: owner.email });
    const calls = gw.refundCalls.length;
    const r = await cancel(owner, b.id, 38000);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual([gw.refundCalls.length - calls, gw.refundCalls.at(-1).gateway, gw.refundCalls.at(-1).amountPaise], [1, gateway, 38000]);
    assert.equal(r.body.booking.refundState, "processing", gateway);
    const made = (await saved(b)).refunds[0];
    assert.equal(made.auto, true);
    assert.ok(made.refundId.length <= 23);
    settleRefund(made.refundId);
    await CaBooking.collection.updateOne({ _id: (await saved(b))._id }, { $set: { "refunds.0.updatedAt": new Date(Date.now() - 10 * 60000) } });
    await checkOpenRefunds();
    assert.equal((await saved(b)).refundState, "refunded", `${gateway} refund followed to completion`);
  }
});

await t("a refund with no answer stays reserved; retry reuses the id and cannot pay twice", async () => {
  const s = await makeSession();
  const b = await paid(s);
  gw.refundMode = "timeoutButDone"; // the gateway did it, but we never heard back
  const r = await A(`/bookings/${b.id}/refunds`, "POST", { amountInr: 500, reason: "goodwill" });
  assert.equal(r.body.refund.status, "unknown", JSON.stringify(r.body));
  assert.equal((await A(`/bookings/${b.id}/refunds`, "POST", { amountInr: 1, reason: "again" })).body.code, "REFUND_TOO_HIGH");
  gw.refundMode = "ok";
  const calls = gw.refundCalls.length;
  const retried = await A(`/bookings/${b.id}/refunds/${r.body.refund.refundId}/retry`, "POST", {});
  assert.equal(retried.body.refund.status, "pending", JSON.stringify(retried.body));
  assert.equal(gw.refundCalls.length, calls, "found at the gateway, so nothing was sent again");
  assert.equal(gw.orders.get(b.orderId).refunds.length, 1);

  const c = await paid(await makeSession());
  gw.refundMode = "timeout"; // never reached the gateway
  const lost = await A(`/bookings/${c.id}/refunds`, "POST", { amountInr: 500, reason: "goodwill" });
  const id = lost.body.refund.refundId;
  await CaBooking.collection.updateOne({ _id: (await saved(c))._id }, { $set: { "refunds.0.createdAt": new Date(Date.now() - 10 * 60000) } });
  gw.refundMode = "ok";
  const checked = await A(`/bookings/${c.id}/refunds/${id}/check`, "POST", {});
  assert.deepEqual([checked.body.refund.status, checked.body.gatewayAnswer], ["failed", "not_found"]);
  assert.equal((await A(`/bookings/${c.id}/refunds`, "POST", { amountInr: 500, reason: "new try" })).body.refund.status, "pending");
});

await t("a refused refund frees the amount; manual and marked refunds are recorded", async () => {
  const b = await paid(await makeSession());
  gw.refundMode = "refuse";
  const r = await A(`/bookings/${b.id}/refunds`, "POST", { amountInr: 200, reason: "try" });
  assert.equal(r.body.refund.status, "failed", JSON.stringify(r.body));
  assert.ok(r.body.refund.error);
  const manual = await A(`/bookings/${b.id}/refunds/manual`, "POST", { amountInr: 500, note: "done in the dashboard" });
  assert.deepEqual([manual.status, manual.body.booking.refundState, manual.body.booking.refundablePaise], [200, "refunded", 0]);

  process.env.CA_PAYMENT_GATEWAY = "payu";
  const p = await paid(await makeSession());
  gw.refundMode = "timeout";
  const stuck = await A(`/bookings/${p.id}/refunds`, "POST", { amountInr: 500, reason: "payu" });
  assert.equal(stuck.body.refund.status, "unknown");
  const marked = await A(`/bookings/${p.id}/refunds/${stuck.body.refund.refundId}/mark`, "POST", { status: "failed", note: "checked in PayU" });
  assert.equal(marked.body.booking.refundablePaise, 50000);
});

await t("the shared PayU refund stays dashboard-only for other products", async () => {
  await assert.rejects(refundPayment({ product: "ARENA", gateway: "payu", gatewayOrderId: "x", paymentId: "y", amountPaise: 100, refundId: "z" }), { code: "REFUND_UNSUPPORTED" });
});

await t("terms are the ones shown at booking; cutoff and start time are enforced", async () => {
  await rules({ cancellationEnabled: true, cancelFeeValue: 10, cancelCutoffHours: 24 });
  const s = await makeSession();
  const owner = await student("terms@example.com");
  const b = await paid(s, { email: owner.email });
  await rules({ cancelFeeValue: 90 });
  assert.equal((await quoteOf(owner, b.id)).feePaise, 5000);
  await rules({ cancellationEnabled: false });
  assert.equal((await quoteOf(owner, b.id)).canCancel, true, "a promise made at booking is kept");
  await CaGuidanceSession.updateOne({ _id: s.id }, { $set: { startsAt: new Date(Date.now() + 3600000), endsAt: new Date(Date.now() + 7200000) } });
  assert.equal((await quoteOf(owner, b.id)).code, "CANCELLATION_CLOSED");
  await CaGuidanceSession.updateOne({ _id: s.id }, { $set: { startsAt: new Date(Date.now() - 60000) } });
  assert.equal((await quoteOf(owner, b.id)).code, "SESSION_STARTED");
});

await t("a changed time is emailed to students and lets them leave with a full refund", async () => {
  const s = await makeSession();
  const owner = await student("moved@example.com");
  const b = await paid(s, { email: owner.email });
  const r = await A(`/guidance-sessions/${s.id}`, "PATCH", { startsAt: new Date(Date.now() + 90 * DAY).toISOString() });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  await sleep(150);
  assert.match(mailsTo(owner.email).at(-1).subject, /new time/i);
  const q = await quoteOf(owner, b.id);
  assert.deepEqual([q.canCancel, q.rescheduled, q.refundPaise, q.feePaise], [true, true, 50000, 0]);
});

await t("session protections: a booked slot cannot be hidden or deleted", async () => {
  const s = await makeSession();
  const b = await paid(s);
  for (const r of [
    await host.as(`/host/guidance-sessions/${s.id}/unpublish`, "POST", {}),
    await A(`/guidance-sessions/${s.id}/unpublish`, "POST", {}),
    await A(`/guidance-sessions/${s.id}`, "DELETE", {}),
  ]) assert.equal(r.body.code, "HAS_BOOKINGS", JSON.stringify(r.body));
  const mine = await host.as("/host/guidance-sessions?limit=100");
  assert.equal(mine.body.sessions.find((x) => x.id === s.id).booked, true);
  const asked = await host.as(`/host/guidance-sessions/${s.id}/bookings`);
  assert.deepEqual(asked.body.bookings.map((x) => x.reference), [b.ref]);
  assert.ok(!/example\.com|9876543210/.test(JSON.stringify(asked.body)), "the host gets no contact details");
});

await t("host or admin cancels or removes a slot: its student gets a FULL refund", async () => {
  await rules({ cancellationEnabled: true, cancelFeeValue: 50, autoRefund: true });
  for (const how of ["host-cancel", "admin-remove", "take-down"]) {
    const s = await makeSession();
    const a = await paid(s);
    const holding = await makeSession();
    const unpaid = await book(holding);
    const calls = gw.refundCalls.length;
    const cancelOne = (id) => how === "host-cancel" ? host.as(`/host/guidance-sessions/${id}/cancel`, "POST", { reason: "private host reason" })
      : A(`/guidance-sessions/${id}/remove`, "POST", { reason: "policy" });
    if (how === "take-down") {
      const r = await A(`/hosts/${host.id}/take-down-sessions`, "POST", { reason: "policy", notify: false });
      assert.equal(r.status, 200, JSON.stringify(r.body));
    } else {
      for (const id of [s.id, holding.id]) assert.equal((await cancelOne(id)).status, 200, how);
    }
    const row = await saved(a);
    assert.deepEqual([row.status, row.cancellation.by, row.cancellation.feePaise, row.cancellation.refundablePaise], ["cancelled", "system", 0, 50000], how);
    assert.ok(!mailsTo(a.email).at(-1).text.includes("private host reason"));
    assert.equal((await saved(unpaid)).status, "cancelled");
    assert.ok(gw.refundCalls.length - calls >= 1);
    // Money that arrives after the cancellation is owed back in full.
    pay(unpaid.orderId);
    assert.equal((await check(unpaid)).body.booking.cancellation.refundablePaise, 50000, how);
  }
  await A(`/hosts/${host.id}/access`, "PUT", { canCreate: null });
});

await t("a host with paid bookings cannot be erased", async () => {
  const temp = await person("partner");
  await A(`/hosts/${temp.id}/access`, "PUT", { allowPaid: true });
  const s = await makeSession({ hostId: temp.id });
  await paid(s);
  await A(`/users/${temp.id}`, "DELETE", { reason: "closing" });
  const r = await A(`/users/${temp.id}/permanent`, "DELETE", { confirmEmail: temp.email, reason: "data request" });
  assert.equal(r.body.code, "HAS_BOOKINGS", JSON.stringify(r.body));
  assert.ok(await CaUser.exists({ _id: temp.id }));
});

await t("admin cancel: choose full, policy, custom or none", async () => {
  await rules({ cancellationEnabled: true, cancelFeeValue: 20 });
  for (const [choice, expected, extra] of [["full", 50000, {}], ["policy", 40000, {}], ["custom", 12345, { amountInr: 123.45 }], ["none", 0, {}]]) {
    const b = await paid(await makeSession());
    const r = await A(`/bookings/${b.id}/cancel`, "POST", { reason: "admin decision", refund: choice, ...extra });
    assert.equal(r.status, 200, `${choice} ${JSON.stringify(r.body)}`);
    assert.deepEqual([r.body.booking.status, r.body.booking.cancellation.refundablePaise, r.body.booking.refundState], ["cancelled", expected, expected ? "due" : "none"], choice);
  }
  const b = await paid(await makeSession());
  assert.equal((await A(`/bookings/${b.id}/cancel`, "POST", { reason: "abc", refund: "custom", amountInr: 501 })).body.code, "REFUND_TOO_HIGH");
});

await t("admin only: bookings, refunds and rules refuse guests, students and partners; settings are validated", async () => {
  const s = await student("nosy@example.com");
  const id = "aaaaaaaaaaaaaaaaaaaaaaaa";
  const routes = [["GET", "/booking-settings"], ["PUT", "/booking-settings"], ["GET", "/bookings/stats"], ["GET", "/bookings"], ["GET", `/bookings/${id}`],
    ...["cancel", "check-payment", "resend-email", "refunds", "refunds/manual", "refunds/x/check", "refunds/x/retry", "refunds/x/mark"].map((p) => ["POST", `/bookings/${id}/${p}`])];
  for (const [method, path] of routes) {
    for (const token of [undefined, s.token, host.token]) {
      const r = await call(`/admin${path}`, { method, token, body: method === "GET" ? undefined : {} });
      assert.equal(r.status, token ? 403 : 401, `${method} ${path} -> ${r.status}`);
    }
  }
  for (const bad of [{ cancelFeeValue: 101 }, { cancelFeeValue: -1 }, { holdMinutes: 1 }, { cancelFeeType: "x" }, { foo: 1 }]) {
    assert.equal((await A("/booking-settings", "PUT", bad)).body.code, "VALIDATION_ERROR", JSON.stringify(bad));
  }
  assert.equal((await A("/booking-settings")).body.payments.current, "razorpay");
  const { stats } = (await A("/bookings/stats")).body;
  assert.ok(stats.collectedPaise > 0 && stats.byStatus.confirmed > 0);
});

await t("booking can be paused, closes before the start, and a gateway failure frees the seat", async () => {
  const s = await makeSession({ startsAt: new Date(Date.now() + 3 * DAY + 3600000).toISOString() });
  await rules({ bookingEnabled: false });
  assert.equal((await post("/bookings", form(s))).body.code, "BOOKING_PAUSED");
  await rules({ bookingEnabled: true, closeMinutesBefore: 10080 });
  assert.equal((await post("/bookings", form(s))).body.code, "BOOKING_CLOSED");
  await rules({ closeMinutesBefore: 30 });
  gw.down = true;
  const r = await post("/bookings", form(s));
  gw.down = false;
  assert.equal(r.status, 502, JSON.stringify(r.body));
  assert.equal((await call(`/guidance-sessions/${s.id}`)).body.session.bookable, true);
});

await t("no request ever left this computer", async () => {
  assert.deepEqual(blocked, []);
});

server.close();
redisServer.close();
await mongoose.disconnect();
await mongod.stop();
console.log(failures ? `\n${failures} test(s) failed` : "\nAll CA booking tests passed");
process.exit(failures ? 1 : 0);
