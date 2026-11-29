# CA booking, payments, cancellation and refunds

A **guidance session** is not a class: **one student** books a slot with a guide to ask **their own questions**.
Students are never sent the guide's name (screens, API or email); they see the guide's CA record.

Every booking email has a **private link** (`/booking/status?ref=...#k=...`) that opens the booking without logging
in. The key is derived from the server secret (only its hash is stored); changing `CA_JWT_SECRET` or `JWT_SECRET`
stops old links working. Anyone holding the link can see that booking and its meeting details; cancelling still needs
a sign-in.
Sessions: [`CA_GUIDANCE_API.md`](CA_GUIDANCE_API.md). Login: [`CA_AUTH.md`](CA_AUTH.md).

## The flow

```
browse ─► form (name, email, phone, preparing for, stage, questions) ─► seat held (15 min) ─► gateway window
                                                                                           │
          gateway confirms the money AND the amount (browser, return page, webhook or job) ◄┘
                                                   │
                     confirmed ─► email with meeting link, passcode, instructions ─► host told
                                                   │
       sign in ─► My bookings ─► Cancel ─► window shows paid / fee / refund ─► confirm ─► refund
```

Free sessions are confirmed at once. No login is needed to book; **cancelling needs a login**.
"My bookings" = bookings made while signed in, plus bookings with the account's **verified** email.

## Payments

All gateway work goes through the shared `services/payments` (Razorpay, Cashfree, PayU). Choose with
`CA_PAYMENT_GATEWAY` (default `PAYMENT_GATEWAY`). Test or live follows the keys.

| Setting | Needed for |
|---|---|
| `CA_FRONTEND_URL` | links in emails and the return from the gateway. **Required in production** |
| `CA_BACKEND_URL` (default `BACKEND_URL`) | Cashfree / PayU return address and webhooks |
| Webhook `{backend}/api/ca/payments/webhook/razorpay` | add in the Razorpay dashboard (uses `RAZORPAY_WEBHOOK_SECRET`). Cashfree gets its own per order |

A booking is confirmed only after the gateway confirms it. If the browser closes, the webhook or the background job
(every 2 minutes) confirms it. If money arrives after the seat was given away or the session was cancelled, the booking
is cancelled and the full amount is owed back. A second payment for one booking is flagged for refund.

## Cancellation

| Admin rule | Default |
|---|---|
| `cancellationEnabled` | **off** |
| `cancelCutoffHours` | 24 |
| `cancelFeeType` + `cancelFeeValue` | percent, 0 (or `flat` rupees; never more than was paid) |
| `autoRefund` | **off** |
| `bookingEnabled`, `holdMinutes`, `closeMinutesBefore` | on, 15, 30 |

- **Terms are fixed at booking.** If cancelling was allowed then, that cutoff and fee apply, even if rules change.
  If it was off and an admin turns it on later, the current rules apply.
- Nobody can cancel after the start.
- If the **time changes** after booking, the student may cancel for a **full refund** until it starts.
- If a host or admin **cancels, rejects, removes or takes down** a session, every booking is cancelled with a
  **full refund, no fee**.
- A session with upcoming bookings cannot be unpublished, withdrawn, deleted, or shrunk below the booked seats.
  A session or host account with paid bookings cannot be permanently erased.

## Refunds

`refundState`: `none`, `due` (owed, not started), `processing`, `refunded`, `failed`.
`autoRefund: true` sends the refund as soon as a booking is cancelled; otherwise an admin starts it.

Safety: the amount is reserved before the gateway is called (no double refunds). If the gateway does not answer, the
refund is `unknown` and stays reserved. **Check status** asks the gateway; **Send again** reuses the same refund id;
**Set result** is for after checking the gateway dashboard. PayU can only report on a refund it gave an id for.
Refunds made in a gateway dashboard are logged with "Record manual refund". Gateway refund webhooks are not read:
the background job asks about open refunds.

## API (`/api/ca`)

### No login
| Route | Body |
|---|---|
| `GET /bookings/options` | choices and the current cancellation policy |
| `POST /bookings` | `sessionId, name, email, countryCode?, mobile, preparingFor, stage, questions?, priceInr, acceptTerms` → `booking, key, checkout` |
| `POST /bookings/:reference/status` | `key, proof?` (Razorpay's signed result) |
| `POST /bookings/:reference/pay` | `key` → new `checkout` |
| `POST /bookings/:reference/release` | `key`: give up an unpaid seat |
| `ALL /payments/callback/:gateway` | the browser returning from a gateway |
| `POST /payments/webhook/:gateway` | gateway notifications (signature checked) |

`key` is a private token returned once. The website keeps it in the browser. It is never sent to the gateway.

### Signed in
| Route | Body |
|---|---|
| `GET /me/bookings`, `GET /me/bookings/:id` | with `meeting` (confirmed only) and `cancel` |
| `GET /me/bookings/:id/cancel-quote` | `quote { canCancel, paidPaise, feePaise, refundPaise, message }`, `autoRefund` |
| `POST /me/bookings/:id/cancel` | `reason?, expectedRefundPaise` (must match the quote, else `QUOTE_CHANGED`) |
| `PATCH /me/bookings/:id/questions` | `questions` |

Host: `GET /host/guidance-sessions/:id/bookings` → names, level, stage and questions. **No email or phone.**

### Admin (`/api/ca/admin`)
| Route | Permission | Body |
|---|---|---|
| `GET`, `PUT /booking-settings` | `bookings:manage` (saving also needs `bookings:refund`) | the rules above |
| `GET /bookings/stats`, `GET /bookings`, `GET /bookings/:id` | `bookings:manage` | `search, status, refundState, sessionId, hostId, page` |
| `POST /bookings/:id/cancel` | `bookings:manage` (+ `bookings:refund` if paid) | `reason, refund: full\|policy\|none\|custom, amountInr?` |
| `POST /bookings/:id/check-payment`, `/resend-email` | `bookings:manage` | |
| `POST /bookings/:id/refunds` | `bookings:refund` | `amountInr, reason, gatewayOrderId?` (extra payment) |
| `POST /bookings/:id/refunds/manual` | `bookings:refund` | `amountInr, note` |
| `POST /bookings/:id/refunds/:refundId/check`, `/retry`, `/mark` | `bookings:refund` | mark: `status, note` |

The `admin` role has both booking permissions.

## Files

```
config/ca/booking.js              choices, statuses, default rules
models/ca/CaBooking.js            collection ca_bookings (financial records: never deleted)
services/ca/booking/              service (create, confirm, cancel), policy (fee maths), refunds, gateway, mail, jobs
controllers/ca/booking/           public, my, admin, payment (return + webhook)
routes/ca/caBookingRoutes.js, caAdminBookingRoutes.js
tests/ca/booking.integration.test.mjs, fakeGateways.mjs
```

Tests run the real gateway adapters against in-memory fakes. **They are not a substitute for a real test-mode
payment and refund on each gateway you plan to use.**
