# CA admin API (`/api/ca/admin`)

Every route needs `Authorization: Bearer <access token>` (log in as in [`CA_AUTH.md`](CA_AUTH.md)) **and** the
permission shown. Bodies and answers are JSON. Errors are `{ success: false, code, message, issues? }`.

## Account statuses

| Status | Can log in | How it starts | How it ends |
|---|---|---|---|
| `active` | yes | sign-up, invite, reactivate, restore | |
| `suspended` | no | suspend (1 to 365 days) | by itself at `suspendedUntil`, or reactivate |
| `blocked` | no | block | reactivate |
| `deleted` | no | delete (close) | restore, or permanent erase |

Suspend, block and delete log the person out everywhere at once. The person is told their status (and the end date
of a suspension) by email unless `notify: false`. **The `reason` is internal and is never shown to them.**

## Rules that always apply

- You cannot suspend, block, delete, edit, reset or change the role of **your own** account.
- Managing a **staff** account (any role with a `users:*` or `audit:read` permission) also needs `users:assign-role`.
- A closed account must be restored before it can be edited, suspended, blocked or given a role.
- If two admins change one account at the same moment, one may get `409 CONFLICT`: reload and retry.
- Every change is written to the audit log. No API can delete audit entries.

## Dashboard, roles, audit log

| Route | Permission | Answer |
|---|---|---|
| `GET /stats` | `users:read` | `stats`: `total`, `byStatus`, `byRole`, `newLast7Days`, `newLast30Days`, `loggedInLast30Days`, `googleLinked`, `activeSessions` |
| `GET /roles` | `users:read` | `roles[]` (with `userCount`, `isStaff`), `defaultRole`, `permissions`, `statuses`, `auditActions`, `limits` |
| `GET /audit-logs` | `audit:read` | `logs[]`, `total`, `page`, `pages`. Query: `action, actorId, targetId, sessionId, from, to, page, limit` |

## Users

| Route | Permission | Body or query | Answer |
|---|---|---|---|
| `GET /users` | `users:read` | filters below, `page`, `limit` (max 100) | `users[]`, `total`, `page`, `pages` |
| `GET /users/export` | `users:export` | filters below | CSV file (up to 5000 rows, 10 per hour) |
| `GET /users/:id` | `users:read` | | `user`, `security`, `notes[]`, `recentActivity` (`null` without `audit:read`) |
| `POST /users` | `users:manage` | `name, email, role?, mobile?, countryCode?` | 201 `user`, `emailSent` |
| `PATCH /users/:id` | `users:manage` | `name?, mobile?, countryCode?` (email cannot change) | `user` |
| `PATCH /users/:id/role` | `users:assign-role` | `role, reason?` | `user` |

**Filters:** `search` (name, email, mobile), `role`, `status`, `signupMethod` (`email|google|invite|cli`),
`googleLinked` (`true|false`), `neverLoggedIn` (`true|false`), `createdFrom`, `createdTo` (`2026-11-28`, in UTC, or a
full date-time), `sort` (`newest|oldest|name|-name|email|-email|recentLogin`).
Closed accounts are listed only with `status=deleted`.

`POST /users` creates an account with no usable password and emails the person to set one through "Forgot password".
Creating a role other than the default also needs `users:assign-role`. If `emailSent` is `false`, tell them yourself.

## Suspend, block, delete

| Route | Permission | Body |
|---|---|---|
| `POST /users/:id/suspend` | `users:manage` | `days` **or** `until`, `reason` (required), `notify?`. Send again to change the end |
| `POST /users/:id/block` | `users:manage` | `reason` (required), `notify?` |
| `POST /users/:id/reactivate` | `users:manage` | `reason?`, `notify?` |
| `DELETE /users/:id` | `users:delete` | `reason` (required), `notify?`. Closes the account and keeps its data |
| `POST /users/:id/restore` | `users:delete` | `reason?`, `notify?` |
| `DELETE /users/:id/permanent` | `users:delete` | `confirmEmail`, `reason`. **Cannot be undone.** The account must already be closed |
| `POST /users/bulk` | `users:manage` | `action` (`suspend|block|reactivate|logout`), `userIds` (max 50), `days` (suspend), `reason` (suspend, block), `notify?` |

Bulk applies the single-user rules to each account and answers `succeeded`, `failed`, `results[{ id, ok, code?, message? }]`.

Permanent erasure removes the account, its logins, codes and [guidance sessions](CA_GUIDANCE_API.md). Audit rows stay, with the email masked and the details
removed. It does **not** remove the text of notes or reasons written on *other* accounts, or copies held by the email
provider and database backups.

## Security tools and notes

| Route | Permission | What it does |
|---|---|---|
| `GET /users/:id/sessions` | `users:manage` | Signed-in devices |
| `DELETE /users/:id/sessions/:sessionId` | `users:manage` | Logs out one device |
| `DELETE /users/:id/sessions` | `users:manage` | Logs out all devices (`reason?`) |
| `POST /users/:id/force-password-reset` | `users:manage` | Old password stops working, all logins end, the person is emailed (`reason?`). Answers `emailSent`. A linked Google login still works: unlink or block too if Google may be compromised |
| `POST /users/:id/unlock-login` | `users:manage` | Lifts the wrong-password lock |
| `DELETE /users/:id/google` | `users:manage` | Unlinks Google. A Gmail / Workspace login with the same email links again |
| `POST /users/:id/notes` | `users:manage` | `text`: a private note, never visible to the account holder (latest 100 kept) |
| `DELETE /users/:id/notes/:noteId` | `users:manage` | Deletes a note |

## Error codes

| Code | Meaning |
|---|---|
| `VALIDATION_ERROR` | Fix the fields in `issues` |
| `INVALID_ID`, `USER_NOT_FOUND`, `SESSION_NOT_FOUND`, `NOTE_NOT_FOUND` | Wrong id |
| `SELF_CHANGE` | Not allowed on your own account |
| `FORBIDDEN` | Your role lacks the permission |
| `FORBIDDEN_TARGET` | That is a staff account and you cannot assign roles |
| `INVALID_STATE` | The account's status does not allow this |
| `CONFLICT` | It changed while you were acting: reload |
| `ACCOUNT_EXISTS` | The email is taken (including by a closed account) |
| `CONFIRMATION_MISMATCH` | `confirmEmail` does not match |
| `EXPORT_TOO_LARGE` | Narrow the filters |
| `RATE_LIMITED` | Per admin: 60 invite or reset emails an hour, 20 bulk calls per 10 minutes, 10 exports an hour |

Login answers `ACCOUNT_SUSPENDED` (with `suspendedUntil`), `ACCOUNT_BLOCKED` or `ACCOUNT_DELETED`, only after the
password or Google identity has been proven.

## Example

```bash
API=http://localhost:5001/api/ca
# With CA_LOGIN_OTP_ROLES=admin the first call answers requiresOtp + challengeId; finish with /auth/login/verify.
curl -s $API/auth/login -H 'content-type: application/json' -d '{"email":"you@example.com","password":"..."}'
TOKEN=...   # "token" from the answer; it lasts 15 minutes

curl -s "$API/admin/users?status=active&search=asha" -H "Authorization: Bearer $TOKEN"
curl -s -X POST $API/admin/users/USER_ID/suspend -H "Authorization: Bearer $TOKEN" \
  -H 'content-type: application/json' -d '{"days":7,"reason":"Repeated spam"}'
```

## Files

```
routes/ca/caAdminRoutes.js          every admin route and its permission
controllers/ca/admin/               schemas, userController, accountController, securityController, catalogController
services/ca/admin/                  accountActions (the rules), userQuery (filters), audit
models/ca/CaAuditLog.js             collection ca_audit_logs
tests/ca/admin.integration.test.mjs
```
