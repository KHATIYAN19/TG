/*
  CA admin APIs (integration): real routes over HTTP, in-memory MongoDB, fake Upstash Redis,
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
  CA_FRONTEND_URL: "http://localhost:5175",
  CA_LOGIN_OTP_ROLES: "",
  CA_DEV_LOG_OTP: "false",
  CA_MIN_RESPONSE_MS: "20",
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
const { default: caRoutes } = await import("../../routes/ca/caRoutes.js");
const { CA_ROLES } = await import("../../config/ca/roles.js");
const { default: CaUser } = await import("../../models/ca/CaUser.js");
const { default: CaSession } = await import("../../models/ca/CaSession.js");
const { default: CaAuditLog } = await import("../../models/ca/CaAuditLog.js");
const { hashPassword } = await import("../../utils/authUtils.js");
await Promise.all(Object.values(mongoose.models).map((m) => m.init()));

const app = express();
app.set("trust proxy", 1);
app.use(cookieParser());
app.use(express.json());
app.use("/api/ca", caRoutes);
const server = app.listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const BASE = `http://127.0.0.1:${server.address().port}/api/ca`;

let nextIp = 1;
const call = async (path, { method = "GET", body, token, raw = false } = {}) => {
  const res = await realFetch(BASE + path, {
    method,
    headers: {
      "content-type": "application/json",
      "x-forwarded-for": `10.7.${Math.floor(nextIp / 250)}.${(nextIp++ % 250) + 1}`,
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (raw) return res;
  return { status: res.status, body: await res.json() };
};

const PASS = "Correct#Pass1";
const passwordHash = await hashPassword(PASS);
const make = (email, extra = {}) =>
  CaUser.create({ name: "Test Person", email, passwordHash, countryCode: "+91", mobile: "9876543210", ...extra });
const logIn = (email, password = PASS) => call("/auth/login", { method: "POST", body: { email, password } });
const tokenFor = async (email) => {
  const r = await logIn(email);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.token;
};
const me = (token) => call("/auth/me", { token });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const boss = await make("boss@example.com", { name: "Boss Admin", role: "admin" });
const admin = await tokenFor("boss@example.com");
const A = (path, options = {}) => call(`/admin${path}`, { token: admin, ...options });
const post = (path, body = {}) => A(path, { method: "POST", body });
const actions = async (targetId) => (await A(`/audit-logs?targetId=${targetId}&limit=100`)).body.logs.map((l) => l.action).reverse();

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

await t("every admin route refuses guests, members and partners", async () => {
  await make("member@example.com");
  await make("partner@example.com", { role: "partner" });
  const tokens = [undefined, await tokenFor("member@example.com"), await tokenFor("partner@example.com")];
  const id = String(boss._id);
  const routes = [
    ["GET", "/stats"], ["GET", "/roles"], ["GET", "/audit-logs"], ["GET", "/users"], ["POST", "/users"],
    ["GET", "/users/export"], ["POST", "/users/bulk"], ["GET", `/users/${id}`], ["PATCH", `/users/${id}`],
    ["PATCH", `/users/${id}/role`], ["POST", `/users/${id}/suspend`], ["POST", `/users/${id}/block`],
    ["POST", `/users/${id}/reactivate`], ["DELETE", `/users/${id}`], ["POST", `/users/${id}/restore`],
    ["DELETE", `/users/${id}/permanent`], ["GET", `/users/${id}/sessions`], ["DELETE", `/users/${id}/sessions`],
    ["DELETE", `/users/${id}/sessions/${id}`], ["POST", `/users/${id}/force-password-reset`],
    ["POST", `/users/${id}/unlock-login`], ["DELETE", `/users/${id}/google`], ["POST", `/users/${id}/notes`],
    ["DELETE", `/users/${id}/notes/${id}`],
  ];
  for (const [method, path] of routes) {
    for (const token of tokens) {
      const r = await call(`/admin${path}`, { method, token, body: method === "GET" ? undefined : {} });
      assert.equal(r.status, token ? 403 : 401, `${method} ${path} -> ${r.status}`);
    }
  }
});

await t("an admin cannot suspend, block, delete, demote or reset themselves", async () => {
  const id = String(boss._id);
  const reason = "trying on myself";
  const tries = [
    post(`/users/${id}/suspend`, { days: 1, reason }), post(`/users/${id}/block`, { reason }),
    A(`/users/${id}`, { method: "DELETE", body: { reason } }), A(`/users/${id}/role`, { method: "PATCH", body: { role: "user" } }),
    post(`/users/${id}/force-password-reset`), A(`/users/${id}/sessions`, { method: "DELETE" }),
  ];
  for (const r of await Promise.all(tries)) assert.equal(r.body.code, "SELF_CHANGE", JSON.stringify(r.body));
});

await t("suspend: validates input, logs out at once, tells the owner the end date, hides the reason", async () => {
  const u = await make("susp@example.com");
  const token = await tokenFor(u.email);
  for (const bad of [{}, { days: 3 }, { days: 0, reason: "abc" }, { days: 400, reason: "abc" }, { days: 1, until: "2099-01-01T00:00:00Z", reason: "abc" },
    { until: "2001-01-01T00:00:00Z", reason: "abc" }, { until: "tomorrow", reason: "abc" }]) {
    assert.equal((await post(`/users/${u._id}/suspend`, bad)).body.code, "VALIDATION_ERROR", JSON.stringify(bad));
  }

  const before = sentMail.length;
  const r = await post(`/users/${u._id}/suspend`, { days: 7, reason: "SECRET internal note" });
  assert.equal(r.body.user?.status, "suspended", JSON.stringify(r.body));
  assert.ok(new Date(r.body.user.suspendedUntil) > new Date(Date.now() + 6 * 86400000));
  assert.deepEqual(r.body.user.permissions, []);
  await sleep(100);
  assert.match(sentMail.at(before).subject, /suspended/i);
  assert.ok(!sentMail.at(before).text.includes("SECRET"));

  assert.equal((await me(token)).status, 401);
  const login = await logIn(u.email);
  assert.equal(login.body.code, "ACCOUNT_SUSPENDED");
  assert.ok(login.body.suspendedUntil && !login.body.message.includes("SECRET"));
  assert.equal((await logIn(u.email, "Wrong#Pass1")).body.code, "INVALID_CREDENTIALS", "status is not revealed without the password");
});

await t("suspend: ends by itself; filters follow the end date", async () => {
  const u = await CaUser.findOne({ email: "susp@example.com" });
  const ids = async (status) => (await A(`/users?status=${status}&search=susp@`)).body.users.map((x) => x.id);
  assert.deepEqual(await ids("suspended"), [String(u._id)]);
  assert.deepEqual(await ids("active"), []);

  await CaUser.updateOne({ _id: u._id }, { $set: { suspendedUntil: new Date(Date.now() - 1000) } });
  assert.deepEqual(await ids("suspended"), []);
  assert.deepEqual(await ids("active"), [String(u._id)]);
  const again = await logIn(u.email);
  assert.equal(again.status, 200, JSON.stringify(again.body));
  assert.equal(again.body.user.status, "active");
});

await t("suspend can be extended; block replaces it; reactivate lifts it; notify=false sends nothing", async () => {
  const u = await make("states@example.com");
  await post(`/users/${u._id}/suspend`, { days: 1, reason: "first" });
  const longer = await post(`/users/${u._id}/suspend`, { days: 30, reason: "extended" });
  assert.ok(new Date(longer.body.user.suspendedUntil) > new Date(Date.now() + 29 * 86400000));
  const blocked = await post(`/users/${u._id}/block`, { reason: "worse" });
  assert.equal(blocked.body.user.status, "blocked");
  assert.equal(blocked.body.user.suspendedUntil, null);
  await sleep(100);
  const before = sentMail.length;
  const back = await post(`/users/${u._id}/reactivate`, { notify: false });
  assert.equal(back.body.user.status, "active");
  assert.equal(back.body.user.statusReason, "");
  await sleep(100);
  assert.equal(sentMail.length, before);
  assert.deepEqual(await actions(u._id), ["user.suspended", "user.suspended", "user.blocked", "user.reactivated"]);
});

await t("delete -> restore -> delete -> erase: each step is guarded and erasure masks personal data", async () => {
  const u = await make("gone@example.com", { name: "Gone Person" });
  const token = await tokenFor(u.email);
  const erase = (confirmEmail) => A(`/users/${u._id}/permanent`, { method: "DELETE", body: { confirmEmail, reason: "data request" } });
  const del = () => A(`/users/${u._id}`, { method: "DELETE", body: { reason: "closing it" } });

  assert.equal((await erase(u.email)).body.code, "INVALID_STATE", "an open account cannot be erased");
  assert.equal((await del()).body.user.status, "deleted");
  assert.equal((await me(token)).status, 401);
  assert.equal((await logIn(u.email)).body.code, "ACCOUNT_DELETED");
  assert.equal((await A("/users?search=gone@")).body.total, 0, "hidden from the default list");
  assert.equal((await A("/users?search=gone@&status=deleted")).body.total, 1);
  for (const r of [await post(`/users/${u._id}/block`, { reason: "abc" }), await post(`/users/${u._id}/reactivate`), await A(`/users/${u._id}/role`, { method: "PATCH", body: { role: "partner" } })]) {
    assert.equal(r.body.code, "INVALID_STATE");
  }

  assert.equal((await post(`/users/${u._id}/restore`)).body.user.status, "active");
  assert.equal((await logIn(u.email)).status, 200);
  await A(`/users/${u._id}`, { method: "PATCH", body: { name: "Gone Renamed" } });
  await del();
  assert.equal((await erase("other@example.com")).body.code, "CONFIRMATION_MISMATCH");
  assert.equal((await erase("GONE@example.com ")).status, 200);

  assert.equal(await CaUser.countDocuments({ _id: u._id }), 0);
  assert.equal(await CaSession.countDocuments({ user: u._id }), 0);
  const logs = await CaAuditLog.find({ target: u._id }).lean();
  assert.ok(logs.some((l) => l.action === "user.purged"));
  const text = JSON.stringify(logs);
  assert.ok(!text.includes("gone@example.com") && !text.includes("Gone"), text);
});

await t("user detail: profile, security, lock state and activity; unlock works", async () => {
  const u = await make("detail@example.com");
  for (let i = 0; i < 5; i++) await logIn(u.email, "Wrong#Pass1");
  assert.equal((await logIn(u.email)).body.code, "ACCOUNT_LOCKED");
  let r = await A(`/users/${u._id}`);
  assert.equal(r.body.security.loginLock.locked, true, JSON.stringify(r.body.security));
  assert.ok(r.body.security.loginLock.retryAfter > 0);

  assert.equal((await post(`/users/${u._id}/unlock-login`)).status, 200);
  assert.equal((await logIn(u.email)).status, 200);
  r = await A(`/users/${u._id}`);
  assert.equal(r.body.security.loginLock.locked, false);
  assert.equal(r.body.security.activeSessions, 1);
  assert.equal(r.body.recentActivity[0].action, "user.login_unlocked");
  const text = JSON.stringify(r.body);
  assert.ok(!/passwordHash|trustedDevices|refreshHash|googleId"/.test(text), text);
  assert.equal((await A("/users/nope")).body.code, "INVALID_ID");
  assert.equal((await A("/users/aaaaaaaaaaaaaaaaaaaaaaaa")).body.code, "USER_NOT_FOUND");
});

await t("sessions: list them, end one, end all; one user's session id cannot be used on another", async () => {
  const u = await make("devices@example.com");
  const other = await make("other@example.com");
  const first = await tokenFor(u.email);
  const second = await tokenFor(u.email);
  await tokenFor(other.email);

  const list = await A(`/users/${u._id}/sessions`);
  assert.equal(list.body.sessions.length, 2);
  assert.ok(!JSON.stringify(list.body).includes("refresh"));
  const { id } = list.body.sessions[0];
  assert.equal((await A(`/users/${other._id}/sessions/${id}`, { method: "DELETE" })).body.code, "SESSION_NOT_FOUND");
  assert.equal((await A(`/users/${u._id}/sessions/${id}`, { method: "DELETE" })).status, 200);
  assert.deepEqual([(await me(first)).status, (await me(second)).status].sort(), [200, 401]);

  assert.equal((await A(`/users/${u._id}/sessions`, { method: "DELETE" })).status, 200);
  assert.deepEqual([(await me(first)).status, (await me(second)).status], [401, 401]);
});

await t("force password reset: old password and sessions stop working; reports a mail failure", async () => {
  const u = await make("stolen@example.com");
  const token = await tokenFor(u.email);
  const r = await post(`/users/${u._id}/force-password-reset`);
  assert.equal(r.body.emailSent, true, JSON.stringify(r.body));
  assert.match(sentMail.at(-1).text, /localhost:5175\/forgot-password/);
  assert.equal((await me(token)).status, 401);
  assert.equal((await logIn(u.email)).status, 401);

  mailDown = true;
  assert.equal((await post(`/users/${u._id}/force-password-reset`)).body.emailSent, false);
  mailDown = false;
});

await t("create: invites an account, rejects duplicates, and the invitee sets a password by reset", async () => {
  const r = await post("/users", { name: "New Partner", email: "Invite@Example.com", role: "partner", mobile: "9876543210" });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.user.signupMethod, "invite");
  assert.equal(r.body.user.role, "partner");
  assert.equal(r.body.emailSent, true);
  assert.match(sentMail.at(-1).subject, /account is ready/i);
  assert.equal((await post("/users", { name: "Again", email: "invite@example.com" })).body.code, "ACCOUNT_EXISTS");
  assert.equal((await post("/users", { name: "Bad", email: "bad@example.com", mobile: "12" })).body.code, "VALIDATION_ERROR");

  const f = await call("/auth/password/forgot", { method: "POST", body: { email: "invite@example.com" } });
  const otp = /\b\d{6}\b/.exec(sentMail.at(-1).text)[0];
  const done = await call("/auth/password/reset", { method: "POST", body: { challengeId: f.body.challengeId, otp, password: PASS, confirmPassword: PASS } });
  assert.equal(done.status, 200, JSON.stringify(done.body));
  assert.equal((await logIn("invite@example.com")).status, 200);
});

await t("edit: name and mobile only; email, role and status cannot be changed this way", async () => {
  const u = await make("edit@example.com");
  const patch = (body) => A(`/users/${u._id}`, { method: "PATCH", body });
  for (const bad of [{}, { email: "x@example.com" }, { role: "admin" }, { status: "blocked" }, { name: "Ok Name", passwordHash: "x" }, { mobile: "12" }, { name: "A" }]) {
    assert.equal((await patch(bad)).body.code, "VALIDATION_ERROR", JSON.stringify(bad));
  }
  const r = await patch({ name: "Edited Name", mobile: "91234 56789" });
  assert.equal(r.body.user.name, "Edited Name");
  assert.equal(r.body.user.mobile, "9123456789");
  const log = await CaAuditLog.findOne({ target: u._id, action: "user.updated" });
  assert.deepEqual(log.changes.name, { from: "Test Person", to: "Edited Name" });
});

await t("notes: admins add and delete them; the account holder never sees them", async () => {
  const u = await make("notes@example.com");
  const added = await post(`/users/${u._id}/notes`, { text: "Called on Monday" });
  assert.equal(added.status, 201, JSON.stringify(added.body));
  assert.equal(added.body.note.byName, "Boss Admin");
  assert.equal((await A(`/users/${u._id}`)).body.notes.length, 1);
  assert.ok(!JSON.stringify((await me(await tokenFor(u.email))).body).includes("Monday"));
  assert.ok(!JSON.stringify((await A("/users?search=notes@")).body).includes("Monday"));
  assert.equal((await A(`/users/${u._id}/notes/${added.body.note.id}`, { method: "DELETE" })).status, 200);
  assert.equal((await A(`/users/${u._id}/notes/${added.body.note.id}`, { method: "DELETE" })).body.code, "NOTE_NOT_FOUND");
});

await t("unlink Google", async () => {
  const u = await make("glink@example.com", { googleId: "g-99", googleLinkedAt: new Date() });
  assert.equal((await A(`/users/${u._id}/google`, { method: "DELETE" })).body.user.googleLinked, false);
  assert.equal((await A(`/users/${u._id}/google`, { method: "DELETE" })).body.code, "INVALID_STATE");
});

await t("bulk: same rules per user; one failure does not stop the others", async () => {
  const a = await make("bulk1@example.com");
  const b = await make("bulk2@example.com");
  const ids = [String(a._id), String(boss._id), "aaaaaaaaaaaaaaaaaaaaaaaa", String(b._id), String(a._id)];
  assert.equal((await post("/users/bulk", { action: "block", userIds: ids })).body.code, "VALIDATION_ERROR", "reason needed");
  assert.equal((await post("/users/bulk", { action: "suspend", userIds: ids, reason: "abc" })).body.code, "VALIDATION_ERROR", "days needed");
  assert.equal((await post("/users/bulk", { action: "delete", userIds: ids, reason: "abc" })).body.code, "VALIDATION_ERROR");

  const r = await post("/users/bulk", { action: "block", userIds: ids, reason: "spam accounts" });
  assert.equal(r.body.succeeded, 2, JSON.stringify(r.body));
  assert.deepEqual(r.body.results.map((x) => x.code || "ok"), ["ok", "SELF_CHANGE", "USER_NOT_FOUND", "ok"]);
  assert.equal(await CaUser.countDocuments({ _id: { $in: [a._id, b._id] }, status: "blocked" }), 2);
});

await t("list: filters, sorting, paging and unsafe search text", async () => {
  await make("zed@example.com", { name: "Zed", signupMethod: "google", googleId: "g-zed" });
  const page = await A("/users?limit=3&page=2&sort=email");
  assert.equal(page.body.users.length, 3);
  assert.ok(page.body.pages >= 3);
  assert.equal((await A("/users?googleLinked=true&signupMethod=google")).body.total, 1);
  assert.equal((await A("/users?role=admin")).body.total, 1);
  const today = new Date().toISOString().slice(0, 10);
  assert.ok((await A(`/users?createdFrom=${today}&createdTo=${today}`)).body.total > 5, "a to-date includes that day");
  assert.equal((await A("/users?createdTo=2001-01-01")).body.total, 0);
  assert.equal((await A("/users?search=" + encodeURIComponent(".*"))).body.total, 0);
  assert.equal((await A("/users?search[$ne]=x")).status, 200, "query objects are not interpreted");
  for (const bad of ["limit=1000", "sort=passwordHash", "status=pending", "role=owner", "createdFrom=nope"]) {
    assert.equal((await A(`/users?${bad}`)).body.code, "VALIDATION_ERROR", bad);
  }
});

await t("stats and roles", async () => {
  const { stats } = (await A("/stats")).body;
  assert.equal(stats.byRole.admin, 1);
  assert.ok(stats.byStatus.blocked >= 2);
  assert.equal(stats.total, stats.byStatus.active + stats.byStatus.suspended + stats.byStatus.blocked);
  const roles = (await A("/roles")).body;
  assert.equal(roles.defaultRole, "user");
  assert.equal(roles.roles.find((r) => r.key === "admin").userCount, 1);
  assert.equal(roles.roles.find((r) => r.key === "partner").isStaff, false);
});

await t("export: CSV with formula injection defused, and the export is logged", async () => {
  await make("formula@example.com", { name: '=HYPERLINK("http://evil.example","x")' });
  const res = await call("/admin/users/export?search=formula@", { token: admin, raw: true });
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type"), /text\/csv/);
  assert.match(res.headers.get("content-disposition"), /attachment; filename="ca-users-/);
  const text = await res.text();
  assert.ok(text.includes(`"'=HYPERLINK(""http://evil.example"",""x"")"`), text);
  assert.ok(!text.includes("passwordHash") && !text.includes("$2"));
  assert.equal(await CaAuditLog.countDocuments({ action: "users.exported" }), 1);
});

await t("staff protection: without users:assign-role, an admin account cannot be managed", async () => {
  const { findManageableUser } = await import("../../services/ca/admin/accountActions.js");
  const member = await make("plain@example.com");
  // An actor lacking users:assign-role, like a future support role would.
  const req = { caUser: { _id: "bbbbbbbbbbbbbbbbbbbbbbbb", role: "partner", status: "active" }, params: {} };
  await assert.rejects(findManageableUser(req, String(boss._id)), { code: "FORBIDDEN_TARGET" });
  assert.equal(String((await findManageableUser(req, String(member._id)))._id), String(member._id));
  assert.equal(CA_ROLES.partner.permissions.includes("users:assign-role"), false);
});

await t("two admins acting at once cannot silently overwrite each other", async () => {
  const u = await make("race@example.com");
  const results = await Promise.all([
    post(`/users/${u._id}/block`, { reason: "first admin" }),
    post(`/users/${u._id}/suspend`, { days: 2, reason: "second admin" }),
  ]);
  const saved = await CaUser.findById(u._id);
  const logged = await CaAuditLog.countDocuments({ target: u._id });
  const ok = results.filter((r) => r.status === 200).length;
  assert.ok(ok >= 1 && results.every((r) => r.status === 200 || r.body.code === "CONFLICT"), JSON.stringify(results.map((r) => r.body)));
  assert.equal(logged, ok, "one log row per change that happened");
  assert.ok(["blocked", "suspended"].includes(saved.status));
});

server.close();
redisServer.close();
await mongoose.disconnect();
await mongod.stop();
console.log(failures ? `\n${failures} test(s) failed` : "\nAll CA admin tests passed");
process.exit(failures ? 1 : 0);
