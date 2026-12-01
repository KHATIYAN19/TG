/*
  Kids store auth (integration): real routes over HTTP, in-memory MongoDB, fake Upstash Redis,
  stubbed email provider. Nothing leaves the machine.
  Run: npm run test:kids
*/
import assert from "node:assert/strict";
import redisServer from "./fakeRedis.mjs";

Object.assign(process.env, {
  MONGO_URI: "mongodb://x/x",
  JWT_SECRET: "0123456789012345678901234567890123456789",
  UPSTASH_REDIS_REST_URL: `http://127.0.0.1:${redisServer.address().port}`,
  UPSTASH_REDIS_REST_TOKEN: "fake",
  FRONTEND_URL: "http://localhost:5173",
  COOKIE_SECURE: "false",
  BCRYPT_ROUNDS: "6",
  KIDS_PRODUCT_NAME: "kids",
  KIDS_LOGIN_OTP_ROLES: "admin",
  KIDS_DEV_LOG_OTP: "false",
  KIDS_MIN_RESPONSE_MS: "50",
  KIDS_OTP_COOLDOWN_SECONDS: "1",
  KIDS_OTP_PER_EMAIL_HOUR: "50",
  KIDS_OTP_PER_EMAIL_DAY: "50",
  KIDS_REFRESH_ROTATE_MIN_SECONDS: "1",
  KIDS_REFRESH_GRACE_SECONDS: "1",
  // Mail: Resend only, stubbed below.
  MAIL_PROVIDER: "resend",
  KIDS_MAIL_PROVIDER: "resend", // the store uses SES by default; the orders tests cover that
  RESEND_API_KEY: "re_test",
  MAILTRAP_TOKEN: "",
  AMAZON_ACCESS_KEY_ID: "",
  AWS_ACCESS_KEY_ID: "",
  SQS_EMAIL_QUEUE_NAME: "",
  MAIL_DISABLE_SEND: "false",
  GOOGLE_CLIENT_ID: "",
  KIDS_GOOGLE_CLIENT_ID: "",
});

const sentMail = [];
let mailDown = false;
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  if (String(url).startsWith("https://api.resend.com")) {
    if (mailDown) return new Response(JSON.stringify({ message: "down" }), { status: 500 });
    sentMail.push(JSON.parse(init.body));
    return new Response(JSON.stringify({ id: `r-${sentMail.length}` }), { status: 200 });
  }
  return realFetch(url, init);
};

const { MongoMemoryServer } = await import("mongodb-memory-server");
const mongod = await MongoMemoryServer.create();
const mongoose = (await import("mongoose")).default;
await mongoose.connect(mongod.getUri());

const express = (await import("express")).default;
const cookieParser = (await import("cookie-parser")).default;
const { default: kidsRoutes } = await import("../../routes/kids/kidsRoutes.js");
const { default: KidsUser } = await import("../../models/kids/KidsUser.js");
const { default: KidsSession } = await import("../../models/kids/KidsSession.js");
const { hashPassword } = await import("../../utils/authUtils.js");
await Promise.all(Object.values(mongoose.models).map((m) => m.init()));

const app = express();
app.set("trust proxy", 1);
app.use(cookieParser());
app.use(express.json());
app.use("/api/kids", kidsRoutes);
const server = app.listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const BASE = `http://127.0.0.1:${server.address().port}/api/kids`;

/* A tiny "browser": keeps cookies, has its own IP. */
let nextIp = 1;
const browser = () => {
  const jar = new Map();
  const ip = `10.9.0.${nextIp++}`;
  const call = async (path, { method = "POST", body, token } = {}) => {
    const res = await realFetch(BASE + path, {
      method,
      headers: {
        "content-type": "application/json",
        "x-forwarded-for": ip,
        cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; "),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    for (const line of res.headers.getSetCookie()) {
      const [pair] = line.split(";");
      const at = pair.indexOf("=");
      const [k, v] = [pair.slice(0, at), pair.slice(at + 1)];
      if (v) jar.set(k, v);
      else jar.delete(k);
    }
    return { status: res.status, body: await res.json() };
  };
  return { call, jar };
};

const lastCode = () => /\b\d{6}\b/.exec(sentMail.at(-1).text)[0];
const wrongCode = (code) => (code === "000000" ? "111111" : "000000");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PASS = "Correct#Pass1";
const NEW_PASS = "Brand#NewPass2";
const signupBody = (email, extra = {}) => ({ name: "Asha Parent", email, password: PASS, confirmPassword: PASS, isAdult: true, ...extra });

let failures = 0;
const t = async (name, fn) => {
  try {
    await fn();
    console.log(`PASS  ${name}`);
  } catch (e) {
    failures++;
    console.log(`FAIL  ${name}\n      → ${e.message.split("\n").slice(0, 8).join("\n        ")}`);
  }
};

const register = async (client, email) => {
  const start = await client.call("/auth/signup", { body: signupBody(email) });
  const done = await client.call("/auth/signup/verify", { body: { challengeId: start.body.challengeId, otp: lastCode() } });
  assert.equal(done.status, 201, JSON.stringify(done.body));
  return done.body;
};
const logIn = (client, email, password = PASS) => client.call("/auth/login", { body: { email, password } });
const me = (client, token) => client.call("/auth/me", { method: "GET", token });

await t("signup: validation (adult confirmation, strong + matching password, no role injection)", async () => {
  const c = browser();
  for (const bad of [{ isAdult: false }, { password: "weak", confirmPassword: "weak" }, { confirmPassword: "Other#Pass1" }, { email: "nope" }, { mobile: "12" }]) {
    const r = await c.call("/auth/signup", { body: signupBody("v@example.com", bad) });
    assert.equal(r.status, 400, JSON.stringify(bad));
    assert.equal(r.body.code, "VALIDATION_ERROR");
  }
  const start = await c.call("/auth/signup", { body: signupBody("sneaky@example.com", { role: "admin" }) });
  const done = await c.call("/auth/signup/verify", { body: { challengeId: start.body.challengeId, otp: lastCode() } });
  assert.equal(done.body.user.role, "normal");
});

await t("signup creates the account only after the code; the code works once; me works", async () => {
  const c = browser();
  const start = await c.call("/auth/signup", { body: signupBody("a@example.com", { mobile: "98765 43210" }) });
  assert.equal(start.status, 202, JSON.stringify(start.body));
  assert.equal(await KidsUser.countDocuments({ email: "a@example.com" }), 0, "no account before verification");
  const code = lastCode();
  assert.match(sentMail.at(-1).subject, /kids/);

  const wrong = await c.call("/auth/signup/verify", { body: { challengeId: start.body.challengeId, otp: wrongCode(code) } });
  assert.equal(wrong.body.code, "INVALID_OTP");
  assert.equal(wrong.body.attemptsLeft, 4);

  const done = await c.call("/auth/signup/verify", { body: { challengeId: start.body.challengeId, otp: code } });
  assert.equal(done.status, 201);
  assert.equal(done.body.user.mobile, "9876543210");
  assert.ok(!("passwordHash" in done.body.user));
  assert.ok(c.jar.has("kids_refresh"));

  const again = await c.call("/auth/signup/verify", { body: { challengeId: start.body.challengeId, otp: code } });
  assert.equal(again.body.code, "CHALLENGE_EXPIRED");
  assert.equal((await me(c, done.body.token)).body.user.email, "a@example.com");
});

await t("signup with a registered email answers the same, sends no code and cannot be verified", async () => {
  const c = browser();
  const r = await c.call("/auth/signup", { body: signupBody("a@example.com") });
  assert.equal(r.status, 202);
  assert.match(sentMail.at(-1).subject, /already have an account/i);
  const v = await c.call("/auth/signup/verify", { body: { challengeId: r.body.challengeId, otp: "123456" } });
  assert.equal(v.body.code, "INVALID_OTP");
});

await t("a second signup for the same email cannot swap the password behind the first one", async () => {
  const owner = browser();
  const mine = await owner.call("/auth/signup", { body: signupBody("v2@example.com") });
  const myCode = lastCode();
  await browser().call("/auth/signup", { body: signupBody("v2@example.com", { password: NEW_PASS, confirmPassword: NEW_PASS }) });
  assert.equal((await owner.call("/auth/signup/verify", { body: { challengeId: mine.body.challengeId, otp: myCode } })).status, 201);
  assert.equal((await logIn(browser(), "v2@example.com")).status, 200);
});

await t("code: resend has a cooldown and replaces the old code; 5 wrong tries kill it", async () => {
  const c = browser();
  const s = await c.call("/auth/signup", { body: signupBody("r@example.com") });
  const id = s.body.challengeId;
  const first = lastCode();
  assert.equal((await c.call("/auth/signup/resend", { body: { challengeId: id } })).body.code, "RESEND_COOLDOWN");
  await sleep(1100);
  assert.equal((await c.call("/auth/signup/resend", { body: { challengeId: id } })).status, 200);
  const second = lastCode();
  let used = 0;
  if (first !== second) {
    assert.equal((await c.call("/auth/signup/verify", { body: { challengeId: id, otp: first } })).body.code, "INVALID_OTP");
    used = 1;
  }
  for (let i = used; i < 5; i++) await c.call("/auth/signup/verify", { body: { challengeId: id, otp: wrongCode(second) } });
  assert.equal((await c.call("/auth/signup/verify", { body: { challengeId: id, otp: second } })).body.code, "CHALLENGE_EXPIRED");
});

await t("signup: a mail failure gives a clear error", async () => {
  mailDown = true;
  const r = await browser().call("/auth/signup", { body: signupBody("m@example.com") });
  mailDown = false;
  assert.equal(r.body.code, "MAIL_FAILED");
});

await t("login: unknown email and wrong password are identical, both lock on the 5th try", async () => {
  await register(browser(), "lock@example.com");
  const run = async (email) => {
    const c = browser(), out = [];
    for (let i = 0; i < 6; i++) {
      const r = await logIn(c, email, "Wrong#Pass1");
      out.push({ status: r.status, code: r.body.code, message: r.body.message, left: r.body.attemptsLeft });
    }
    return out;
  };
  const known = await run("lock@example.com");
  assert.deepEqual(await run("ghost@example.com"), known);
  assert.equal(known[4].code, "ACCOUNT_LOCKED");
  assert.equal((await logIn(browser(), "lock@example.com")).status, 429, "correct password is refused while locked");
});

await t("refresh rotates the cookie; a stale copy ends the session; logout signs out at once", async () => {
  const c = browser();
  const { token } = await register(c, "ref@example.com");
  const original = c.jar.get("kids_refresh");
  await sleep(1100);
  assert.equal((await c.call("/auth/refresh")).status, 200);
  assert.notEqual(c.jar.get("kids_refresh"), original);
  await sleep(1100);
  const thief = browser();
  thief.jar.set("kids_refresh", original);
  assert.equal((await thief.call("/auth/refresh")).body.code, "SESSION_EXPIRED");
  assert.equal((await c.call("/auth/refresh")).status, 401, "the whole session is ended");
  assert.equal((await me(c, token)).status, 401);

  const again = await logIn(c, "ref@example.com");
  assert.equal(again.body.requiresOtp, false);
  await c.call("/auth/logout");
  assert.ok(!c.jar.has("kids_refresh"));
  assert.equal((await me(c, again.body.token)).status, 401);
});

await t("logout-all ends every device", async () => {
  const one = browser(), two = browser();
  const a = await register(one, "all@example.com");
  const b = await logIn(two, "all@example.com");
  assert.equal((await one.call("/auth/logout-all", { token: a.token })).status, 200);
  assert.equal((await me(two, b.body.token)).status, 401);
});

await t("forgot password: an unknown email looks identical and sends nothing (resend too)", async () => {
  await register(browser(), "f@example.com");
  const real = await browser().call("/auth/password/forgot", { body: { email: "f@example.com" } });
  const before = sentMail.length;
  const c = browser();
  const fake = await c.call("/auth/password/forgot", { body: { email: "nobody@example.com" } });
  assert.deepEqual(Object.keys(fake.body).sort(), Object.keys(real.body).sort());
  assert.equal(fake.body.message, real.body.message);
  await sleep(1100);
  assert.equal((await c.call("/auth/password/resend", { body: { challengeId: fake.body.challengeId } })).status, 200);
  assert.equal(sentMail.length, before);
  const v = await c.call("/auth/password/reset", { body: { challengeId: fake.body.challengeId, otp: "123456", password: NEW_PASS, confirmPassword: NEW_PASS } });
  assert.equal(v.body.code, "INVALID_OTP");
});

await t("forgot password: a mail outage does not reveal that the account exists", async () => {
  mailDown = true;
  const r = await browser().call("/auth/password/forgot", { body: { email: "f@example.com" } });
  mailDown = false;
  assert.equal(r.status, 200);
});

await t("reset: a weak password keeps the code usable; success ends old sessions and the old password", async () => {
  const c = browser();
  const { token } = await register(c, "reset@example.com");
  const f = await c.call("/auth/password/forgot", { body: { email: "reset@example.com" } });
  const body = { challengeId: f.body.challengeId, otp: lastCode() };
  const reset = (password) => c.call("/auth/password/reset", { body: { ...body, password, confirmPassword: password } });
  assert.equal((await reset("weak")).body.code, "VALIDATION_ERROR");
  assert.equal((await reset(NEW_PASS)).status, 200);
  assert.equal((await me(c, token)).status, 401);
  assert.equal((await logIn(browser(), "reset@example.com")).status, 401);
  assert.equal((await logIn(browser(), "reset@example.com", NEW_PASS)).status, 200);
});

await t("a code from one flow cannot be used in another", async () => {
  await register(browser(), "cross@example.com");
  const c = browser();
  const f = await c.call("/auth/password/forgot", { body: { email: "cross@example.com" } });
  for (const path of ["/auth/login/verify", "/auth/signup/verify"]) {
    assert.equal((await c.call(path, { body: { challengeId: f.body.challengeId, otp: lastCode() } })).body.code, "CHALLENGE_EXPIRED");
  }
});

await t("change password: needs the current one; keeps this device, ends the others", async () => {
  const one = browser(), two = browser();
  const a = await register(one, "chg@example.com");
  const b = await logIn(two, "chg@example.com");
  const change = (currentPassword) =>
    one.call("/auth/password/change", { token: a.token, body: { currentPassword, newPassword: NEW_PASS, confirmPassword: NEW_PASS } });
  assert.equal((await change("Nope#Pass1")).body.code, "WRONG_PASSWORD");
  const ok = await change(PASS);
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal((await me(one, ok.body.token)).status, 200);
  // The browser that changed it stays logged in after a page reload too.
  assert.equal((await one.call("/auth/refresh")).status, 200);
  assert.equal((await me(two, b.body.token)).status, 401);
});

await KidsUser.create({ name: "Boss", email: "admin@example.com", passwordHash: await hashPassword(PASS), role: "admin" });

await t("admin: needs a code on a new browser, not on a remembered one", async () => {
  const c = browser();
  const first = await logIn(c, "admin@example.com");
  assert.equal(first.body.requiresOtp, true);
  assert.ok(!first.body.token && !c.jar.has("kids_refresh"));
  const done = await c.call("/auth/login/verify", { body: { challengeId: first.body.challengeId, otp: lastCode(), rememberDevice: true } });
  assert.equal(done.body.user.role, "admin");
  await c.call("/auth/logout");
  assert.equal((await logIn(c, "admin@example.com")).body.requiresOtp, false);
  assert.equal((await logIn(browser(), "admin@example.com")).body.requiresOtp, true);
});

await t("roles: normal users get 403; admin can list and block; a block is immediate", async () => {
  const user = browser(), admin = browser();
  const u = await register(user, "shopper@example.com");
  assert.equal((await user.call("/admin/users", { method: "GET", token: u.token })).status, 403);
  assert.equal((await browser().call("/admin/users", { method: "GET" })).status, 401);

  const s = await logIn(admin, "admin@example.com");
  const a = await admin.call("/auth/login/verify", { body: { challengeId: s.body.challengeId, otp: lastCode() } });
  const list = await admin.call("/admin/users?search=shopper&limit=5", { method: "GET", token: a.body.token });
  assert.equal(list.body.total, 1, JSON.stringify(list.body));

  const setStatus = (id) => admin.call(`/admin/users/${id}/status`, { method: "PATCH", token: a.body.token, body: { status: "blocked" } });
  assert.equal((await setStatus(a.body.user.id)).body.code, "SELF_CHANGE");
  assert.equal((await setStatus(u.user.id)).status, 200);
  assert.equal((await me(user, u.token)).status, 401);
  assert.equal((await user.call("/auth/refresh")).status, 401);
  assert.equal((await logIn(user, "shopper@example.com")).body.code, "ACCOUNT_BLOCKED");
});

await t("tokens signed with the Target Trek key are rejected", async () => {
  const jwt = (await import("jsonwebtoken")).default;
  const session = await KidsSession.findOne();
  const forged = jwt.sign({ sid: String(session._id) }, process.env.JWT_SECRET, { subject: String(session.user), audience: "kids", issuer: "kids-api" });
  assert.equal((await me(browser(), forged)).body.code, "INVALID_TOKEN");
});

/* Google: the signature check is Google's library, stubbed here; "credential" is just JSON. */
const { OAuth2Client } = await import("google-auth-library");
OAuth2Client.prototype.verifyIdToken = async ({ idToken, audience }) => {
  assert.equal(audience, "kids-test-client");
  const payload = JSON.parse(Buffer.from(idToken, "base64url").toString());
  return { getPayload: () => payload };
};
const googleCred = (email, sub, extra = {}) =>
  Buffer.from(JSON.stringify({ sub, email, email_verified: true, name: "Google Parent", ...extra })).toString("base64url");
const google = (client, ...args) => client.call("/auth/google", { body: { credential: googleCred(...args) } });

await t("google: disabled without a client id; bad or unverified tokens refused", async () => {
  delete process.env.GOOGLE_CLIENT_ID;
  assert.equal((await google(browser(), "g@gmail.com", "s1")).body.code, "GOOGLE_DISABLED");
  process.env.KIDS_GOOGLE_CLIENT_ID = "kids-test-client";
  assert.equal((await browser().call("/auth/google", { body: { credential: "x".repeat(40) } })).body.code, "GOOGLE_TOKEN_INVALID");
  assert.equal((await google(browser(), "g@gmail.com", "s1", { email_verified: false })).body.code, "GOOGLE_EMAIL_UNVERIFIED");
});

await t("google: new person confirms details once, then signs straight in; can set a password later", async () => {
  const c = browser();
  const start = await google(c, "newg@gmail.com", "sub-new");
  assert.equal(start.body.needsDetails, true);
  assert.ok(!start.body.token);
  assert.equal(await KidsUser.countDocuments({ email: "newg@gmail.com" }), 0);

  const body = { challengeId: start.body.challengeId, name: "Asha" };
  assert.equal((await c.call("/auth/google/complete", { body })).body.code, "VALIDATION_ERROR", "adult confirmation required");
  const done = await c.call("/auth/google/complete", { body: { ...body, isAdult: true, role: "admin" } });
  assert.equal(done.status, 201, JSON.stringify(done.body));
  assert.equal(done.body.user.role, "normal");
  assert.equal(done.body.user.hasPassword, false);
  assert.ok(!("googleId" in done.body.user));
  assert.equal((await c.call("/auth/google/complete", { body: { ...body, isAdult: true } })).body.code, "CHALLENGE_EXPIRED");
  assert.equal((await google(browser(), "newg@gmail.com", "sub-new")).body.needsDetails, false);

  const f = await c.call("/auth/password/forgot", { body: { email: "newg@gmail.com" } });
  await c.call("/auth/password/reset", { body: { challengeId: f.body.challengeId, otp: lastCode(), password: NEW_PASS, confirmPassword: NEW_PASS } });
  const login = await logIn(browser(), "newg@gmail.com", NEW_PASS);
  assert.equal(login.body.user.hasPassword, true);
});

await t("google: links an existing account only when safe; never an admin or a blocked user", async () => {
  await register(browser(), "link@gmail.com");
  const linked = await google(browser(), "link@gmail.com", "sub-link");
  assert.equal(linked.body.user.googleLinked, true);
  assert.equal((await google(browser(), "link@gmail.com", "sub-other")).body.code, "GOOGLE_MISMATCH");

  await register(browser(), "own@company.test");
  assert.equal((await google(browser(), "own@company.test", "sub-c")).body.code, "GOOGLE_LINK_NOT_ALLOWED");
  assert.equal((await google(browser(), "own@company.test", "sub-c", { hd: "company.test" })).status, 200);

  assert.equal((await google(browser(), "admin@example.com", "sub-a", { hd: "example.com" })).body.code, "GOOGLE_NOT_ALLOWED");
  await KidsUser.updateOne({ email: "link@gmail.com" }, { status: "blocked" });
  assert.equal((await google(browser(), "link@gmail.com", "sub-link")).body.code, "ACCOUNT_BLOCKED");
});

server.close();
redisServer.close();
await mongoose.disconnect();
await mongod.stop();
console.log(failures ? `\n${failures} test(s) failed` : "\nAll kids auth tests passed");
process.exit(failures ? 1 : 0);
