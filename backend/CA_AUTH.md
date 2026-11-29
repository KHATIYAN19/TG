# CA guidance: accounts and login (`/api/ca`)

Product name: **Target Trek CA** (`CA_PRODUCT_NAME`). It is completely separate from the other products: its own
collections (`ca_users`, `ca_sessions`, `ca_otps`), cookies, token signing key and emails.

## Run it locally

1. In `backend/.env` add (see `.env.example`):
   ```
   CA_PRODUCT_NAME="Target Trek CA"
   CA_LOGIN_OTP_ROLES=admin
   CA_DEV_LOG_OTP=true        # prints email codes in the terminal; ignored in production
   ```
2. Create the first admin (writes to the database in `MONGO_URI`):
   ```
   npm run ca:user -- --role=admin --email=you@example.com --name="Your Name"
   ```
3. `npm run dev`, then open `http://localhost:5001/api/ca/meta`.
4. Website: see [`../ca-client/README.md`](../ca-client/README.md)
5. Tests (in-memory database, no real email): `npm run test:ca`

In production also set `CA_FRONTEND_URL` to the new website's origin, otherwise CORS blocks it.
Leave `CA_LOGIN_OTP_ROLES` empty and **nobody**, including admins, gets a login code.

## Roles

Everyone signs up the same way and becomes a **Member** (`user`). Only an admin can change a role, and the sign-up
API ignores any role sent to it. All roles live in [`config/ca/roles.js`](config/ca/roles.js).

| Role | How you get it | Google login | Permissions |
|---|---|---|---|
| `user` (default) | signing up | yes | none |
| `partner` | an admin assigns it | yes | `sessions:manage-own` |
| `admin` | an admin assigns it, or `npm run ca:user` (first admin) | no | all |

Changing a role signs that account out everywhere; the next login follows the new role's rules. Every change is kept
in the audit log, and the person gets an email. Admins cannot change their own role or status.

### Add a role
Add one entry to `CA_ROLES`, then restart:

```js
counsellor: defineRole({
  label: "Counsellor",
  description: "Runs free counselling calls.",
  allowGoogle: true,
  refreshDays: 14,
  permissions: [CA_PERMISSIONS.SESSIONS_MANAGE_OWN],
}),
```

Validation, the database, the admin filters and `GET /api/ca/admin/roles` pick it up. For a login code on that role,
add it to `CA_LOGIN_OTP_ROLES`.

Protect routes by permission, not by role name:

```js
router.post("/sessions", caAuth, requireCaPermission(CA_PERMISSIONS.SESSIONS_MANAGE_OWN), createSession);
```

A permission only says what kind of thing is allowed. For "own" permissions the controller must also check that the
record belongs to `req.caUser._id`. `users:assign-role` can create admins, so give it out very carefully.

## Account status

`active`, `suspended` (until a date), `blocked` or `deleted` (closed). Only `active` accounts can log in.
Admins change this through the [admin API](CA_ADMIN_API.md).

## Google sign-in

Set `GOOGLE_CLIENT_ID` (or `CA_GOOGLE_CLIENT_ID`) and add the CA website's origin to that client's
**Authorized JavaScript origins** in Google Cloud Console (locally: `http://localhost:5175`). The website reads the
client id from `GET /meta`; when it is empty, the Google button is hidden.

- Known Google account: signs in.
- Existing email, not linked yet: linked and signed in, only for Gmail / Google Workspace addresses.
  Other addresses must use the password.
- New person: `needsProfile: true`, then `/auth/google/complete` within 15 minutes.
- Roles with `allowGoogle: false` are always refused. Login codes (`CA_LOGIN_OTP_ROLES`) still apply.

## API

Base path `/api/ca`. Send requests with `credentials: "include"`. Send the access token as
`Authorization: Bearer <token>` and keep it in memory only. The refresh token is an httpOnly cookie.

| Method and path | Body | Success |
|---|---|---|
| `GET /meta` | | `productName`, `googleClientId` |
| `POST /auth/signup` | `name, email, password, confirmPassword, countryCode?, mobile, acceptTerms: true` | 202 `challengeId, expiresAt, resendAfter` |
| `POST /auth/signup/verify` | `challengeId, otp` | 201 `token, user` |
| `POST /auth/signup/resend` | `challengeId` | new `expiresAt` |
| `POST /auth/login` | `email, password` | `requiresOtp: false, token, user` **or** `requiresOtp: true, challengeId` |
| `POST /auth/login/verify` | `challengeId, otp, rememberDevice?` | `token, user` |
| `POST /auth/login/resend` | `challengeId` | new `expiresAt` |
| `POST /auth/google` | `credential` | `token, user`, **or** `requiresOtp: true, challengeId`, **or** `needsProfile: true, signupToken, email, name` |
| `POST /auth/google/complete` | `signupToken, name, countryCode?, mobile, acceptTerms: true` | 201 `token, user` |
| `POST /auth/password/forgot` | `email` | `challengeId` (same answer for unknown emails) |
| `POST /auth/password/resend` | `challengeId` | new `expiresAt` |
| `POST /auth/password/reset` | `challengeId, otp, password, confirmPassword` | message; log in again |
| `POST /auth/password/change` 🔒 | `currentPassword, newPassword, confirmPassword` | `token, user` |
| `POST /auth/refresh` | | `token, user` (call on page load) |
| `POST /auth/logout` | | message |
| `POST /auth/logout-all` 🔒 | | message |
| `GET /auth/me` 🔒 | | `user` |

Admin routes (`/admin/...`) are listed in [`CA_ADMIN_API.md`](CA_ADMIN_API.md), guidance sessions in
[`CA_GUIDANCE_API.md`](CA_GUIDANCE_API.md).

`user` includes `role`, `roleLabel`, `status` and `permissions`. Show or hide screens using `permissions` and `status`.

Errors look like `{ success: false, code, message }`. Validation errors add `issues: [{ path, message }]`.

| Code | What the frontend should do |
|---|---|
| `TOKEN_EXPIRED` | call `/auth/refresh`, then retry once |
| `NO_SESSION`, `SESSION_EXPIRED`, `INVALID_TOKEN`, `TOKEN_MISSING` | show login |
| `SIGNUP_EXPIRED` | start Google sign-up again |
| `ACCOUNT_EXISTS`, `EMAIL_TAKEN` | show login |
| `ACCOUNT_BLOCKED`, `ACCOUNT_SUSPENDED`, `ACCOUNT_DELETED`, `ACCOUNT_LOCKED` | show the message |
| `INVALID_OTP` | show the message (`attemptsLeft`) |
| `CHALLENGE_EXPIRED`, `RESEND_LIMIT` | restart the flow |
| `RESEND_COOLDOWN`, `OTP_LIMIT`, `RATE_LIMITED` | wait (`retryAfter` seconds, when present) |

## Security behaviour

- A sign-up creates no account until the emailed code is correct.
- Sign-up and forgot-password do not reveal whether an email is registered.
- Codes: 10 minutes, 5 attempts, single use, limited per email and per IP.
- 5 wrong passwords lock that email for 15 minutes.
- Refresh tokens rotate; reusing an old one after the grace period ends that session.
- Password change, reset, role change, suspend, block and delete end the account's other sessions immediately.
- Only an admin can make another admin, and admins cannot change their own role or status.

## Files

```
config/ca/          product.js (name), roles.js (roles), auth.js (timings, secret, cookies)
models/ca/          CaUser, CaSession, CaOtp, CaAuditLog
services/ca/        errors, mail, otpService, loginAttempts, sessionService, signIn, google
controllers/ca/     schemas, authController, googleController, passwordController, admin/
Middleware/caAuth.js
routes/ca/caRoutes.js
scripts/createCaUser.js
tests/ca/auth.integration.test.mjs
```
