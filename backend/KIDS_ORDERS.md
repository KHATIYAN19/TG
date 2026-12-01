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
paid     ─▶ downloads page + My orders      and one email from purchases@ (see "Downloads" and "Email")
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
- **Guest email:** always sent, even when "send an email after each purchase" has been switched off (then without attachments).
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

**Printable (digital) books are final:** a buyer can never cancel (`NOT_CANCELLABLE`), return or get a refund
(`NOT_RETURNABLE`) for one (`KIDS_SHOP.md`). A printed order can be cancelled by the buyer any time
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
| POST | `/orders/:orderId/verify` | optional `{ payload }` (Razorpay's three fields) → `state: paid\|pending\|failed`, `progress: processing\|none\|null`, `order` |
| GET | `/library/orders` | the My orders list: `orders[]` (one short line each: `orderId, stage, title, lines, units, printed, printable, files, amountPaise, at, cover`), `unconfirmed`. Two database round trips (one once pictures are remembered); never waits for the gateway |
| GET | `/library/orders/:orderId` | one order in full (the same `order` as `verify`), without asking the gateway first |
| POST | `/library/check-payments` | asks about up to 5 unfinished payments of the last 24 hours at once → `found, paid, processing, unreachable` |
| GET | `/library` | `purchases[]`, `unconfirmed` |
| GET | `/library/owned?slug=` | `{ owned, orderId }` |
| POST | `/library/:orderId/files/:fileId/download` | `url, fileName, expiresIn` (15 min), `downloadsLeft`; counts one download |
| POST | `/library/:orderId/download-all` | `path, fileName, fileCount, size, skipped, left{fileId: n}, expiresIn` (30 min); counts one download per file |

Without an account: the same two under `/checkout/orders/:orderId/…` with `X-Order-Key`. The ZIP itself is
`GET /downloads/zip/:token` (no headers: the signed token is the proof).

Codes: `NOT_FOR_SALE`, `ALREADY_OWNED` 409 · `PHONE_REQUIRED` 400 (Cashfree needs a mobile) ·
`DOWNLOAD_LIMIT`, `ACCESS_EXPIRED`, `ACCESS_REMOVED` 403 · `LINK_EXPIRED` 410 · `ZIP_TOO_LARGE` 413 · `FILE_UNAVAILABLE` 503 · `GATEWAY_SLOW` 504 · `PAYMENTS_UNAVAILABLE` 503 · `GATEWAY_ERROR` 502.

The public book page says `digital.canBuy`.

## Admin API (`/api/kids/admin`)

| Method | Path | |
|---|---|---|
| GET | `/orders` | `status, email, search, page`; `totals` are split into live, test and free |
| POST | `/orders/:id/recheck` | ask the gateway again |
| POST | `/orders/:id/resend-email` | works even when automatic email is off |
| | `/emails…` | see "The email centre" |
| PATCH | `/orders/:id/access` | `{ action: revoke\|restore, reason }` (does **not** refund) |
| POST | `/orders/:id/reset-downloads` | |
| GET / PATCH | `/settings` | `digitalSalesEnabled`, `email { sendAfterPurchase (default on), attachFiles, maxAttachmentMb (default 15, 1–20), supportEmail }` |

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

## The payment page

`/payment/result` shows one order in this order, with nothing folded away (`components/result/OrderResult.jsx`):
what happened (with the amount and order ID) → **downloads** → delivery progress → refund, if cancelled → **your
order** (every item and the payment summary) → **Complete payment** if unpaid, or the **delivery address** form with
"Place my order" → the saved address → returns → email note → cancel, only when allowed.
On a phone, "Add delivery address" appears at the bottom after the buyer scrolls past the top, and goes once the
form is on screen.

**My orders** (`/library`) is a list of identical rows: picture, name, date and items, price and kind, **one status**
(five colours: waiting for you, on the way, ready, delivered, over) and **at most one button** (Pay now, Add address,
Track or Download). What needs the buyer is grouped first; ten more show at a time. A row opens
`/library/:orderId`, which is the layout above: all downloads, tracking, address, returns and cancelling live there.
The old `GET /library` (every order in full) is no longer used by the website.

## Checking a payment

- **Result page:** the first answer is shown as it arrives, with a **Check payment status** button that stays on
  screen. It asks again by itself after 2, 2, 3, 4, 6, 8, 12 and 20 seconds, and at once when the buyer returns from
  the bank or UPI app. A failed question keeps the last answer and says why.
- **My orders:** an unpaid printed order has "Already paid? Check status"; the unconfirmed-payment notice has its own
  check button. Opening the page waits at most 2 seconds for the checks; they carry on after that.
- **Server:** one gateway request per order at a time, shared by taps, pages and webhooks. After
  `KIDS_PAYMENT_CHECK_TIMEOUT_MS` (10000) the buyer gets `GATEWAY_SLOW` (504) instead of waiting on. The same order
  isn't asked about from My orders twice within 5 seconds.
- **The webhook is still the fastest and surest way** a payment is confirmed, page open or not: set it up on the live server.

## Downloads

Code: `services/kids/orders/downloads.js` (server), `kids-client/src/components/library/Downloads.jsx` (screen).

**Where a buyer finds them:** the page made for it, `/downloads?order=…` (the email's button), the payment result
page, and each order card in My orders. All use the same component. A cart with printed items shows its printable
books the same way, without waiting for the parcel.

**On a phone, top to bottom:** "Your files are ready" → a warning if inside another app's browser, with "Copy my
link" → "Download all N files" (one ZIP, with its size) → each book with its cover and files → "Where do my files
go? How to print" (this device's steps first) → email note → order ID → track parcel / My orders.
Without the key and signed out, the page asks to log in and returns to the same order.

**One file:** the server signs a 15-minute S3 link that answers as an attachment, and the browser navigates to it
(no pop-up, nothing held in memory). A "Didn't start? Tap here" link stays under the file. One download starts at
a time across the page: in Safari a second tap would cancel the first.

**Download all:** two steps. `POST …/download-all` counts one download for each file included (files with none
left are skipped) and returns a signed link. Opening it streams a ZIP straight from S3: not compressed, exact
`Content-Length`, nothing stored on the server (`utils/zipStream.js`). The link may be fetched again for 30 minutes
without counting again; access is re-checked each time. Offered for 2 or more files up to 2 GB.
The ZIP's bytes **pass through the backend** (single files don't), so they use its bandwidth, and a proxy in front
of it must not buffer or cut long responses. A dropped ZIP starts again from the beginning.

**Names:** the book's title, plus the file's own title when the book has several (`Moon Adventures - Part 2.pdf`).
Never two alike in one order; any language is kept. The ZIP, single downloads and attachments use the same names.

**Checking a release** (not covered by the automated tests): on a real iPhone and Android phone, download one
file and "Download all" from a live order, open the ZIP, and tap the email's button from the Gmail app.

## Email

**Look:** every store email is built by `services/kids/emails/kit.js` (phone-first: 14px sides, full-width button);
the HTML and plain-text versions come from the same blocks. Account emails: `emails/account.js`; order emails:
`orders/mailTemplate.js`. Preview all of them without sending: `npm run kids:emails`.

Printed and cart orders email the buyer when paid, when the address is first saved, when shipped, when delivered,
and on cancellations, refunds and return updates. Accounts also get welcome and password-changed notices.

**Sender:** order emails come from `purchases@thedoodle.in` (`KIDS_PURCHASE_MAIL_FROM`); account emails and codes
stay on `no-reply@` (`KIDS_MAIL_FROM`). Replies go to the support address. Your mail provider must be allowed to
send as that address (a verified domain covers it).

**One email per order, whatever its size.** It names every file under its book, with its size and where it is:
1. As many files as fit in `maxAttachmentMb` (all attachments together) are attached, smallest first.
2. One button opens the downloads page, which has **every** file, of any size.
3. Then: access end date and download limit (if any), how to save and print on a phone, and the receipt.

Email can't carry very large files: providers stop at about 40 MB a message after encoding (attachments grow by
a third) and many inboxes stop at 20–25 MB. So big files are never split over several emails; they come from the
button. If the provider refuses the size, the same email goes at once without attachments. If it still fails twice
with files (say one can't be read from storage), the third try goes without them.

The button is a private link only for a buyer without an account. An account buyer logs in, then lands on the
same page. Printed carts attach their printable books to the first email only; later parcel emails link to them.

**Provider:** every kids email, sign-in codes included, goes through **Amazon SES only**. The platform's choice at
`/admin/mail` and its failover don't apply. To change later: `KIDS_MAIL_PROVIDER=ses|resend|mailtrap`, or
`platform` to follow `/admin/mail`. SES needs `AMAZON_ACCESS_KEY_ID`, `AMAZON_SECRET_ACCESS_KEY`, `AMAZON_REGION`,
permission `ses:SendEmail`, and `thedoodle.in` verified in that region.

**When it goes:** a paid order is marked pending and sent at once by the server that took the payment. A check
every 20 seconds retries a failed send after `KIDS_MAIL_RETRY_SECONDS` (60); one cut off by a restart is retried
when its 10-minute claim ends. SES gets 30 seconds plus time to upload the email (up to 4 minutes).
Tries 1–3 carry the attachments; later tries don't. The order keeps `email.lastFailure` and `email.note`
(why files weren't attached), shown on the admin order page, and each try is logged as `[kids mail] …`.

`KIDS_MAIL_USE_QUEUE=true` sends through the SQS email queue instead (`{ kind: "kids_order_mail", orderId }`;
the worker loads the files). The queue is shared with the platform and **a server running older code deletes job
types it doesn't know**; the check sends anything still waiting after `KIDS_MAIL_QUEUE_WAIT_SECONDS` (180).

**Development:** with `NODE_ENV=development` a server never emails live orders or checks live payments, in case it
shares the live database. Better: give development its own database and queue, or set
`KIDS_ORDER_JOBS_ENABLED=false` and `MAIL_WORKER_ENABLED=false`. Set `NODE_ENV=production` on the live server.
Links in emails use `KIDS_FRONTEND_URL`; unset in development they point to `localhost` and won't open on a phone.

Once an email has gone it is remembered, so retries don't send it twice.

**Automatic sending is on by default.** A store whose settings were saved before this keeps its saved value:
check Admin → Settings → Email → "Send an email after each purchase".

**Shared queue:** a server running code without this feature **deletes** job types it doesn't know. The order keeps
its own email status, and any server with this code sends mail still waiting after
`KIDS_MAIL_QUEUE_WAIT_SECONDS` (180). So deploy this code to every server that reads the queue.

## The email centre (Admin → Emails)

Every kids store email is recorded in `kids_emails`: order and download emails, sign-up, login and reset codes,
welcome, password changed and "you already have an account". Code: `services/kids/emails/log.js` (writing and
explaining), `actions.js` (what an admin may do), `controllers/kids/emailController.js`.

**What is kept:** who it went to, from, subject, status, the order, the files and whether each was attached, and
**every try**: when, how long, automatic or which admin, provider, message ID, files sent, and on failure the exact
error with a plain-language reason and what to do. A try is written down before sending, so one cut off by a restart
shows as "interrupted". Recording can never stop an email: a failure to record is only logged.
**Never kept:** codes (no copy of those emails at all) and private order links (stored as `#key=hidden`).
Records stay until their order is deleted for good, which removes them too.

**Statuses:** waiting, sending, retrying, sent, failed, stopped, replaced (a newer email about the order took its
place before it went). "Needs attention" = failed or stopped and not marked handled; the same figure is the count
beside **Emails** in the sidebar and on the dashboard.

**Retries by themselves:** order emails up to 6 tries; welcome and password-changed 3 (after 1 and 5 minutes).
Codes and "already registered" are not retried: the person is told at once and asks again.

**What an admin can do**
- **Retry / Retry now:** same record, six fresh tries. Optionally with or without attachments.
- **Send again:** for one already sent or replaced: a new record, linked to the old. Asks first, since the buyer
  may get two. A success settles the failed one it repeats.
- **Stop retrying**, **Mark as handled** (and undo), and for several at once: send again or mark handled
  (sent one after another).
- Order emails are **written again from the order as it is now** and go to its **current** address: to fix a typo,
  correct the buyer's email on the order, then retry. Account emails are re-sent as saved; codes can't be.
- Refused: while it is being sent, if it would overwrite a newer email still waiting, or a live order from a
  development server.

**Admin API** (`/api/kids/admin`): `GET /emails` (`view=all|attention|retrying|trouble|sent`, `status`, `category`,
`kind`, `search`, `orderId`, `from`, `to`, `page`) → `emails, total, overview, kinds` · `GET /emails/:id` ·
`POST /emails/:id/retry {files: same|attach|links}` · `…/stop` · `…/handled {handled}` ·
`POST /emails/bulk {ids (≤50), action: retry|handled}`.

**Older emails:** the first visit brings in orders whose email was sent, failed or waiting before the record
existed (latest 2,000), with their number of tries and last error, but no per-try detail or copy.

**Not tracked:** "Sent" means the mail service accepted the email. Bounces, complaints and opens need Amazon SES
event notifications, which aren't set up.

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
- To give money back for a printable book (a double payment, or files we failed to provide), refund it by hand in the
  gateway dashboard, then use "Remove access".

## Tests

`npm run test:kids` (orders: `tests/kids/orders.integration.test.mjs`; gateways, SQS, mail and S3 are faked).
