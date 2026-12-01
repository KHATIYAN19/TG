# Kids store: orders, payments, delivery, downloads and email

Digital copies and printed books can be bought. Printed **bundles** cannot yet.
Physical products, the cart, partial cancellation and product ratings are in `KIDS_SHOP.md`.

## Flow

```
book page ─ Buy ─▶ POST /orders            price read from the database, order saved as "created"
                   services/payments       same processor as Books / Arena (Razorpay or Cashfree)
            ◀───── checkout                browser opens the window (kids-client/src/payment/checkoutRunner.js)
payment  ─▶ /payment/result?order=…  ─▶  POST /orders/:id/verify ─▶ gateway confirms money AND amount ─▶ "paid"
            also: webhook, and a background check every 2 minutes (buyer closed the page)
paid     ─▶ library + download links        and, if the admin switched it on, the email
```

An order becomes `paid` only in `services/kids/orders/checkout.js` (`settleOrder`), once, however many times we hear of it.

## Checkout without an account, bundles, coupons, reviews

The website sells through the checkout form; no login is needed. A signed-in buyer's form is prefilled and
the order always uses the account email.

| Method | Path | Notes |
|---|---|---|
| POST | `/checkout/quote` | `{ type: book\|bundle, slug, couponCode?, email? }` → price, discount, total |
| POST | `/checkout/orders` | adds `name, email, countryCode, mobile, gateway?` → also returns `orderKey` |
| POST | `/checkout/orders/:orderId/verify`, `…/files/:fileId/download`, `…/reviews` | header `X-Order-Key` |
| GET | `/store/bundles`, `/store/bundles/:slug`, `/store/recommendations?like=` | public |
| GET | `/store/books/:slug/reviews` | public: average, count, stars, reviews |
| GET, POST | `/reviews/mine?slug=`, `/reviews` | signed in |
| GET, POST, PATCH | `/admin/coupons`, `/admin/reviews` (hide or show) | admin |
| DELETE | `/admin/coupons/:id` (permanent; orders keep their discount) | admin |

- **Order key:** an HMAC of the order number. It opens only that order. The browser keeps it, and the email link
  carries it after `#`. Changing `KIDS_JWT_SECRET` (or `JWT_SECRET`) breaks the links already emailed.
- **Guest email:** always sent, even when "send an email after each purchase" is off (then without attachments).
  Email must work in production, or a guest who changes device cannot get the files again.
- **Guest orders join an account** when someone signs in with that email and the email is verified.
- **Bundles** are digital: one order holds every book, each with its own access period and download limit.
- **Coupons** are the kids store's own. "Uses per email" is easy to get round with another email. For paid
  orders the total limit is counted at payment, so orders paid at the same moment can pass it slightly;
  fully free orders can't.
- **Reviews:** only buyers can write one (account, or order key), one per book per email, and can't change it.
  Admins can hide a review or edit its comment (`PATCH /admin/reviews/:id`; the original is kept and the shop says
  it was edited). Stars can be changed only when every paid order behind the
  review was a gateway test-mode payment. Names and rating totals can't be edited; `GET /admin/reviews/books` gives per-book figures. The page always shows
  the rating and count; written reviews appear only when the book's "Show written reviews" switch is on, up to
  the chosen number (`merchandising.showReviews`, `reviewsShown`).

### Rating totals

Each book keeps `rating { count, sum, verified, hidden }`; the average is `sum / count`. A new or changed review
moves the totals with one atomic `$inc`, and no page adds reviews up. Run `npm run kids:ratings` once after
deploying to set the starting totals, and again only if they ever drift (a failed update is logged, and
changing reviews directly in the database skips the totals).

## Printed books

```
book page ─▶ checkout (name, email, mobile, copies; no login) ─▶ payment ─▶ delivery address ─▶ order placed
delivery.status:  awaiting_address ─▶ placed ─▶ packed ─▶ shipped ─▶ delivered        (or cancelled)
```

**Leaving partway:** the buyer returns with the private email link (after payment) or by logging in, or creating an
account, **with the same email**, then opening **My orders**.

| Left | My orders shows |
|---|---|
| before paying | "Complete payment" (latest try per book, for 30 days) |
| paid, no address | "Add delivery address" |
| address given | status and tracking; the buyer can't change the saved address |

Nothing is emailed before payment, so an unpaid buyer has to come back on their own.

| Method | Path | Notes |
|---|---|---|
| POST | `/checkout/quote`, `/checkout/orders` | add `format: "physical"`, `quantity` |
| POST | `/checkout/orders/:orderId/pay` (key), `/orders/:orderId/pay` (signed in) | asks the gateway first, then `state` and `checkout` |
| POST | `…/:orderId/address` (same two forms) | `fullName, phone, altPhone?, line1, line2, landmark?, pincode, city, state` |
| PATCH | `/admin/orders/:orderId/delivery` | `status`; `shipped` needs `courier, trackingNumber, trackingUrl?`; `cancelled` needs `note`, optional `chargeFee` |
| GET | `/admin/orders` | also `kind`, `delivery` |

- **Paying later:** within 23 hours the same payment is reopened at the same price. A failed or older order is
  restarted under a **new order number** at today's price (`replacedBy`). If both get paid, one is marked `duplicateOf`.
- **Price:** price × copies − coupon + one delivery charge per order. Coupons never reduce the delivery charge.
- **Stock** is checked at checkout and taken at payment. If the last copy went in between, the order is flagged
  (`stockShort`): restock, or cancel and refund. See cancelling below.
- **Delivery** is within India only (10-digit mobile, 6-digit PIN). The PIN is not matched against city or state.
- **Parcels** (supplier orders, Shiprocket, own courier): see `KIDS_FULFILMENT.md`.
- **Not built:** cash on delivery (the book's COD switch does nothing), reminders to unpaid buyers.
- **Emails** are always sent for printed orders: payment received (with the address link), order placed, shipped,
  cancelled, refund started or completed.
- **Reviews** open once the order is marked delivered.
- Admin **Settings → Take orders for printed books** switches new orders off.

## Cancelling and refunds

**Printable (digital) books can never be cancelled** (`NOT_CANCELLABLE`); a refund is possible only where the book offers one (`KIDS_SHOP.md`). A printed order can be cancelled by the buyer any time
before delivery, including after it is shipped.

- **Fee:** set per book in the editor (`formats.physical.cancellationFeePaise`), charged per copy, copied onto the
  order when it is made, and never more than was paid. Refund = amount paid (including delivery) − fee.
- **No fee** before payment, when stock ran out, for a second payment of a restarted order, or when the store cancels
  (unless the admin chooses "Keep the cancellation fee").
- **Shown first:** the buyer sees paid, fee and refund. `cancel` must send that `expectedRefundPaise`;
  if it changed, nothing happens (`REFUND_CHANGED`).
- **Money moves only when an admin presses "Initiate refund"** (Orders → filter "Refund due").
- Paid after cancelling an unpaid order: the order is marked paid and cancelled, with a full refund due.
- Cancelled before shipping: stock goes back. After shipping: add it back by hand when the parcel returns.

```
refund.status:  requested ─▶ initiating ─▶ processing ─▶ refunded
                             ├─▶ failed       gateway refused: start again
                             └─▶ unconfirmed  no answer: wait 2 minutes, then check or start again
```

A retry first asks the gateway whether the earlier refund exists, using the saved refund id; a new id is made only
after the gateway reports that refund as failed. The background job checks open refunds every few minutes.
**Don't refund a cancelled order by hand in the gateway dashboard:** the store would not know about it.

| Method | Path | Notes |
|---|---|---|
| POST | `…/:orderId/cancel-quote` (key or signed in) | `paid, paidPaise, feePaise, refundPaise` |
| POST | `…/:orderId/cancel` | `expectedRefundPaise, reason?` |
| POST | `/admin/orders/:orderId/refund`, `…/refund/check` | admin; check never sends money |
| GET | `/admin/orders?refund=due` | cancelled orders waiting for a refund |

## Buyer API (`/api/kids`, signed in)

| Method | Path | Notes |
|---|---|---|
| POST | `/orders` | `{ slug, gateway?, phone? }` → `orderId, status, checkout` (`null` for a free book). A mobile number is required: `phone`, or the one on the account |
| POST | `/orders/:orderId/verify` | optional `{ payload }` (Razorpay's three fields) → `state: paid\|pending\|failed`, `order` |
| GET | `/library` | `purchases[]`, `unconfirmed` |
| GET | `/library/owned?slug=` | `{ owned, orderId }` |
| POST | `/library/:orderId/files/:fileId/download` | 5-minute attachment link; counts one download |

Codes: `NOT_FOR_SALE`, `ALREADY_OWNED` 409 · `PHONE_REQUIRED` 400 (Cashfree needs a mobile) ·
`DOWNLOAD_LIMIT`, `ACCESS_EXPIRED`, `ACCESS_REMOVED` 403 · `PAYMENTS_UNAVAILABLE` 503 · `GATEWAY_ERROR` 502.

The public book page says `digital.canBuy`.

## Admin API (`/api/kids/admin`)

| Method | Path | |
|---|---|---|
| GET | `/orders` | `status, email, search, page`; `totals` are split into live, test and free |
| POST | `/orders/:id/recheck` | ask the gateway again |
| POST | `/orders/:id/resend-email` | works even when automatic email is off |
| PATCH | `/orders/:id/access` | `{ action: revoke\|restore, reason }` (does **not** refund) |
| POST | `/orders/:id/reset-downloads` | |
| GET / PATCH | `/settings` | `digitalSalesEnabled`, `email { sendAfterPurchase (default off), attachFiles, maxAttachmentMb, supportEmail }` |

## Admin: editing, payments, deleting

The admin interface is specified in `kids-client/ADMIN_DESIGN.md`.

| Method | Path | |
|---|---|---|
| GET | `/admin/orders/:orderId` | one order with items, history and what may be changed |
| PATCH | `/admin/orders/:orderId` | `customer?, address?, stage?, courier?, trackingNumber?, trackingUrl?, adminNote?, notifyBuyer?` |
| DELETE | `/admin/orders/:orderId` | `confirm` (the order ID), `acknowledgeRefundOwed?` |
| POST | `/admin/orders/bulk-delete` | `orderIds` (≤50), `confirm: "DELETE"` |
| GET | `/admin/dashboard?days=7\|30\|90&mode=live\|test` | work waiting, figures against the period before, sales by day (India time), best sellers, latest orders and reviews |
| GET | `/admin/attention` | only the counts of work waiting |
| GET | `/admin/payments` | `state, gateway, mode, from, to, search, page`; totals split live and test |
| GET | `/admin/reviews/books/:bookId` | one product's star breakdown |
| GET, PATCH | `/admin/users`, `/admin/users/:id` | accounts with their orders; edit name, email, mobile, role, status, email verified |
| POST | `/admin/users/:id/sign-out` | end every session |

- **Editable any number of times:** buyer details, address, delivery step (forwards or back), tracking, private note.
  Each change goes into the order's history. Items and amounts are not editable: they must match the gateway.
- A **new buyer email** moves the order to the account that has verified it, otherwise to no account.
- A **cancellation can be undone** only while no refund has been sent or may be on its way.
- **Permanent delete** removes the order and its payment record and does not refund. It is refused while a refund is
  in progress, or when an unpaid order turns out to be paid; a refund still owed must be acknowledged.
  `kids_deletion_logs` keeps order ID, amount, gateway references and who deleted it, with no buyer details.
- **Users:** admins can't change their own role, status or email. Changing someone's role, status or email signs
  them out everywhere; a new email starts unverified unless the admin marks it.

## Email

**Look:** every store email is built by `services/kids/emails/kit.js` (phone-first: 14px sides, full-width button);
the HTML and plain-text versions come from the same blocks. Account emails: `emails/account.js`; order emails:
`orders/mailTemplate.js`. Preview all of them without sending: `npm run kids:emails`.

Printed and cart orders email the buyer when paid, when the address is first saved, when shipped, when delivered,
and on cancellations, refunds and return updates. Accounts also get welcome and password-changed notices.

When on, a paid order is marked pending and `{ kind: "kids_order_mail", orderId }` goes on the SQS email queue.
The queue never holds files: the mail worker loads them from S3 and attaches them while sending.
Files are split into emails of at most `maxAttachmentMb`; a bigger single file is left for the library.
Sent files are remembered, so retries don't resend them. Without SQS the mail is sent directly.

**Shared queue:** a server running code without this feature **deletes** job types it doesn't know. The order keeps
its own email status, and any server with this code sends mail still waiting after
`KIDS_MAIL_QUEUE_WAIT_SECONDS` (180). So deploy this code to every server that reads the queue.

## Setup

| Where | What |
|---|---|
| `backend/.env` | `PAYMENT_GATEWAY` (or `KIDS_PAYMENT_GATEWAY`), `KIDS_RAZORPAY_KEY_ID`, `KIDS_RAZORPAY_KEY_SECRET`, `KIDS_RAZORPAY_WEBHOOK_SECRET` (the store's own Razorpay account; set all three, or none to use the shared `RAZORPAY_*` keys), `CASHFREE_APP_ID`, `CASHFREE_SECRET_KEY`, `CASHFREE_ENV`. Production also needs `KIDS_FRONTEND_URL` and `BACKEND_URL` |
| `kids-client/.env` | `VITE_PAYMENT_GATEWAY=razorpay\|cashfree` (a preference; restart after changing). No secrets here |
| Razorpay dashboard | webhook `{BACKEND_URL}/api/kids/payments/webhook/razorpay`, events `payment.captured` and `order.paid`, secret = `KIDS_RAZORPAY_WEBHOOK_SECRET`; automatic capture on. Add it in the store's own Razorpay account |
| Cashfree | nothing: the webhook address is sent with each order (https only) |

Webhooks can't reach `localhost`; locally the result page and the background check confirm payments.

## Rules worth knowing

- A buyer keeps the files as they were when they paid, and those files are never deleted from storage.
- Download limits and expiry apply to website downloads, not to copies already emailed.
- Paying twice for one book marks the second order `duplicateOf`: refund one in the gateway dashboard.
- A printable book with no refund rule can only be refunded by hand in the gateway dashboard; then use "Remove access".

## Tests

`npm run test:kids` (orders: `tests/kids/orders.integration.test.mjs`; gateways, SQS, mail and S3 are faked).
