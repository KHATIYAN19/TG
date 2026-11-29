# CA guidance sessions API (`/api/ca`)

A guidance session is **not a class**. **One slot is for one student**, who asks **their own questions**.
Booking and payments: [`CA_BOOKING_API.md`](CA_BOOKING_API.md).

**Students never receive a guide's name.** Public answers carry a `guide` object (the CA record) and no host id, name or
email: the public database query does not read them.

Three areas: **public** (no login), **host** (your own sessions) and **admin** (everything).
Login and tokens: [`CA_AUTH.md`](CA_AUTH.md). Account admin: [`CA_ADMIN_API.md`](CA_ADMIN_API.md).

"Guidance session" is the product thing. A "session" in `/admin/users/:id/sessions` is a signed-in device.

Public answers include `bookable`, `bookingClosedReason` and `guide`. The meeting link goes only to the confirmed
booking, the host and session admins.

## Who may create a session

Every layer must pass:

1. The role has `sessions:manage-own` (`partner` and `admin` today). An admin gives a role with
   `PATCH /api/ca/admin/users/:id/role`.
2. An admin has not set `canCreate: false` for that account.
3. The platform switch `creationEnabled` is on.
4. The account is under its open-session limit (drafts, rejected, waiting and upcoming).

Accounts with `sessions:manage-any` (admins) skip 2 to 4 and need no review.
Call `GET /host/eligibility` first. It answers `canCreate`, `blockers[{ code, message }]`, `requiresReview`,
`allowPaid`, `maxPriceInr`, `maxOpenSessions`, `openSessions`, `remaining`, `meetingProviders[]`, `maxPerBatch`,
`minLeadMinutes` and `maxAdvanceDays`. Any signed-in account may call it.

## Life of a session

```
draft ──submit──► pending_review ──approve──► published ──(end time)──► completed
  ▲  ◄──withdraw──      │                       │
  │                     └──reject──► rejected ──┘ submit again
  ◄──────────────────unpublish──────────────────┘
pending_review / published ──cancel──► cancelled (final)
any ──admin remove──► removed ──admin reinstate──► draft
```

- A host who needs no review goes from `submit` straight to `published`.
- `expired` = the start time passed while waiting for review. Change the time, or withdraw it.
- **Published slot edits by a host who needs review:** time and length stay public. Title, description, topic,
  levels, price, meeting link, passcode or instructions send it back to `pending_review`.
- A host cannot edit a session once it has started, or after an admin removed it.
- Only published, unfinished sessions **of a host who is currently allowed to host** are public. Suspending,
  blocking, closing or demoting the host hides them at once; they return if the account does.
  Turning off `canCreate` alone does not hide existing ones: use the take-down.

## Guide CA record (required before creating slots)

| Route | Who |
|---|---|
| `GET`, `PUT /host/guide-profile` | the guide |
| `GET`, `PUT /admin/hosts/:userId/guide-profile` | `sessions:manage-any` |
| `POST /admin/hosts/:userId/guide-profile/verify` (`verified`) | `sessions:manage-any`, not your own |

Fields: `headline` (10 to 100), `about` (40 to 1000), `currentStatus`, `foundation { result, attempts?, month?, year? }`,
`intermediate` and `final` as `{ group1, group2 }`, each `{ cleared, attempts?, month?, year? }`,
`articleship { status, firmType? }`, `achievements` (up to 5), `languages`. Attempts are required for anything
cleared, and at least Foundation or one group must be cleared. Emails, links, phone numbers and social media names are
refused in the free text (a name typed in plain words cannot be detected: check records when verifying).
Saving removes the verified mark. `GET` answers `profile`, `preview` (what students see), `verified`, `options`.
Without a record: `PROFILE_REQUIRED`, and the account's slots are not public. Choices: `config/ca/guide.js`.

## Session fields

| Field | Rules |
|---|---|
| `title` | 5 to 120 characters, required |
| `description` | what the student can get help with, 30 to 3000, required. **Plain text** |
| `category` | required; keys from `/guidance-sessions/options` |
| `caLevels` | at least one of `foundation, intermediate, articleship, final` |
| `priceInr` | whole rupees, 0 = free. Paid needs permission and must be within the cap |
| `startsAt` | ISO date-time **with a time zone**, e.g. `2026-12-05T18:30:00+05:30`, required |
| `durationMinutes` | 15 to 480, required. `endsAt` is calculated |
| `meeting` | `{ url?, passcode?, instructions? }`. Optional in a draft; the link is required to submit |

Sending any other field is an error.

### Time rules
- The start must be in the future. To submit, a host needs `minLeadMinutes` (default 60) of notice.
- Up to `maxAdvanceDays` ahead (default 180; admins at least 365).
- One host cannot have two waiting or published sessions that overlap. Back-to-back is fine.
- Two sessions cannot use the same meeting link at overlapping times.
- Each session has one date. For repeats, create several at once (below) or use `duplicate`.

### Meeting link rules
Only the **shape** is checked. The server never opens the link, so it cannot tell whether the room exists.
An admin can open it and then mark it with `verify-meeting`; changing the link clears the mark. Verification is
a label only and is not required to publish.

- `https` only; no user name, password, custom port, spaces or backslashes.
- The host name must match a service exactly (look-alikes such as `meet.google.com.evil.com` fail).
- Zoom **host** links (`/s/...`, `zak=`) are refused: they let anyone run the meeting.
- Allowed by default: Google Meet, Zoom, Microsoft Teams. Admins can also allow Webex, Jitsi Meet, or exact custom domains.

## Public (no login)

| Route | Notes |
|---|---|
| `GET /guidance-sessions/options` | categories, levels, languages, types, limits |
| `GET /guidance-sessions` | **open slots only** (not booked, still bookable): `search, category, level, free, from, to, sort (soonest, newest, priceLow, priceHigh), page, limit (max 50)` |
| `GET /guidance-sessions/:idOrSlug` | one session; hidden and unknown ones both answer 404 |

## Host (`Authorization: Bearer ...`)

| Route | Body |
|---|---|
| `GET /host/eligibility` | |
| `POST /host/meeting-url/check` | `url` → `valid`, `provider` or `message` |
| `GET /host/guidance-sessions` | query: public filters (no `hostId`), `state`, `sort (updated, startsSoon, startsLate, submitted)` |
| `POST /host/guidance-sessions` | session fields, `submit?: true` |
| `POST /host/guidance-sessions/batch` | many at once, see below |
| `GET /host/guidance-sessions/:id` | |
| `PATCH /host/guidance-sessions/:id` | only the fields to change, `revision?` |
| `DELETE /host/guidance-sessions/:id` | not while upcoming and published, or after removal |
| `POST .../:id/submit` | `revision?` |
| `POST .../:id/withdraw` | |
| `POST .../:id/unpublish` | |
| `POST .../:id/cancel` | `reason` |
| `POST .../:id/duplicate` | `startsAt` → new draft |

Each session includes `state`, `statusNote` (why it was rejected, removed or cancelled), `meeting`, `revision`, and
`actions` (`edit, submit, withdraw, unpublish, cancel, delete, duplicate`) to show or hide buttons.
Send `revision` with edits to avoid overwriting a newer change.

## Create many sessions at once

`POST /host/guidance-sessions/batch` (admin: `POST /admin/guidance-sessions/batch`)

| Field | Meaning |
|---|---|
| `common?` | details shared by every session |
| `sessions` | 1 to 60 entries. Each is `common` with its own fields on top |
| `submit?` | host: submit them all (admin: `publish?`, plus `hostId?`) |
| `dryRun?` | `true` checks everything and saves nothing |

Usually each entry is only a `startsAt`. An entry can replace any field; inside `meeting` only the fields it sends are
replaced. Leave `common` out to send completely different sessions.

```json
{
  "common": {
    "title": "Plan your Intermediate attempt",
    "description": "Ask me how to split your day and handle the subject you keep avoiding.",
    "category": "study_planning", "caLevels": ["intermediate"], "durationMinutes": 30,
    "meeting": { "url": "https://meet.google.com/abc-defg-hij" }
  },
  "sessions": [
    { "startsAt": "2026-12-05T18:00:00+05:30" },
    { "startsAt": "2026-12-05T19:30:00+05:30" },
    { "startsAt": "2026-12-12T18:00:00+05:30" }
  ],
  "submit": true
}
```

- **All or nothing.** Success is `201` with `created`, `status` and `sessions` in the order sent.
- Each session follows the single-session rules. Entries also cannot overlap each other (drafts included).
- The whole list must fit under the open-session limit (`LIMIT_REACHED` answers `remaining`).
- An entry with the same title and start time as an existing, not cancelled session is refused (`DUPLICATE_SESSION`),
  so sending the same list twice does not double it.
- Problems answer `400 BATCH_INVALID`; `issues[]` has `index` (from 0), `path` (like `sessions.2.startsAt`), `code`
  and `message`. Field errors are listed together. A rule error (time, link, price) shows the first one for that entry.
- A dry run answers `200` with `count`, `status` and a preview. It does not reserve the times.
- Sessions are separate afterwards: each is edited, cancelled or approved on its own.
- Hosts can send 20 batch requests (dry runs included) every 10 minutes.

## Admin (`/api/ca/admin`, permission `sessions:manage-any`)

### What is allowed
| Route | Body |
|---|---|
| `GET /guidance-settings` | |
| `PUT /guidance-settings` | any of `creationEnabled, requireReview, allowPaid, maxPriceInr, maxOpenSessions, minLeadMinutes, maxAdvanceDays, allowedProviders, extraMeetingDomains` |
| `GET /hosts` | `search, page, limit` → hosts with their rules and session counts |
| `GET /hosts/:userId` | `overrides`, `effective` (what really applies), `sessionCounts` |
| `PUT /hosts/:userId/access` | any of `canCreate, requiresReview, allowPaid, maxOpenSessions` (`null` = follow platform), `reason?` |
| `POST /hosts/:userId/take-down-sessions` | `reason`, `includeDrafts?` (true), `disableHosting?` (false), `notify?` (true) |

Defaults: creation on, **review required**, **paid off**, price cap ₹5000, 100 open sessions.
Take-down removes all of that host's waiting and published (not finished) sessions, plus drafts and rejected ones
unless `includeDrafts: false`. Use `disableHosting: true` to stop new ones too.

### Sessions
| Route | Body |
|---|---|
| `GET /guidance-sessions/stats` | counts by state, `waitingForReview`, `visibleToPublic` |
| `GET /guidance-sessions` | filters plus `hostId, state` (including `deleted`), `meetingVerified`. Review queue: `?state=pending_review&sort=submitted` |
| `GET /guidance-sessions/:id` | session, host and `history` |
| `POST /guidance-sessions` | session fields, `hostId?` (default you), `publish?` |
| `POST /guidance-sessions/batch` | many at once for one host: `common, sessions, hostId?, publish?, dryRun?` |
| `PATCH /guidance-sessions/:id` | fields, `revision?`. Does not send it back to review |
| `POST .../:id/approve` | **`revision`** (the one you looked at). Also publishes a draft or rejected one |
| `POST .../:id/reject` | `reason` |
| `POST .../:id/unpublish` | `reason?` |
| `POST .../:id/remove` | `reason`: take it down and lock it for the host |
| `POST .../:id/reinstate` | back to the host as a draft |
| `POST .../:id/cancel` | `reason` |
| `POST .../:id/verify-meeting` | **`revision`** |
| `POST .../:id/duplicate` | `startsAt` |
| `DELETE /guidance-sessions/:id` | `reason?` (can be restored) |
| `POST .../:id/restore` | published or waiting ones come back as drafts |
| `DELETE .../:id/permanent` | `reason`; only after delete, cannot be undone |
| `POST /guidance-sessions/bulk` | `action (remove, unpublish, delete, restore)`, `ids` (max 50), `reason` (required to remove). No bulk approve |

**Reasons here are shown to the host** (unlike the internal reasons for account suspension).
Hosts are emailed about admin actions. Every admin action is in the audit log
(`GET /audit-logs?sessionId=...`); meeting links are never written to it.

## Error codes

| Code | Meaning |
|---|---|
| `VALIDATION_ERROR`, `INVALID_TIME`, `INVALID_MEETING_URL`, `MEETING_URL_REQUIRED` | fix the field in `issues` |
| `TIME_CONFLICT`, `MEETING_URL_IN_USE` | choose another time or link |
| `FORBIDDEN`, `NO_PERMISSION`, `HOSTING_DISABLED`, `CREATION_PAUSED`, `LIMIT_REACHED` | not allowed to host or create |
| `PAID_NOT_ALLOWED`, `PRICE_TOO_HIGH` | price rule |
| `HOST_NOT_ELIGIBLE`, `HOST_NOT_FOUND` | that account cannot host now |
| `INVALID_STATE` | not possible in the current state |
| `CONFLICT` | it changed since you loaded it: reload |
| `BUSY` | another change for this host is saving: retry |
| `PROFILE_REQUIRED` | add the CA record first |
| `BATCH_INVALID`, `DUPLICATE_SESSION` | batch creation: see `issues[]` |
| `SESSION_NOT_FOUND` | unknown, hidden, or not yours |

## Example

```bash
curl -s -X POST $API/host/guidance-sessions -H "Authorization: Bearer $TOKEN" -H 'content-type: application/json' -d '{
  "title": "Plan your Intermediate attempt",
  "description": "Ask me how to split your day and handle the subject you keep avoiding.",
  "category": "study_planning", "caLevels": ["intermediate"],
  "startsAt": "2026-12-05T18:30:00+05:30", "durationMinutes": 30,
  "meeting": { "url": "https://meet.google.com/abc-defg-hij" },
  "submit": true
}'
```

## Files

```
config/ca/guidance.js            categories, levels, types, limits, default settings
models/ca/                       CaGuidanceSession, CaGuidanceSettings (+ CaUser.hosting)
services/ca/guidance/            access (who may), meetingUrl, rules, lifecycle (all changes), queries, views, settings, lock
controllers/ca/guidance/         schemas, publicController, hostController, adminController, adminHostController
routes/ca/caGuidanceRoutes.js, caAdminGuidanceRoutes.js
tests/ca/guidance.integration.test.mjs
```
