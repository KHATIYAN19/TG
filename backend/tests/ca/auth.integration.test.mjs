/*
  CA guidance auth (integration): real routes over HTTP, in-memory MongoDB, fake Upstash Redis,
  stubbed email provider. Nothing leaves the machine.
  Run: npm run test:ca
*/
import assert from "node:assert/strict";
import redisServer from "../kids/fakeRedis.mjs";

Object.assign(process.env, {
  MONGO_URI: "mongodb://x/x",
  JWT_SECRET: "0123456789012345678901234567890123456789",
  UPSTASH_REDIS_REST_URL: `http://127.0.0.1:${redisServer.address().port}`,
  UPSTASH_REDIS_REST_TOKEN: "fake",
  FRONTEND_URL: "http://localhost:5173",
  COOKIE_SECURE: "false",
  BCRYPT_ROUNDS: "6",
  CA_PRODUCT_NAME: "Target Trek CA",
  CA_JWT_SECRET: "",
  CA_GOOGLE_CLIENT_ID: "test-client-id",
  CA_LOGIN_OTP_ROLES: "admin",
  CA_DEV_LOG_OTP: "false",
  CA_MIN_RESPONSE_MS: "50",
  CA_OTP_COOLDOWN_SECONDS: "1",
  CA_OTP_PER_EMAIL_HOUR: "50",
  CA_OTP_PER_EMAIL_DAY: "50",
  CA_REFRESH_ROTATE_MIN_SECONDS: "1",
  CA_REFRESH_GRACE_SECONDS: "1",
  // Mail: Resend only, stubbed below.
  MAIL_PROVIDER: "resend",
  RESEND_API_KEY: "re_test",
  MAILTRAP_TOKEN: "",
  AMAZON_ACCESS_KEY_ID: "",
  AWS_ACCESS_KEY_ID: "",
  SQS_EMAIL_QUEUE_NAME: "",
  MAIL_DISABLE_SEND: "false",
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
// Google's signature check is replaced: a "credential" here is plain JSON, anything else is rejected.
const { OAuth2Client } = await import("google-auth-library");
OAuth2Client.prototype.verifyIdToken = async ({ idToken, audience }) => {
  assert.equal(audience, "test-client-id");
  const payload = JSON.parse(idToken);
  return { getPayload: () => payload };
};
const { default: caRoutes } = await import("../../routes/ca/caRoutes.js");
const { caAuth, requireCaPermission } = await import("../../Middleware/caAuth.js");
const { CA_PERMISSIONS, getRole } = await import("../../config/ca/roles.js");
const { default: CaUser } = await import("../../models/ca/CaUser.js");
const { default: CaSession } = await import("../../models/ca/CaSession.js");
const { hashPassword } = await import("../../utils/authUtils.js");
await Promise.all(Object.values(mongoose.models).map((m) => m.init()));

const app = express();
app.set("trust proxy", 1);
app.use(cookieParser());
app.use(express.json());
app.use("/api/ca", caRoutes);
// Stand-in for the session-listing API that comes next.
app.get("/api/ca/probe/sessions", caAuth, requireCaPermission(CA_PERMISSIONS.SESSIONS_MANAGE_OWN), (req, res) =>
  res.json({ success: true })
);
const server = app.listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const BASE = `http://127.0.0.1:${server.address().port}/api/ca`;

/* A tiny "browser": keeps cookies, has its own IP. */
let nextIp = 1;
const browser = () => {
  const jar = new Map();
  const ip = `10.8.0.${nextIp++}`;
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
const signupBody = (email, extra = {}) => ({
  name: "Asha Mentor", email, mobile: "9876543210",
  password: PASS, confirmPassword: PASS, acceptTerms: true, ...extra,
});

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
const probe = (client, token) => client.call("/probe/sessions", { method: "GET", token });

await CaUser.create({
  name: "Boss", email: "admin@example.com", passwordHash: await hashPassword(PASS), role: "admin", status: "active",
});
const adminLogin = async (client = browser()) => {
  const first = await logIn(client, "admin@example.com");
  assert.equal(first.body.requiresOtp, true, JSON.stringify(first.body));
  const done = await client.call("/auth/login/verify", { body: { challengeId: first.body.challengeId, otp: lastCode() } });
  return { client, ...done.body };
};

await t("meta: product name and public Google client id", async () => {
  const r = await browser().call("/meta", { method: "GET" });
  assert.equal(r.body.productName, "Target Trek CA");
  assert.equal(r.body.googleClientId, "test-client-id");
});

await t("signup validation: password, mobile, email and terms are checked", async () => {
  const c = browser();
  for (const bad of [
    { acceptTerms: false }, { password: "weak", confirmPassword: "weak" }, { confirmPassword: "Other#Pass1" },
    { email: "nope" }, { mobile: undefined }, { mobile: "" }, { mobile: "12" }, { name: "A" },
  ]) {
    const r = await c.call("/auth/signup", { body: signupBody("v@example.com", bad) });
    assert.equal(r.status, 400, JSON.stringify(bad));
    assert.equal(r.body.code, "VALIDATION_ERROR");
  }
});

await t("signup: nobody can choose a role, status or permissions", async () => {
  const c = browser();
  const start = await c.call("/auth/signup", {
    body: signupBody("sneaky@example.com", { role: "admin", status: "blocked", permissions: ["users:manage"] }),
  });
  const done = await c.call("/auth/signup/verify", { body: { challengeId: start.body.challengeId, otp: lastCode() } });
  assert.equal(done.body.user.role, "user");
  assert.equal(done.body.user.status, "active");
  assert.deepEqual(done.body.user.permissions, []);
});

await t("signup creates the account only after the code; it is a normal member", async () => {
  const c = browser();
  const start = await c.call("/auth/signup", { body: signupBody("p@example.com") });
  assert.equal(start.status, 202, JSON.stringify(start.body));
  assert.equal(await CaUser.countDocuments({ email: "p@example.com" }), 0);
  const code = lastCode();
  assert.match(sentMail.at(-1).subject, /Target Trek CA/);

  const wrong = await c.call("/auth/signup/verify", { body: { challengeId: start.body.challengeId, otp: wrongCode(code) } });
  assert.equal(wrong.body.attemptsLeft, 4);

  const done = await c.call("/auth/signup/verify", { body: { challengeId: start.body.challengeId, otp: code } });
  assert.equal(done.status, 201);
  assert.equal(done.body.user.role, "user");
  assert.ok(!("passwordHash" in done.body.user) && !("googleId" in done.body.user));
  assert.ok(c.jar.has("ca_refresh"));
  assert.equal((await me(c, done.body.token)).status, 200);
  assert.equal((await probe(c, done.body.token)).body.code, "FORBIDDEN");

  const again = await c.call("/auth/signup/verify", { body: { challengeId: start.body.challengeId, otp: code } });
  assert.equal(again.body.code, "CHALLENGE_EXPIRED");
});

await t("signup with a registered email answers the same, sends no code and cannot be verified", async () => {
  const c = browser();
  const r = await c.call("/auth/signup", { body: signupBody("p@example.com") });
  assert.equal(r.status, 202);
  assert.match(sentMail.at(-1).subject, /already have an account/i);
  const v = await c.call("/auth/signup/verify", { body: { challengeId: r.body.challengeId, otp: "123456" } });
  assert.equal(v.body.code, "INVALID_OTP");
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
  assert.match(sentMail.at(-1).text, /^Hi Asha,/);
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

await t("admin: needs a code on a new browser, not on a remembered one", async () => {
  const c = browser();
  const first = await logIn(c, "admin@example.com");
  assert.equal(first.body.requiresOtp, true);
  assert.ok(!first.body.token && !c.jar.has("ca_refresh"));
  const done = await c.call("/auth/login/verify", { body: { challengeId: first.body.challengeId, otp: lastCode(), rememberDevice: true } });
  assert.equal(done.body.user.role, "admin");
  await c.call("/auth/logout");
  assert.equal((await logIn(c, "admin@example.com")).body.requiresOtp, false);
  assert.equal((await logIn(browser(), "admin@example.com")).body.requiresOtp, true);
});

const patchUser = (a, id, what, body) =>
  a.client.call(`/admin/users/${id}/${what}`, { method: "PATCH", token: a.token, body });

await t("roles: members are refused admin routes; admin makes a partner; the old login ends", async () => {
  const member = browser();
  const m = await register(member, "promote@example.com");
  assert.equal((await member.call("/admin/users", { method: "GET", token: m.token })).status, 403);
  assert.equal(
    (await member.call(`/admin/users/${m.user.id}/role`, { method: "PATCH", token: m.token, body: { role: "admin" } })).status,
    403
  );
  assert.equal((await browser().call("/admin/users", { method: "GET" })).status, 401);

  const a = await adminLogin();
  const list = await a.client.call("/admin/users?role=user&search=promote", { method: "GET", token: a.token });
  assert.equal(list.body.total, 1, JSON.stringify(list.body));

  const before = sentMail.length;
  const ok = await patchUser(a, m.user.id, "role", { role: "partner", reason: "verified" });
  assert.equal(ok.body.user?.role, "partner", JSON.stringify(ok.body));
  await sleep(100);
  assert.equal(sentMail.length, before + 1);
  assert.match(sentMail.at(-1).subject, /role has changed/i);

  assert.equal((await me(member, m.token)).status, 401);
  assert.equal((await member.call("/auth/refresh")).status, 401);
  const again = await logIn(member, "promote@example.com");
  assert.deepEqual(again.body.user.permissions, ["sessions:manage-own"]);
  assert.equal((await probe(member, again.body.token)).status, 200);

  const history = await a.client.call(`/admin/audit-logs?action=user.role_changed&targetId=${m.user.id}`, { method: "GET", token: a.token });
  assert.deepEqual(history.body.logs[0].changes, { role: { from: "user", to: "partner" } });
  assert.equal(history.body.logs[0].actor, a.user.id);
});

await t("roles: a new admin needs a login code; bad roles and self-changes are refused", async () => {
  const m = await register(browser(), "newadmin@example.com");
  const a = await adminLogin();
  for (const role of ["owner", "__proto__", "constructor", undefined]) {
    assert.equal((await patchUser(a, m.user.id, "role", { role })).body.code, "VALIDATION_ERROR", String(role));
  }
  assert.equal((await patchUser(a, a.user.id, "role", { role: "user" })).body.code, "SELF_CHANGE");
  assert.equal((await patchUser(a, "not-an-id", "role", { role: "user" })).body.code, "INVALID_ID");
  assert.equal((await patchUser(a, m.user.id, "role", { role: "admin" })).status, 200);
  assert.equal((await logIn(browser(), "newadmin@example.com")).body.requiresOtp, true);
});

await t("block is immediate; reactivate restores login; admin cannot block themselves", async () => {
  const member = browser();
  const m = await register(member, "block@example.com");
  const a = await adminLogin();
  const act = (id, what) => a.client.call(`/admin/users/${id}/${what}`, { token: a.token, body: { reason: "test reason" } });

  assert.equal((await act(a.user.id, "block")).body.code, "SELF_CHANGE");
  assert.equal((await act(m.user.id, "block")).status, 200);
  assert.equal((await me(member, m.token)).status, 401);
  assert.equal((await member.call("/auth/refresh")).status, 401);
  assert.equal((await logIn(member, "block@example.com")).body.code, "ACCOUNT_BLOCKED");

  assert.equal((await act(m.user.id, "reactivate")).status, 200);
  assert.equal((await logIn(member, "block@example.com")).status, 200);
});

await t("admin: role list comes from the registry", async () => {
  const a = await adminLogin();
  const r = await a.client.call("/admin/roles", { method: "GET", token: a.token });
  assert.deepEqual(r.body.roles.map((x) => x.key).sort(), ["admin", "partner", "user"]);
});

/* ---------- Google (token verification is stubbed: the "credential" is JSON) ---------- */
const credential = (claims) => JSON.stringify({ email_verified: true, name: "Gita Google", ...claims });
const google = (client, claims) => client.call("/auth/google", { body: { credential: credential(claims) } });
const completeBody = (signupToken, extra = {}) => ({ signupToken, name: "Gita Google", mobile: "9876543210", acceptTerms: true, ...extra });

await t("google: a new person completes their profile, becomes a member, then signs in directly", async () => {
  const c = browser();
  const first = await google(c, { sub: "g-1", email: "gita@gmail.com" });
  assert.equal(first.body.needsProfile, true, JSON.stringify(first.body));
  assert.equal(first.body.email, "gita@gmail.com");
  assert.ok(!c.jar.has("ca_refresh"));
  assert.equal(await CaUser.countDocuments({ email: "gita@gmail.com" }), 0);

  const bad = await c.call("/auth/google/complete", { body: completeBody(first.body.signupToken, { mobile: "12" }) });
  assert.equal(bad.body.code, "VALIDATION_ERROR");

  const done = await c.call("/auth/google/complete", {
    body: completeBody(first.body.signupToken, { role: "admin", email: "evil@example.com" }),
  });
  assert.equal(done.status, 201, JSON.stringify(done.body));
  assert.equal(done.body.user.email, "gita@gmail.com");
  assert.equal(done.body.user.role, "user");
  assert.equal(done.body.user.googleLinked, true);
  assert.ok(c.jar.has("ca_refresh"));

  const replay = await c.call("/auth/google/complete", { body: completeBody(first.body.signupToken) });
  assert.equal(replay.body.code, "SIGNUP_EXPIRED");

  const next = await google(browser(), { sub: "g-1", email: "gita@gmail.com" });
  assert.equal(next.body.needsProfile, false);
  assert.ok(next.body.token);
});

await t("google: links an existing Gmail account; refuses unsafe, mismatched, unverified and forged logins", async () => {
  await register(browser(), "linkme@gmail.com");
  const linked = await google(browser(), { sub: "g-2", email: "linkme@gmail.com" });
  assert.equal(linked.body.user?.googleLinked, true, JSON.stringify(linked.body));
  assert.equal((await logIn(browser(), "linkme@gmail.com")).status, 200, "password still works");

  assert.equal((await google(browser(), { sub: "g-other", email: "linkme@gmail.com" })).body.code, "GOOGLE_MISMATCH");

  await register(browser(), "work@company.example");
  assert.equal((await google(browser(), { sub: "g-3", email: "work@company.example" })).body.code, "GOOGLE_LINK_UNSAFE");
  assert.equal((await google(browser(), { sub: "g-3", email: "work@company.example", hd: "company.example" })).status, 200);

  assert.equal((await google(browser(), { sub: "g-4", email: "u@gmail.com", email_verified: false })).body.code, "GOOGLE_EMAIL_UNVERIFIED");
  const forged = await browser().call("/auth/google", { body: { credential: "not-a-real-google-token-at-all" } });
  assert.equal(forged.body.code, "GOOGLE_TOKEN_INVALID");
});

await t("google: never opens an admin or blocked account", async () => {
  assert.equal((await google(browser(), { sub: "g-5", email: "admin@example.com", hd: "example.com" })).body.code, "GOOGLE_NOT_ALLOWED");

  // Promoted after linking Google: Google stops working for that account.
  const a = await adminLogin();
  const linked = await CaUser.findOne({ email: "gita@gmail.com" });
  await patchUser(a, String(linked._id), "role", { role: "admin" });
  assert.equal((await google(browser(), { sub: "g-1", email: "gita@gmail.com" })).body.code, "GOOGLE_NOT_ALLOWED");

  await patchUser(a, String(linked._id), "role", { role: "user" });
  await a.client.call(`/admin/users/${linked._id}/block`, { token: a.token, body: { reason: "test reason" } });
  assert.equal((await google(browser(), { sub: "g-1", email: "gita@gmail.com" })).body.code, "ACCOUNT_BLOCKED");
});

await t("an account whose role left the registry cannot sign in", async () => {
  assert.equal(getRole("ghost"), null);
  const p = await register(browser(), "orphan@example.com");
  await CaUser.collection.updateOne({ email: "orphan@example.com" }, { $set: { role: "ghost" } });
  assert.equal((await me(browser(), p.token)).status, 401);
  assert.equal((await logIn(browser(), "orphan@example.com")).status, 403);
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
  assert.equal((await logIn(browser(), "lock@example.com")).status, 429);
});

await t("refresh rotates the cookie; a stale copy ends the session; logout signs out at once", async () => {
  const c = browser();
  const { token } = await register(c, "ref@example.com");
  const original = c.jar.get("ca_refresh");
  await sleep(1100);
  assert.equal((await c.call("/auth/refresh")).status, 200);
  assert.notEqual(c.jar.get("ca_refresh"), original);
  await sleep(1100);
  const thief = browser();
  thief.jar.set("ca_refresh", original);
  assert.equal((await thief.call("/auth/refresh")).body.code, "SESSION_EXPIRED");
  assert.equal((await c.call("/auth/refresh")).status, 401);
  assert.equal((await me(c, token)).status, 401);

  const again = await logIn(c, "ref@example.com");
  assert.equal(again.body.requiresOtp, false);
  await c.call("/auth/logout");
  assert.ok(!c.jar.has("ca_refresh"));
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
  assert.equal((await reset(NEW_PASS)).body.code, "CHALLENGE_EXPIRED");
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
  assert.equal((await me(two, b.body.token)).status, 401);
});

await t("tokens signed with another key are rejected", async () => {
  const jwt = (await import("jsonwebtoken")).default;
  const session = await CaSession.findOne();
  const forged = jwt.sign({ sid: String(session._id) }, process.env.JWT_SECRET, { subject: String(session.user), audience: "ca", issuer: "ca-api" });
  assert.equal((await me(browser(), forged)).body.code, "INVALID_TOKEN");
});

server.close();
redisServer.close();
await mongoose.disconnect();
await mongod.stop();
console.log(failures ? `\n${failures} test(s) failed` : "\nAll CA auth tests passed");
process.exit(failures ? 1 : 0);
