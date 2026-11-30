# Kids store: auth API

Base URL: `{BACKEND_URL}/api/kids`. Accounts are separate from Target Trek accounts.

## Setup

```bash
# backend/.env
# KIDS_PRODUCT_NAME=thedoodle    # optional; the default is thedoodle
# KIDS_MAIL_FROM=                # default no-reply@thedoodle.in (the mail provider must have the domain verified)
# KIDS_EMAIL_LOGO_URL=           # default https://thedoodle.in/email-logo.png
# KIDS_SUPPORT_EMAIL=            # default help@thedoodle.in
KIDS_LOGIN_OTP_ROLES=admin       # empty = nobody gets a login code
KIDS_FRONTEND_URL=               # optional in production; the default is https://thedoodle.in
KIDS_DEV_LOG_OTP=true            # local only: codes are printed in the terminal

# first admin (writes to the database in MONGO_URI)
npm run kids:admin -- --email=you@example.com --name="Your Name"

# tests
npm run test:kids
```

`KIDS_PRODUCT_NAME` changes the name people see. The internal slug `kids` (URLs, collections
`kids_users` / `kids_sessions` / `kids_otps`, cookies) stays fixed.

Google sign-in uses `GOOGLE_CLIENT_ID` (or `KIDS_GOOGLE_CLIENT_ID`). The website must use the same ID, and its
origin must be listed under "Authorized JavaScript origins" in Google Cloud Console. Admins cannot use Google.
The website lives in `../kids-client`.

## Frontend rules

- Send every request with `credentials: "include"` (the refresh cookie is httpOnly).
- Keep `token` (access token, 15 min) in memory only. Send it as `Authorization: Bearer <token>`.
- On page load, and on `401 TOKEN_EXPIRED`, call `POST /auth/refresh` once, then retry.
  Share one in-flight refresh between parallel requests.
- Errors look like `{ success: false, code, message }`. Show `message`; branch on `code`.

## Endpoints

| Method | Path | Body | Success |
|---|---|---|---|
| POST | `/auth/signup` | `name, email, password, confirmPassword, isAdult: true`, optional `countryCode, mobile` | 202 `challengeId, expiresAt, resendAfter` |
| POST | `/auth/signup/verify` | `challengeId, otp` | 201 `token, user` |
| POST | `/auth/signup/resend` | `challengeId` | `challengeId, expiresAt, resendAfter` |
| POST | `/auth/google` | `credential` (Google ID token) | `needsDetails: false, token, user` **or** `needsDetails: true, challengeId, email, name` |
| POST | `/auth/google/complete` | `challengeId, name, isAdult: true`, optional `countryCode, mobile` | 201 `token, user` |
| POST | `/auth/login` | `email, password` | `requiresOtp: false, token, user` **or** `requiresOtp: true, challengeId` |
| POST | `/auth/login/verify` | `challengeId, otp, rememberDevice` | `token, user` |
| POST | `/auth/login/resend` | `challengeId` | new expiry |
| POST | `/auth/password/forgot` | `email` | `challengeId` (same answer for unknown emails) |
| POST | `/auth/password/resend` | `challengeId` | new expiry |
| POST | `/auth/password/reset` | `challengeId, otp, password, confirmPassword` | message; user must log in again |
| POST | `/auth/password/change` 🔒 | `currentPassword, newPassword, confirmPassword` | `token, user`; other devices signed out |
| POST | `/auth/refresh` | none (cookie) | `token, user` |
| POST | `/auth/logout` | none (cookie) | message |
| POST | `/auth/logout-all` 🔒 | none | message |
| GET | `/auth/me` 🔒 | | `user` |
| GET | `/admin/users` 👑 | query: `search, role, status, page, limit` | `users, total, page, pages` |
| PATCH | `/admin/users/:id/status` 👑 | `status: "active" \| "blocked"` | `user` |

🔒 signed in · 👑 admin only. `user.role` is `admin` or `normal`. Sign-up always creates `normal`.

Passwords: 8 to 72 characters with upper case, lower case, a number and a special character.

## Error codes

| Code | What the UI should do |
|---|---|
| `VALIDATION_ERROR` | Show field errors from `issues[]` (`path`, `message`) |
| `INVALID_OTP` | Show message (`attemptsLeft`) |
| `CHALLENGE_EXPIRED` | Go back to the first step |
| `RESEND_COOLDOWN`, `RESEND_LIMIT`, `OTP_LIMIT`, `RATE_LIMITED` | Show message; count down `retryAfter` if present |
| `INVALID_CREDENTIALS` | Show message |
| `ACCOUNT_LOCKED` | Count down `retryAfter`; offer "Forgot password" |
| `ACCOUNT_BLOCKED` | Show message |
| `EMAIL_TAKEN` | Send to login |
| `GOOGLE_DISABLED`, `GOOGLE_TOKEN_INVALID`, `GOOGLE_EMAIL_UNVERIFIED`, `GOOGLE_NOT_ALLOWED`, `GOOGLE_MISMATCH`, `GOOGLE_LINK_NOT_ALLOWED` | Show message; offer email login |
| `MAIL_FAILED`, `SERVICE_UNAVAILABLE` | Offer retry |
| `TOKEN_EXPIRED` | Refresh and retry |
| `NO_SESSION`, `SESSION_EXPIRED`, `INVALID_TOKEN`, `TOKEN_MISSING` | Show logged-out state |

Admin management of books and bundles: see `KIDS_CATALOG.md`.

## Protecting new kids routes (products, orders and so on)

```js
import { kidsAuth, requireKidsRole } from "../../Middleware/kidsAuth.js";
import { KIDS_ROLES } from "../../config/kids.js";

router.get("/orders", kidsAuth, listMyOrders);                                    // req.kidsUser
router.post("/products", kidsAuth, requireKidsRole(KIDS_ROLES.ADMIN), addProduct);
```

Use these guards, not Target Trek's `auth` / `isAdmin`. Requests with a kids token get the 1 MB body
limit (`Middleware/bodyLimits.js`), so large admin uploads should go to S3 with presigned URLs.
