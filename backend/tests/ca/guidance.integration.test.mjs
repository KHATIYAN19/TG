/*
  CA guidance sessions (integration): real routes over HTTP, in-memory MongoDB, fake Upstash Redis,
  stubbed email provider. Nothing leaves the machine.
  Run: npm run test:ca
*/
import assert from "node:assert/strict";
import redisServer from "../kids/fakeRedis.mjs";
import { guideInput, storedGuide } from "./fixtures.mjs";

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
  CA_LOGIN_OTP_ROLES: "",
  CA_DEV_LOG_OTP: "false",
  MAIL_PROVIDER: "resend",
  RESEND_API_KEY: "re_test",
  MAILTRAP_TOKEN: "",
  AMAZON_ACCESS_KEY_ID: "",
  AWS_ACCESS_KEY_ID: "",
  SQS_EMAIL_QUEUE_NAME: "",
  MAIL_DISABLE_SEND: "false",
});

const sentMail = [];
const realFetch = globalThis.fetch;
const outside = [];
globalThis.fetch = async (url, init = {}) => {
  if (String(url).startsWith("https://api.resend.com")) {
    sentMail.push(JSON.parse(init.body));
    return new Response(JSON.stringify({ id: `r-${sentMail.length}` }), { status: 200 });
  }
  if (!String(url).startsWith("http://127.0.0.1")) outside.push(String(url));
  return realFetch(url, init);
};

const { MongoMemoryServer } = await import("mongodb-memory-server");
const mongod = await MongoMemoryServer.create();
const mongoose = (await import("mongoose")).default;
await mongoose.connect(mongod.getUri());

const express = (await import("express")).default;
const cookieParser = (await import("cookie-parser")).default;
const { default: caRoutes } = await import("../../routes/ca/caRoutes.js");
const { default: CaUser } = await import("../../models/ca/CaUser.js");
const { default: CaGuidanceSession } = await import("../../models/ca/CaGuidanceSession.js");
const { default: CaGuidanceSettings } = await import("../../models/ca/CaGuidanceSettings.js");
const { default: CaAuditLog } = await import("../../models/ca/CaAuditLog.js");
const { checkMeetingUrl, PROVIDER_KEYS } = await import("../../services/ca/guidance/meetingUrl.js");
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
const call = async (path, { method = "GET", body, token } = {}) => {
  const res = await realFetch(BASE + path, {
    method,
    headers: {
      "content-type": "application/json",
      "x-forwarded-for": `10.6.${Math.floor(nextIp / 250)}.${(nextIp++ % 250) + 1}`,
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json() };
};

const PASS = "Correct#Pass1";
const passwordHash = await hashPassword(PASS);
let people = 0;
/* A fresh account, signed in. */
const person = async (role, name = `Person ${++people}`) => {
  const email = `${role}${++people}@example.com`;
  // Hosts come with a CA record, which creating sessions requires.
  const user = await CaUser.create({ name, email, passwordHash, role, guideProfile: role === "user" ? null : storedGuide() });
  const login = await call("/auth/login", { method: "POST", body: { email, password: PASS } });
  assert.equal(login.status, 200, JSON.stringify(login.body));
  const token = login.body.token;
  const as = (path, method = "GET", body) => call(path, { method, token, body });
  return { user, id: String(user._id), email, token, as };
};

const admin = await person("admin", "Boss Admin");
const A = (path, method, body) => admin.as(`/admin${path}`, method, body);

let slot = 0;
let rooms = 0;
const HOUR = 3600000;
/* Every call gets its own day and its own meeting room, unless the test sets them. */
const startIn = (hours) => new Date(Date.now() + hours * HOUR).toISOString();
const room = () => {
  const n = String(++rooms).padStart(4, "0").replace(/\d/g, (d) => "abcdefghij"[d]);
  return `https://meet.google.com/abc-${n}-xyz`;
};
const sessionBody = (extra = {}) => ({
  title: "Intermediate study plan",
  description: "We will build a week by week study plan together and look at the common mistakes students make.",
  category: "study_planning",
  caLevels: ["intermediate"],
  startsAt: startIn(48 + 24 * ++slot),
  durationMinutes: 60,
  meeting: { url: room(), passcode: "9911", instructions: "Join five minutes early" },
  ...extra,
});
const createAs = (who, extra) => who.as("/host/guidance-sessions", "POST", sessionBody(extra));
const created = async (who, extra) => {
  const r = await createAs(who, extra);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.session;
};
const move = (who, id, what, body = {}) => who.as(`/host/guidance-sessions/${id}/${what}`, "POST", body);
const edit = (who, id, body) => who.as(`/host/guidance-sessions/${id}`, "PATCH", body);
const adminDo = (id, what, body = {}) => A(`/guidance-sessions/${id}/${what}`, "POST", body);
const publicIds = async (query = "") => (await call(`/guidance-sessions?limit=50${query}`)).body.sessions.map((s) => s.id);
const settings = (changes) => A("/guidance-settings", "PUT", changes);
/* A published session of this host. */
const published = async (who, extra) => {
  const s = await created(who, { ...extra, submit: true });
  const r = await adminDo(s.id, "approve", { revision: s.revision });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.session;
};

let failures = 0;
const t = async (name, fn) => {
  try {
    await CaGuidanceSettings.deleteMany({});
    await fn();
    console.log(`PASS  ${name}`);
  } catch (e) {
    failures++;
    console.log(`FAIL  ${name}\n      → ${e.message.split("\n").slice(0, 8).join("\n        ")}`);
  }
};

await t("meeting links: real meeting links pass; look-alikes, host links and unsafe links fail", async () => {
  const rules = { allowedProviders: PROVIDER_KEYS, extraMeetingDomains: ["meet.mycompany.com"] };
  const good = [
    "https://meet.google.com/abc-defg-hij", "https://us05web.zoom.us/j/1234567890?pwd=abc", "https://zoom.us/my/asha.mentor",
    "https://teams.microsoft.com/l/meetup-join/19%3ameeting_abc%40thread.v2/0?context=x", "https://teams.live.com/meet/9876543210",
    "https://acme.webex.com/meet/asha", "https://meet.jit.si/ca-guidance-room", "https://meet.mycompany.com/room/42",
    "  https://MEET.GOOGLE.COM/abc-defg-hij  ",
  ];
  for (const url of good) assert.equal(checkMeetingUrl(url, rules).valid, true, url);
  const bad = [
    "", "meet.google.com/abc-defg-hij", "http://meet.google.com/abc-defg-hij", "javascript:alert(1)",
    "https://meet.google.com.evil.com/abc-defg-hij", "https://evil.com/meet.google.com/abc-defg-hij",
    "https://meet.google.com@evil.com/abc-defg-hij", "https://user:pw@meet.google.com/abc-defg-hij",
    "https://meet.google.com:8443/abc-defg-hij", "https://evilzoom.us/j/1234567890", "https://mееt.google.com/abc-defg-hij",
    "https://meet.google.com\\@evil.com/abc-defg-hij", "https://meet.google.com/abc defg", "https://meet.google.com/",
    "https://meet.google.com/new", "https://zoom.us/s/1234567890", "https://zoom.us/j/1234567890?zak=secret",
    "https://www.google.com/url?q=https://evil.com", "https://sub.meet.mycompany.com/room", "https://meet.mycompany.com/",
    "https://127.0.0.1/room", "https://bit.ly/abc",
  ];
  for (const url of bad) assert.equal(checkMeetingUrl(url, rules).valid, false, url);
  assert.match(checkMeetingUrl("https://zoom.us/s/1234567890", rules).message, /HOST link/);
  assert.equal(checkMeetingUrl("https://meet.jit.si/ca-guidance-room", { allowedProviders: ["zoom"] }).valid, false);
});

await t("eligibility: members cannot host; partners can; admin switches and limits apply", async () => {
  const member = await person("user");
  let e = await member.as("/host/eligibility");
  assert.equal(e.body.canCreate, false);
  assert.equal(e.body.blockers[0].code, "NO_PERMISSION");
  assert.equal((await createAs(member)).status, 403);
  assert.equal((await call("/host/eligibility")).status, 401);

  const host = await person("partner");
  e = await host.as("/host/eligibility");
  assert.deepEqual([e.body.canCreate, e.body.requiresReview, e.body.allowPaid, e.body.maxOpenSessions], [true, true, false, 100]);
  assert.deepEqual(e.body.meetingProviders.map((p) => p.key), ["google_meet", "zoom", "teams"]);

  await settings({ creationEnabled: false });
  assert.equal((await host.as("/host/eligibility")).body.blockers[0].code, "CREATION_PAUSED");
  assert.equal((await createAs(host)).body.code, "CREATION_PAUSED");
  await settings({ creationEnabled: true });

  await A(`/hosts/${host.id}/access`, "PUT", { canCreate: false, reason: "complaints" });
  assert.equal((await createAs(host)).body.code, "HOSTING_DISABLED");
  await A(`/hosts/${host.id}/access`, "PUT", { canCreate: null, maxOpenSessions: 1 });
  await created(host);
  assert.equal((await createAs(host)).body.code, "LIMIT_REACHED");
  assert.equal((await host.as("/host/eligibility")).body.remaining, 0);
});

await t("create: validation is strict and a host cannot set status, host or review flags", async () => {
  const host = await person("partner");
  const bad = [
    { title: "Hi" }, { description: "too short" }, { category: "nope" }, { caLevels: [] },
    // Removed fields are now refused like any other unknown field.
    { sessionType: "group" }, { capacity: 5 }, { summary: "x".repeat(30) }, { whoIsItFor: "anyone" }, { tags: ["a"] },
    { agenda: ["x"] }, { languages: ["english"] }, { prerequisites: "none" }, { timezone: "Asia/Kolkata" },
    { durationMinutes: 5 }, { durationMinutes: 600 },
    { startsAt: "2026-12-01 10:00" }, { startsAt: "2026-12-01T10:00:00" }, { startsAt: startIn(-1) }, { startsAt: startIn(24 * 400) },
    { priceInr: -1 }, { priceInr: 10.5 }, { meeting: { url: "https://evil.com/x" } },
    { meeting: { url: room(), verifiedAt: startIn(0) } }, { status: "published" }, { host: admin.id }, { hostId: admin.id },
    { publish: true },
  ];
  for (const extra of bad) {
    const r = await createAs(host, extra);
    assert.ok(r.status === 400, `${JSON.stringify(extra)} -> ${r.status} ${r.body.code}`);
  }
  assert.equal(await CaGuidanceSession.countDocuments({ host: host.id }), 0);

  const s = await created(host, { title: "  One to one\u0000 mentoring‮  " });
  assert.ok(s.capacity === undefined && s.sessionType === undefined, "one slot is always one student");
  assert.equal(s.title, "One to one mentoring");
  assert.equal(s.status, undefined);
  assert.equal(s.state, "draft");
  assert.equal(new Date(s.endsAt) - new Date(s.startsAt), 60 * 60000);
  assert.deepEqual([s.actions.submit, s.actions.edit, s.actions.cancel], [true, true, false]);
});

await t("review: draft -> submit -> approve; public only after approval and never with the meeting link", async () => {
  const host = await person("partner", "Asha Mentor");
  const draft = await created(host, { meeting: undefined });
  assert.equal((await move(host, draft.id, "submit")).body.code, "MEETING_URL_REQUIRED");
  await edit(host, draft.id, { meeting: { url: room(), passcode: "SECRETPASS", instructions: "SECRET INSTRUCTIONS" } });
  const waiting = (await move(host, draft.id, "submit")).body.session;
  assert.equal(waiting.state, "pending_review");
  assert.ok(!(await publicIds()).includes(draft.id));
  assert.equal((await call(`/guidance-sessions/${draft.id}`)).status, 404);

  assert.equal((await adminDo(draft.id, "approve")).body.code, "VALIDATION_ERROR", "revision is required");
  assert.equal((await adminDo(draft.id, "approve", { revision: waiting.revision - 1 })).body.code, "CONFLICT");
  const mails = sentMail.length;
  const ok = await adminDo(draft.id, "approve", { revision: waiting.revision });
  assert.equal(ok.body.session?.state, "published", JSON.stringify(ok.body));
  await new Promise((r) => setTimeout(r, 80));
  assert.match(sentMail.at(mails).subject, /published/i);

  assert.ok((await publicIds()).includes(draft.id));
  const detail = await call(`/guidance-sessions/${ok.body.session.slug}`);
  assert.equal(detail.body.session.host, undefined, "no host block at all");
  assert.equal(detail.body.session.guide.headline, "Cleared CA Final in the first attempt");
  assert.equal(detail.body.session.meetingPlatform, "Google Meet");
  for (const body of [detail.body, (await call("/guidance-sessions?limit=50")).body]) {
    const text = JSON.stringify(body);
    for (const secret of ["meet.google.com", "SECRETPASS", "SECRET INSTRUCTIONS", host.email, "Asha Mentor", host.id, "statusNote", "revision"]) {
      assert.ok(!text.includes(secret), `public answer leaks ${secret}`);
    }
  }
});

await t("approval cannot be tricked: the host changing the link after the admin looked causes CONFLICT", async () => {
  const host = await person("partner");
  const seen = await created(host, { submit: true });
  await edit(host, seen.id, { meeting: { url: room() } });
  assert.equal((await adminDo(seen.id, "approve", { revision: seen.revision })).body.code, "CONFLICT");
});

await t("reject shows the host why; they fix it and submit again", async () => {
  const host = await person("partner");
  const s = await created(host, { submit: true });
  assert.equal((await adminDo(s.id, "reject")).body.code, "VALIDATION_ERROR");
  await adminDo(s.id, "reject", { reason: "Add a clearer agenda" });
  const mine = (await host.as(`/host/guidance-sessions/${s.id}`)).body.session;
  assert.deepEqual([mine.state, mine.statusNote], ["rejected", "Add a clearer agenda"]);
  await edit(host, s.id, { description: "A clearer description of what we can talk about in this slot." });
  const again = (await move(host, s.id, "submit")).body.session;
  assert.deepEqual([again.state, again.statusNote], ["pending_review", ""]);
});

await t("editing a published session: rescheduling stays public, changing content or link needs review", async () => {
  const host = await person("partner");
  const s = await published(host);
  let r = await edit(host, s.id, { startsAt: startIn(24 * 150), durationMinutes: 90 });
  assert.equal(r.body.session?.state, "published", JSON.stringify(r.body));
  assert.equal(new Date(r.body.session.endsAt) - new Date(r.body.session.startsAt), 90 * 60000);

  r = await edit(host, s.id, { title: "Intermediate study plan" });
  assert.equal(r.body.session.state, "published", "an unchanged value is not a change");

  for (const change of [{ title: "Totally different topic" }, { priceInr: 0, meeting: { url: room() } }, { meeting: { instructions: "Pay me first" } }]) {
    const fresh = await published(host);
    const after = await edit(host, fresh.id, change);
    assert.equal(after.body.session?.state, "pending_review", `${JSON.stringify(change)} ${JSON.stringify(after.body)}`);
    assert.ok(!(await publicIds()).includes(fresh.id));
  }

  await A(`/hosts/${host.id}/access`, "PUT", { requiresReview: false });
  const trusted = await created(host, { submit: true });
  assert.equal(trusted.state, "published", "a trusted host publishes directly");
  assert.equal((await edit(host, trusted.id, { title: "Updated by trusted host" })).body.session.state, "published");
  assert.equal((await edit(host, trusted.id, { meeting: null })).body.code, "MEETING_URL_REQUIRED");
});

await t("time: lead time, overlap per host and one meeting room per time slot", async () => {
  const host = await person("partner");
  const other = await person("partner");
  assert.equal((await createAs(host, { startsAt: startIn(0.5), submit: true })).body.code, "INVALID_TIME");

  const at = startIn(24 * 100);
  const url = room();
  await published(host, { startsAt: at, durationMinutes: 60, meeting: { url } });
  const halfLater = new Date(new Date(at).getTime() + 30 * 60000).toISOString();
  assert.equal((await createAs(host, { startsAt: halfLater, submit: true })).body.code, "TIME_CONFLICT");
  const draft = await created(host, { startsAt: halfLater }); // drafts do not hold a slot
  assert.equal((await move(host, draft.id, "submit")).body.code, "TIME_CONFLICT");
  const backToBack = new Date(new Date(at).getTime() + 60 * 60000).toISOString();
  await created(host, { startsAt: backToBack, submit: true });

  const clash = await createAs(other, { startsAt: at, meeting: { url }, submit: true });
  assert.equal(clash.body.code, "MEETING_URL_IN_USE");
  assert.ok(!clash.body.message.includes("study plan"), "another host's session title is not revealed");
});

await t("two requests at once cannot both book the same time", async () => {
  const host = await person("partner");
  const at = startIn(24 * 120);
  const results = await Promise.all([1, 2, 3, 4].map(() => createAs(host, { startsAt: at, submit: true })));
  assert.equal(results.filter((r) => r.status === 201).length, 1, JSON.stringify(results.map((r) => r.body.code || r.status)));
  assert.ok(results.every((r) => r.status === 201 || ["BUSY", "TIME_CONFLICT"].includes(r.body.code)));
});

await t("paid sessions need the admin's permission and respect the price cap", async () => {
  const host = await person("partner");
  assert.equal((await createAs(host, { priceInr: 500 })).body.code, "PAID_NOT_ALLOWED");
  await A(`/hosts/${host.id}/access`, "PUT", { allowPaid: true });
  assert.equal((await createAs(host, { priceInr: 9000 })).body.code, "PRICE_TOO_HIGH");
  const s = await created(host, { priceInr: 500 });
  assert.equal(s.isFree, false);
  await A(`/hosts/${host.id}/access`, "PUT", { allowPaid: false });
  assert.equal((await move(host, s.id, "submit")).body.code, "PAID_NOT_ALLOWED", "checked again at submit");
});

await t("meeting services: the admin's list is enforced, also at approval; custom domains work", async () => {
  const host = await person("partner");
  assert.equal((await host.as("/host/meeting-url/check", "POST", { url: "https://meet.jit.si/ca-guidance-room" })).body.valid, false);
  const s = await created(host, { submit: true });
  await settings({ allowedProviders: ["zoom"] });
  assert.equal((await adminDo(s.id, "approve", { revision: s.revision })).body.code, "INVALID_MEETING_URL");
  await settings({ extraMeetingDomains: ["meet.mycompany.com"] });
  const custom = await created(host, { meeting: { url: "https://meet.mycompany.com/ca/7" } });
  assert.equal(custom.meeting.provider, "custom");
  assert.equal((await settings({ allowedProviders: [], extraMeetingDomains: [] })).body.code, "VALIDATION_ERROR");
  for (const bad of ["https://x.com", "localhost", "127.0.0.1", "a b.com"]) {
    assert.equal((await settings({ extraMeetingDomains: [bad] })).body.code, "VALIDATION_ERROR", bad);
  }
});

await t("a host can never see or touch another host's session", async () => {
  const owner = await person("partner");
  const thief = await person("partner");
  const s = await created(owner);
  const tries = [
    thief.as(`/host/guidance-sessions/${s.id}`), edit(thief, s.id, { title: "Hijacked title" }),
    thief.as(`/host/guidance-sessions/${s.id}`, "DELETE"), move(thief, s.id, "submit"), move(thief, s.id, "unpublish"),
    move(thief, s.id, "withdraw"), move(thief, s.id, "cancel", { reason: "abc" }), move(thief, s.id, "duplicate", { startsAt: startIn(500) }),
  ];
  for (const r of await Promise.all(tries)) assert.equal(r.body.code, "SESSION_NOT_FOUND", JSON.stringify(r.body));
  assert.equal((await thief.as("/host/guidance-sessions")).body.total, 0);
  assert.equal((await thief.as("/admin/guidance-sessions")).status, 403);
});

await t("host: withdraw, unpublish, cancel, delete and duplicate follow the rules", async () => {
  const host = await person("partner");
  const s = await published(host);
  assert.equal((await host.as(`/host/guidance-sessions/${s.id}`, "DELETE")).body.code, "INVALID_STATE");
  assert.equal((await move(host, s.id, "submit")).body.code, "INVALID_STATE");
  assert.equal((await move(host, s.id, "unpublish")).body.session.state, "draft");
  assert.ok(!(await publicIds()).includes(s.id));
  await move(host, s.id, "submit");
  assert.equal((await move(host, s.id, "withdraw")).body.session.state, "draft");

  const live = await published(host);
  assert.equal((await move(host, live.id, "cancel")).body.code, "VALIDATION_ERROR");
  assert.equal((await move(host, live.id, "cancel", { reason: "I am unwell" })).body.session.state, "cancelled");
  assert.equal((await edit(host, live.id, { title: "Edit after cancel" })).body.code, "INVALID_STATE");
  const copy = await move(host, live.id, "duplicate", { startsAt: startIn(24 * 160) });
  assert.equal(copy.body.session?.state, "draft", JSON.stringify(copy.body));
  assert.notEqual(copy.body.session.slug, live.slug);
  assert.equal((await host.as(`/host/guidance-sessions/${live.id}`, "DELETE")).status, 200);
  assert.equal((await host.as(`/host/guidance-sessions/${live.id}`)).status, 404);
});

await t("finished and running sessions: hidden when over; locked for the host once started", async () => {
  const host = await person("partner");
  const s = await published(host);
  await CaGuidanceSession.updateOne({ _id: s.id }, { $set: { startsAt: new Date(Date.now() - 60000), endsAt: new Date(Date.now() + HOUR) } });
  assert.ok(!(await publicIds()).includes(s.id), "a slot that has started is no longer available");
  assert.equal((await call(`/guidance-sessions/${s.id}`)).body.session.bookable, false);
  assert.equal((await edit(host, s.id, { title: "Change while running" })).body.code, "INVALID_STATE");
  await CaGuidanceSession.updateOne({ _id: s.id }, { $set: { endsAt: new Date(Date.now() - 1000) } });
  assert.ok(!(await publicIds()).includes(s.id));
  assert.equal((await host.as("/host/guidance-sessions?state=completed")).body.total, 1);
  assert.equal((await move(host, s.id, "cancel", { reason: "abc" })).body.code, "INVALID_STATE");
});

await t("suspend, block or demote a host: their sessions leave public view, and return when restored", async () => {
  const host = await person("partner");
  const s = await published(host);
  const visible = async () => (await publicIds()).includes(s.id);
  const one = async () => (await call(`/guidance-sessions/${s.slug}`)).status;

  await A(`/users/${host.id}/suspend`, "POST", { days: 2, reason: "checking" });
  assert.deepEqual([await visible(), await one()], [false, 404]);
  await CaUser.updateOne({ _id: host.id }, { $set: { suspendedUntil: new Date(Date.now() - 1000) } });
  assert.equal(await visible(), true, "returns when the suspension ends by itself");

  await A(`/users/${host.id}/block`, "POST", { reason: "checking" });
  assert.equal(await visible(), false);
  await A(`/users/${host.id}/reactivate`, "POST", {});
  assert.equal(await visible(), true);

  await A(`/users/${host.id}/role`, "PATCH", { role: "user" });
  assert.equal(await visible(), false);
  await A(`/users/${host.id}/role`, "PATCH", { role: "partner" });
  assert.equal(await visible(), true);
});

await t("admin removes one session: gone from public and locked for the host until reinstated", async () => {
  const host = await person("partner");
  const s = await published(host);
  assert.equal((await adminDo(s.id, "remove")).body.code, "VALIDATION_ERROR");
  assert.equal((await adminDo(s.id, "remove", { reason: "Misleading claims" })).body.session.state, "removed");
  assert.ok(!(await publicIds()).includes(s.id));
  // One at a time: parallel changes by one host are answered with BUSY by design.
  const tries = [
    () => edit(host, s.id, { title: "Sneak it back in" }), () => move(host, s.id, "submit"),
    () => host.as(`/host/guidance-sessions/${s.id}`, "DELETE"), () => move(host, s.id, "cancel", { reason: "abc" }),
  ];
  for (const attempt of tries) {
    const r = await attempt();
    assert.equal(r.body.code, "INVALID_STATE", JSON.stringify(r.body));
  }
  assert.equal((await adminDo(s.id, "reinstate")).body.session.state, "draft");
  assert.ok(!(await publicIds()).includes(s.id), "reinstating does not publish");
});

await t("take down ALL of a host's sessions, and stop them creating more", async () => {
  const host = await person("partner");
  const keep = await published(await person("partner"));
  const a = await published(host);
  const b = await created(host, { submit: true });
  const c = await created(host);
  const done = await published(host);
  await CaGuidanceSession.updateOne({ _id: done.id }, { $set: { startsAt: new Date(Date.now() - 2 * HOUR), endsAt: new Date(Date.now() - HOUR) } });

  const mails = sentMail.length;
  const r = await A(`/hosts/${host.id}/take-down-sessions`, "POST", { reason: "Policy violation", disableHosting: true });
  assert.deepEqual([r.body.removed, r.body.hostingDisabled], [3, true], JSON.stringify(r.body));
  await new Promise((x) => setTimeout(x, 80));
  assert.equal(sentMail.length, mails + 1, "one summary email");

  const visible = await publicIds();
  assert.ok(!visible.includes(a.id) && visible.includes(keep.id));
  const states = await CaGuidanceSession.find({ _id: { $in: [a.id, b.id, c.id, done.id] } }).sort({ _id: 1 });
  assert.deepEqual(states.map((s) => s.status), ["removed", "removed", "removed", "published"]);
  assert.equal((await createAs(host)).body.code, "HOSTING_DISABLED");
  assert.equal((await adminDo(b.id, "approve", { revision: b.revision })).status, 409);
});

await t("admin: create for a host, edit, verify the link, delete, restore and erase", async () => {
  const host = await person("partner");
  const member = await person("user");
  const make = (extra) => A("/guidance-sessions", "POST", sessionBody(extra));
  assert.equal((await make({ hostId: member.id })).body.code, "HOST_NOT_ELIGIBLE");
  assert.equal((await make({ hostId: "aaaaaaaaaaaaaaaaaaaaaaaa" })).body.code, "HOST_NOT_FOUND");
  const r = await make({ hostId: host.id, publish: true, priceInr: 800 });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  let s = r.body.session;
  assert.deepEqual([s.state, s.host.id, s.meeting.verified], ["published", host.id, false]);

  s = (await adminDo(s.id, "verify-meeting", { revision: s.revision })).body.session;
  assert.equal(s.meeting.verified, true);
  s = (await A(`/guidance-sessions/${s.id}`, "PATCH", { title: "Admin corrected title", revision: s.revision })).body.session;
  assert.deepEqual([s.state, s.meeting.verified], ["published", true]);
  s = (await A(`/guidance-sessions/${s.id}`, "PATCH", { meeting: { url: room() } })).body.session;
  assert.equal(s.meeting.verified, false, "a new link is unverified");
  assert.equal((await A(`/guidance-sessions/${s.id}`, "PATCH", { title: "Old copy edit", revision: 0 })).body.code, "CONFLICT");

  assert.equal((await A(`/guidance-sessions/${s.id}/permanent`, "DELETE", { reason: "abc" })).body.code, "INVALID_STATE");
  assert.equal((await A(`/guidance-sessions/${s.id}`, "DELETE", {})).body.session.state, "deleted");
  assert.ok(!(await publicIds()).includes(s.id));
  assert.equal((await adminDo(s.id, "restore")).body.session.state, "draft", "restore never republishes");
  await A(`/guidance-sessions/${s.id}`, "DELETE", {});
  assert.equal((await A(`/guidance-sessions/${s.id}/permanent`, "DELETE", { reason: "cleanup" })).status, 200);
  assert.equal(await CaGuidanceSession.countDocuments({ _id: s.id }), 0);

  const logs = (await A(`/audit-logs?sessionId=${s.id}&limit=50`)).body.logs.map((l) => l.action);
  for (const action of ["session.created", "session.meeting_verified", "session.updated", "session.deleted", "session.restored", "session.purged"]) {
    assert.ok(logs.includes(action), `${action} missing in ${logs}`);
  }
  assert.ok(!JSON.stringify(await CaAuditLog.find({ session: s.id }).lean()).includes("meet.google.com"), "no links in the log");
});

await t("admin: queue, detail with history, bulk remove and stats", async () => {
  const host = await person("partner");
  const a = await created(host, { submit: true });
  const b = await created(host, { submit: true });
  const queue = await A(`/guidance-sessions?state=pending_review&sort=submitted&hostId=${host.id}`);
  assert.deepEqual(queue.body.sessions.map((s) => s.id), [a.id, b.id]);
  const detail = await A(`/guidance-sessions/${a.id}`);
  assert.deepEqual([detail.body.history[0].action, detail.body.history[0].to], ["created", "pending_review"]);
  assert.ok(detail.body.history[0].byName);
  assert.equal(detail.body.session.host.email, host.email);

  const r = await A("/guidance-sessions/bulk", "POST", { action: "remove", reason: "bulk cleanup", ids: [a.id, "aaaaaaaaaaaaaaaaaaaaaaaa", b.id] });
  assert.deepEqual([r.body.succeeded, r.body.failed], [2, 1]);
  assert.equal((await A("/guidance-sessions/bulk", "POST", { action: "approve", ids: [a.id] })).body.code, "VALIDATION_ERROR");
  const { stats } = (await A("/guidance-sessions/stats")).body;
  assert.ok(stats.byState.removed >= 2 && typeof stats.visibleToPublic === "number");
  const hosts = await A(`/hosts?search=${host.email}`);
  assert.equal(hosts.body.hosts[0].sessionCounts.removed, 2);
  assert.equal((await A(`/hosts/${host.id}`)).body.effective.requiresReview, true);
});

/* ---------- many at once ---------- */
const shared = (extra = {}) => {
  const { startsAt, ...rest } = sessionBody(extra);
  return rest;
};
const days = (...list) => list.map((d) => ({ startsAt: startIn(24 * d) }));
const batch = (who, body) => who.as("/host/guidance-sessions/batch", "POST", body);
const countOf = (who) => CaGuidanceSession.countDocuments({ host: who.id });

await t("batch: shared details with different times, as drafts or submitted", async () => {
  const host = await person("partner");
  const r = await batch(host, { common: shared(), sessions: days(10, 11, 12, 13, 14) });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.deepEqual([r.body.created, r.body.status, r.body.sessions.length], [5, "draft", 5]);
  assert.equal(new Set(r.body.sessions.map((s) => s.slug)).size, 5);
  assert.ok(r.body.sessions.every((s) => s.title === "Intermediate study plan" && s.actions.submit));

  const submitted = await batch(host, { common: shared(), sessions: days(20, 21), submit: true });
  assert.deepEqual([submitted.body.created, submitted.body.status], [2, "pending_review"]);
  assert.equal(await countOf(host), 7);
});

await t("batch: each entry can override any detail; meeting is merged field by field", async () => {
  const host = await person("partner");
  const url = room();
  const other = room();
  const r = await batch(host, {
    common: shared({ meeting: { url, passcode: "1111", instructions: "Shared note" } }),
    sessions: [
      { startsAt: startIn(24 * 30) },
      { startsAt: startIn(24 * 31), title: "Second topic entirely", durationMinutes: 90, meeting: { passcode: "2222" } },
      { startsAt: startIn(24 * 32), caLevels: ["final"], meeting: { url: other } },
    ],
  });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const [a, b, c] = r.body.sessions;
  assert.deepEqual([a.meeting.url, a.meeting.passcode], [url, "1111"]);
  assert.deepEqual([b.title, b.durationMinutes, b.meeting.url, b.meeting.passcode, b.meeting.instructions], ["Second topic entirely", 90, url, "2222", "Shared note"]);
  assert.deepEqual([c.caLevels, c.meeting.url, c.meeting.passcode], [["final"], other, "1111"]);

  // No shared block at all: completely different sessions.
  const separate = await batch(host, { sessions: [sessionBody({ title: "Audit paper walkthrough" }), sessionBody({ title: "Taxation doubt clearing" })] });
  assert.equal(separate.body.created, 2, JSON.stringify(separate.body));
});

await t("batch: all or nothing, with every problem reported by position", async () => {
  const host = await person("partner");
  await published(host, { startsAt: startIn(24 * 41) });
  const before = await countOf(host);
  const r = await batch(host, {
    common: shared(),
    submit: true,
    sessions: [
      { startsAt: startIn(24 * 40) }, // fine
      { startsAt: startIn(24 * 41) }, // clashes with a saved session
      { startsAt: startIn(-2) }, // past
      { startsAt: startIn(24 * 42), title: "x", durationMinutes: 1 }, // two field errors
      { startsAt: startIn(24 * 40) }, // clashes with entry 0
      { startsAt: startIn(24 * 43), meeting: { url: "https://evil.com/room" } },
      { startsAt: startIn(24 * 44), priceInr: 100 },
      { startsAt: startIn(24 * 45), status: "published" },
    ],
  });
  assert.equal(r.status, 400, JSON.stringify(r.body));
  assert.equal(r.body.code, "BATCH_INVALID");
  assert.match(r.body.message, /^7 of 8/);
  const found = r.body.issues.map((i) => `${i.index}:${i.code}:${i.path}`);
  for (const expected of [
    "1:TIME_CONFLICT:sessions.1.startsAt", "2:INVALID_TIME:sessions.2.startsAt",
    "3:VALIDATION_ERROR:sessions.3.title", "3:VALIDATION_ERROR:sessions.3.durationMinutes",
    "4:TIME_CONFLICT:sessions.4.startsAt", "5:INVALID_MEETING_URL:sessions.5.meeting.url",
    "6:PAID_NOT_ALLOWED:sessions.6.priceInr", "7:VALIDATION_ERROR:sessions.7.status",
  ]) assert.ok(found.includes(expected), `${expected} missing from ${found}`);
  assert.equal(await countOf(host), before, "nothing was created, not even the valid entry");
});

await t("batch: bad request shapes are refused", async () => {
  const host = await person("partner");
  for (const body of [
    {}, { sessions: [] }, { sessions: "x" }, { sessions: [null] }, { sessions: [[]] },
    { common: [], sessions: days(50) }, { sessions: days(...Array.from({ length: 61 }, (_, i) => 50 + i)) },
    { common: shared(), sessions: days(50), publish: true }, { common: shared(), sessions: days(50), hostId: admin.id },
  ]) {
    assert.equal((await batch(host, body)).body.code, "VALIDATION_ERROR", JSON.stringify(body).slice(0, 80));
  }
  const injected = await batch(host, { common: shared({ host: admin.id }), sessions: days(50) });
  assert.equal(injected.body.code, "BATCH_INVALID");
  assert.equal(await countOf(host), 0);
});

await t("batch: 30 at once works; a dry run checks everything and saves nothing", async () => {
  const host = await person("partner");
  await A(`/hosts/${host.id}/access`, "PUT", { maxOpenSessions: 40 });
  const thirty = days(...Array.from({ length: 30 }, (_, i) => 60 + i));
  const dry = await batch(host, { common: shared(), sessions: thirty, submit: true, dryRun: true });
  assert.equal(dry.status, 200, JSON.stringify(dry.body).slice(0, 400));
  assert.deepEqual([dry.body.dryRun, dry.body.created, dry.body.count, dry.body.status], [true, 0, 30, "pending_review"]);
  assert.equal(await countOf(host), 0);
  const real = await batch(host, { common: shared(), sessions: thirty, submit: true });
  assert.equal(real.body.created, 30, JSON.stringify(real.body).slice(0, 400));
});

await t("batch: limit and hosting switches apply to the whole list", async () => {
  const host = await person("partner");
  await A(`/hosts/${host.id}/access`, "PUT", { maxOpenSessions: 3 });
  const over = await batch(host, { common: shared(), sessions: days(95, 96, 97, 98) });
  assert.deepEqual([over.body.code, over.body.remaining], ["LIMIT_REACHED", 3], JSON.stringify(over.body));
  assert.equal(await countOf(host), 0);
  assert.equal((await batch(host, { common: shared(), sessions: days(95, 96, 97) })).body.created, 3);

  await A(`/hosts/${host.id}/access`, "PUT", { canCreate: false });
  assert.equal((await batch(host, { common: shared(), sessions: days(99) })).body.code, "HOSTING_DISABLED");
  assert.equal((await batch(await person("user"), { common: shared(), sessions: days(99) })).status, 403);
});

await t("batch: sending the same list again, or twice at once, creates no duplicates", async () => {
  const host = await person("partner");
  const body = { common: shared(), sessions: days(100, 101, 102) };
  const both = await Promise.all([batch(host, body), batch(host, body)]);
  assert.equal(both.filter((r) => r.status === 201).length, 1, JSON.stringify(both.map((r) => r.body.code || r.status)));
  const again = await batch(host, body);
  assert.deepEqual([...new Set(again.body.issues.map((i) => i.code))], ["DUPLICATE_SESSION"], JSON.stringify(again.body));
  assert.equal(await countOf(host), 3);
});

await t("batch: a failure part-way through saving leaves nothing behind", async () => {
  const host = await person("partner");
  const originalSave = CaGuidanceSession.prototype.save;
  let saves = 0;
  CaGuidanceSession.prototype.save = function (...args) {
    if (++saves === 3) return Promise.reject(new Error("simulated database failure"));
    return originalSave.apply(this, args);
  };
  try {
    const r = await batch(host, { common: shared(), sessions: days(105, 106, 107, 108) });
    assert.equal(r.status, 500, JSON.stringify(r.body));
  } finally {
    CaGuidanceSession.prototype.save = originalSave;
  }
  assert.equal(await countOf(host), 0);
});

await t("batch (admin): publishes for a host, logs each session, sends one email", async () => {
  const host = await person("partner");
  const mails = sentMail.length;
  const r = await A("/guidance-sessions/batch", "POST", { hostId: host.id, publish: true, common: shared({ priceInr: 300 }), sessions: days(110, 111, 112) });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.deepEqual([r.body.created, r.body.status, r.body.sessions[0].host.email], [3, "published", host.email]);
  await new Promise((x) => setTimeout(x, 80));
  assert.equal(sentMail.length, mails + 1);
  assert.match(sentMail.at(-1).subject, /Sessions were added/);
  assert.equal(await CaAuditLog.countDocuments({ session: { $in: r.body.sessions.map((s) => s.id) }, action: "session.created" }), 3);
  const listed = await publicIds();
  assert.ok(r.body.sessions.every((s) => listed.includes(s.id)));

  const member = await person("user");
  assert.equal((await A("/guidance-sessions/batch", "POST", { hostId: member.id, common: shared(), sessions: days(113) })).body.code, "HOST_NOT_ELIGIBLE");
});

await t("admin routes for sessions refuse guests, members and partners", async () => {
  const partner = await person("partner");
  const member = await person("user");
  const id = "aaaaaaaaaaaaaaaaaaaaaaaa";
  const routes = [
    ["GET", "/guidance-settings"], ["PUT", "/guidance-settings"], ["GET", "/hosts"], ["GET", `/hosts/${id}`],
    ["PUT", `/hosts/${id}/access`], ["POST", `/hosts/${id}/take-down-sessions`], ["GET", "/guidance-sessions/stats"],
    ["GET", `/hosts/${id}/guide-profile`], ["PUT", `/hosts/${id}/guide-profile`], ["POST", `/hosts/${id}/guide-profile/verify`],
    ["POST", "/guidance-sessions/bulk"], ["POST", "/guidance-sessions/batch"], ["GET", "/guidance-sessions"], ["POST", "/guidance-sessions"],
    ["GET", `/guidance-sessions/${id}`], ["PATCH", `/guidance-sessions/${id}`], ["DELETE", `/guidance-sessions/${id}`],
    ["DELETE", `/guidance-sessions/${id}/permanent`],
    ...["approve", "reject", "unpublish", "remove", "reinstate", "cancel", "restore", "duplicate", "verify-meeting"]
      .map((a) => ["POST", `/guidance-sessions/${id}/${a}`]),
  ];
  for (const [method, path] of routes) {
    for (const token of [undefined, member.token, partner.token]) {
      const r = await call(`/admin${path}`, { method, token, body: method === "GET" ? undefined : {} });
      assert.equal(r.status, token ? 403 : 401, `${method} ${path} -> ${r.status}`);
    }
  }
});

await t("users table carries each account's session count", async () => {
  const host = await person("partner");
  await created(host);
  await created(host);
  const r = await A(`/users?search=${host.email}`);
  assert.equal(r.body.users[0].sessionCount, 2, JSON.stringify(r.body));
});

await t("admin traffic: only a validly signed CA token on /api/ca/admin skips the site-wide limit", async () => {
  const { isSignedCaAdminRequest } = await import("../../services/ca/adminTraffic.js");
  const jwt = (await import("jsonwebtoken")).default;
  const ask = (path, token) => isSignedCaAdminRequest({ path, get: () => (token ? `Bearer ${token}` : undefined) });
  const forged = jwt.sign({ sid: "x" }, process.env.JWT_SECRET, { audience: "ca", issuer: "ca-api", subject: "y" });
  assert.equal(ask("/api/ca/admin/users", admin.token), true);
  assert.equal(ask("/api/ca/admin/users"), false);
  assert.equal(ask("/api/ca/admin/users", forged), false);
  assert.equal(ask("/api/ca/auth/login", admin.token), false);
  assert.equal(ask("/messages", admin.token), false);
});

await t("public list: filters, paging and bad input", async () => {
  const host = await person("partner");
  const s = await published(host, { caLevels: ["final"], category: "articleship", title: "Uniquely worded articleship help" });
  assert.deepEqual(await publicIds("&search=uniquely%20worded"), [s.id]);
  assert.ok((await publicIds("&level=final&category=articleship&free=true")).includes(s.id));
  assert.ok(!(await publicIds("&level=foundation")).includes(s.id));
  assert.deepEqual(await publicIds("&search=" + encodeURIComponent(".*zzz")), []);
  for (const bad of ["limit=500", "sort=meeting.url", "level=phd", "page=0"]) {
    assert.equal((await call(`/guidance-sessions?${bad}`)).body.code, "VALIDATION_ERROR", bad);
  }
  const options = (await call("/guidance-sessions/options")).body;
  assert.equal(options.categories.length, 8);
  assert.equal(options.sessionTypes, undefined);
});

/* ---------- the guide's CA record ---------- */
await t("guide record: required before creating; validation protects anonymity and consistency", async () => {
  const host = await person("partner", "Secret Name");
  await CaUser.updateOne({ _id: host.id }, { $set: { guideProfile: null } });
  const e = await host.as("/host/eligibility");
  assert.deepEqual([e.body.canCreate, e.body.blockers[0].code], [false, "PROFILE_REQUIRED"]);
  assert.equal((await createAs(host)).body.code, "PROFILE_REQUIRED");
  assert.equal((await A("/guidance-sessions", "POST", sessionBody({ hostId: host.id }))).body.code, "PROFILE_REQUIRED");
  assert.equal((await batch(host, { common: shared(), sessions: days(200) })).body.code, "PROFILE_REQUIRED");

  const put = (extra) => host.as("/host/guide-profile", "PUT", guideInput(extra));
  for (const bad of [
    { headline: "short" }, { about: "too short" }, { headline: "Mail me at x@gmail.com now" }, { about: "Call me on 98765 43210 for a cheaper session, happy to help you." },
    { about: "Find me on LinkedIn for more details about my own preparation journey." }, { achievements: ["see www.me.com"] },
    { foundation: { result: "cleared" } }, { foundation: { result: "cleared", attempts: 0 } }, { foundation: { result: "cleared", attempts: 1, year: 2999 } },
    { intermediate: { group1: { cleared: true }, group2: { cleared: false } } }, { languages: [] }, { name: "Secret Name" }, { verifiedAt: new Date().toISOString() },
    { foundation: { result: "not_cleared" }, intermediate: { group1: { cleared: false }, group2: { cleared: false } }, final: { group1: { cleared: false }, group2: { cleared: false } } },
  ]) {
    assert.equal((await put(bad)).body.code, "VALIDATION_ERROR", JSON.stringify(bad).slice(0, 90));
  }

  const ok = await put({ final: { group1: { cleared: false, attempts: 7 }, group2: { cleared: false } } });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(ok.body.profile.final.group1.attempts, undefined, "attempts of a group that is not cleared are dropped");
  const rows = ok.body.preview.record;
  assert.deepEqual(rows.map((r) => [r.label, r.result, r.attemptsText, r.when]), [
    ["CA Foundation", "Cleared", "1st attempt", "May 2019"],
    ["CA Intermediate · Group 1", "Cleared", "1st attempt", "2020"],
    ["CA Intermediate · Group 2", "Cleared", "2nd attempt", "November 2020"],
    ["CA Final · Group 1", "Not cleared yet", "", ""],
    ["CA Final · Group 2", "Not cleared yet", "", ""],
  ]);
  assert.deepEqual(ok.body.preview.highlights, ["Foundation: 1st attempt", "Intermediate: Group 1 in 1st attempt, Group 2 in 2nd attempt"]);
  assert.equal((await createAs(host)).status, 201);
});

await t("guide record: students see it without any name; admin can verify; edits remove the mark", async () => {
  const host = await person("partner", "Very Private Person");
  const s = await published(host);
  const pub = async () => (await call(`/guidance-sessions/${s.id}`)).body.session;
  assert.equal((await pub()).guide.verified, false);
  assert.equal((await A(`/hosts/${host.id}/guide-profile/verify`, "POST", { verified: true })).body.verified, true);
  assert.equal((await pub()).guide.verified, true);
  const text = JSON.stringify([await pub(), (await call("/guidance-sessions?limit=50")).body]);
  for (const secret of ["Very Private Person", host.email, host.id]) assert.ok(!text.includes(secret), secret);
  assert.equal((await A("/guidance-sessions/" + s.id)).body.session.host.name, "Very Private Person", "admins still see who it is");

  await host.as("/host/guide-profile", "PUT", guideInput({ headline: "Changed headline after verification" }));
  assert.equal((await pub()).guide.verified, false);
  assert.equal((await host.as(`/admin/hosts/${host.id}/guide-profile/verify`, "POST", { verified: true })).status, 403);
  assert.equal((await A(`/hosts/${admin.id}/guide-profile/verify`, "POST", { verified: true })).body.code, "SELF_CHANGE");

  await CaUser.updateOne({ _id: host.id }, { $set: { guideProfile: null } });
  assert.equal((await call(`/guidance-sessions/${s.id}`)).status, 404, "no record, not public");
});

await t("erasing a host account erases their sessions", async () => {
  const host = await person("partner");
  await published(host);
  await A(`/users/${host.id}`, "DELETE", { reason: "closing" });
  const r = await A(`/users/${host.id}/permanent`, "DELETE", { confirmEmail: host.email, reason: "data request" });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(await CaGuidanceSession.countDocuments({ host: host.id }), 0);
});

await t("the server never opened a meeting link", async () => {
  assert.deepEqual(outside, []);
});

server.close();
redisServer.close();
await mongoose.disconnect();
await mongod.stop();
console.log(failures ? `\n${failures} test(s) failed` : "\nAll CA guidance tests passed");
process.exit(failures ? 1 : 0);
