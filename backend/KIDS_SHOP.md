# Kids shop: physical products, cart, part cancellations and ratings

Extends `KIDS_CATALOG.md` and `KIDS_ORDERS.md`. Money is in paise.

## Where things are

| Who | Page | What |
|---|---|---|
| Buyer | `/shop`, `/shop/:slug` | flash cards, games, puzzles, toys, kits; photos, videos, details, ratings |
| Buyer | `/cart`, `/cart/checkout` | products and printed books together, offers, free-delivery bar, one payment |
| Buyer | `/payment/result`, `/library` | address, tracking, cancel some or all, rate each item |
| Admin | `/admin/products` | add and edit products, stock, publish, trash |
| Admin | `/admin/settings` | Cart & delivery, Cancellation |
| Admin | `/admin/coupons` | "Show in the cart" |
| Admin | `/admin/orders/:id` | cancel some items, see each refund's sum, send refunds |

## Rules

**Delivery** (cart orders): one charge per order. Free when the items' total (before any coupon) reaches
`delivery.freeAbovePaise`, or when every item ships free. The single-book "Order printed book" button is unchanged
and still uses that book's own charge and fee.

**Offers:** active coupons with `showInCart` are listed in the cart, marked eligible or "Add ₹X more".

**Cancellation fee per unit:** product setting (`default | none | flat | percent`). A printed book with its own
fee keeps it; otherwise the store rule. A percent is taken from the price after the coupon share.
`cancellation.shippedFeePaise` is added once per cancellation after shipping.

**Rules are copied onto each order**, so changing settings affects new orders only.

**Refund** = cost of kept items before − cost after − fee. So `paid = kept items + all refunds + all fees`.
- Each cancelled unit takes its share of the coupon with it (that part was never paid).
- Buyer's choice only (or store with "charge the fee"): the coupon is taken back if kept items fall below its
  minimum; delivery is charged if an order that shipped free by amount falls below that amount. Both are switches.
- Never a fee or penalty when stock ran out, when the order was paid twice, or when the store cancels without "charge the fee".
- **"Buyers can cancel" off means off:** no buyer can cancel any order, old or new, at any stage, paid or not,
  including one that was oversold or paid twice, and no cancel button is shown. The same holds for an item marked
  "buyers can't cancel". Staff can always cancel: watch for **No stock** and **Paid twice** in Admin → Orders.
- **An order placed while it was off never gets it,** even after it is switched on again (`buyerCanCancel` on a single
  printed order, `cart.rules.buyerCanCancel` on a cart; paid or not). Single printed orders from before this was
  recorded follow the switch as it is now. A cancel button needs both: allowed when ordered, and allowed now.
- A cancellation never makes the buyer owe more; the new charges are reduced to fit.
- Units cancelled before shipping go back to stock. After shipping, add them back by hand when they return.

**Refunds are sent by an admin**, one at a time per order. A later cancellation is added to a refund not sent yet,
starts a new one if the last has finished, or waits (`refundQueuedPaise`) while one is on its way. Each refund has
its own gateway id. Finished ones are in `refundHistory`; totals use `refundedBeforePaise` plus the current one.

**Ratings:** one per item per email, only after delivery, never for a fully cancelled item. In `kids_reviews`,
`book` holds the reviewed id (book or product) and `kind` says which, so old reviews need no migration.

**More cancellation controls** (Settings → Cancellation): until packing or shipping, times per order, ask for a
reason, no fee for N hours after paying, a cap on fees per order, give the coupon back after a full cancel. Staff
can type their own fee. Printed books have the same "can be cancelled" and fee choices as products.

**An item's fee is never more than what was paid for that item.** So cancelling one by one or all together gives
the same totals. If one step's refund is too small to cover a new delivery charge, the rest is collected from the
next step; if there is no next step, or the money isn't there, the rest is waived. The buyer never owes extra.

**Coupons:** each can follow the store rule, always take the discount back below its minimum, or keep it.

## Refunds and replacements after delivery

- Each product and printed book sets: refund days, replacement days (0 = not offered), return fee
  (none, flat or percent per unit) and replacement fee (flat per unit). Copied onto the order.
- Settings → Refunds & replacements: on/off; damaged or wrong items accepted on every item for N days (default 0);
  no fee when it is the store's fault; coupon and delivery rules.
- `requested → approved → (received) → completed`, or `→ replacement_shipped → completed`; `rejected`, `withdrawn`.
  Units in an open or completed request can't be asked about again.
- **Refund:** staff "Record refund", then send it with "Initiate refund" (same refund queue as cancellations).
  The coupon share comes off; with "charge the fee" on, the return fee and coupon re-check apply. Delivery is
  returned only if everything came back faulty and no fee is charged.
- **Replacement fee:** after approval the buyer pays it online as a separate payment. It can't be sent unpaid.
  If rejected or changed to a refund, staff press "Pay back replacement fee". Sending takes new stock.
- "Put back into stock" is staff's choice and happens once.
- Orders placed before this feature have no policy copied on them, so they can't raise requests online.
- Not built: buyer photo uploads, courier pickup booking, exchange for a different item.

| Method | Path |
|---|---|
| POST | buyer `…/:orderId/returns/quote`, `/returns`, `/returns/:id/withdraw\|pay\|verify` (order key or signed in) |
| GET | `/admin/returns?view=review\|open\|done\|all`, `/admin/orders/:orderId/returns/:id/refund-preview` |
| POST | `/admin/orders/:orderId/returns/:id/approve\|reject\|receive\|complete-refund\|ship\|complete-replacement\|switch-to-refund\|refund-fee` |

## Printed bundles

A printed bundle is one cart line (`kind: "bundle"`); one unit is one whole set. The order line keeps `bundle` and
`parts` (the books as ordered, with the stock taken from each).

- Stock is the scarcest book. A book also in the cart on its own must be enough for both.
- Rules come from the books: cancellable only if all are; refund and replacement days are the shortest; fees are
  each book's fee on its share of the bundle price, added up.
- Cancelled, returned and replaced only as whole sets. Sets aren't rated; each book can be rated from its own page.
- Admin → Bundles creates both kinds. A bundle is **either** a printed set **or** a printable one, never both.
- Public: `/store/bundles?format=physical|digital|any` (without it, digital). The website asks for `any`; each answer
  says its `format` and lists its books in `items`. `/store/books/:slug` returns `bundles`: the live sets holding that book.
- The `/books` page uses `/store/shelf`: books and sets in one paged list (`format=physical|digital|bundles`, or none for all),
  with the same search, filters and sorts as `/store/books`. A set matches when one of its books passes the filters.
- A printable set is not a cart line. It is bought at once: `/checkout?type=bundle&slug=…` (one payment, every book's files).

## Printable books (digital copies)

The website calls a book's digital copy a **printable book**. It can be bought on its own or in the cart
(`kind: "printable"`, one copy per book). Printable sets are described above.

- **Printable-only cart:** a normal download order (`kind: "digital"`): no delivery, files at once. Each line's
  `pricePaise` is what was paid for it (coupon already taken off).
- **Mixed cart:** a parcel order whose printable lines have `format: "digital"`. Their files open at payment. They
  take no stock, don't count towards delivery or free delivery, and a buyer can never cancel them (not even on a double
  payment). If the buyer cancels everything else, the parcel is closed (`delivery.status: "cancelled"`, no
  `cancellation`) and the downloads stay. A store cancellation of the whole order removes them too.
- **Final sale:** a buyer can't cancel, return or get a refund for a printable book, whenever it was bought and
  whatever an older book setting said (`formats.digital.return*` is no longer used). A refund request already open
  before this rule can still be approved or rejected by staff. Money back for a double payment or files we failed
  to provide is given by staff.
- Signed-in buyers can't buy a printable book they already own (`ALREADY_OWNED`).

**Not reopened:** a cart order with cancellations can't be "un-cancelled" by editing it. Order again.

## API

| Method | Path | Notes |
|---|---|---|
| GET | `/api/kids/store/shop`, `/store/products`, `/store/products/:slug`, `/store/products/:slug/reviews` | public |
| POST | `/api/kids/checkout/cart/quote` | `{ items: [{ kind: book\|product, slug, quantity }], couponCode?, email? }` |
| POST | `/api/kids/checkout/cart/orders` | adds contact details and `expectedTotalPaise` (`409 PRICE_CHANGED` if stale) |
| POST | `…/:orderId/cancel-quote`, `…/cancel` | `lines?: [{ lineId, quantity }]`; no lines = everything cancellable |
| POST | `/api/kids/reviews`, `…/checkout/orders/:orderId/reviews` | `kind: "product"` for products |
| | `/api/kids/admin/products…` | same shape as `/admin/books`, without formats |
| POST | `/api/kids/admin/orders/:orderId/cancel-items` | `{ lines?, chargeFee, note, preview, expectedRefundPaise? }` |
| PATCH | `/api/kids/admin/settings` | `shop`, `delivery`, `cancellation` |

## Defaults after deploying

Cart on, delivery ₹49, free from ₹999, **no store cancellation fee**. Set yours in Admin → Settings.
Deploy the backend to every server that reads the shared email queue.

## Sample data

`npm run kids:shop-sample` adds 9 `sample-…` products, one video and coupons `SAMPLE200` (₹200 off above ₹2,000)
and `SAMPLE10`. `npm run kids:shop-sample -- --remove` takes them out (ordered ones are archived). Remove before launch.

## Not built

Cash on delivery, product variants (size or colour), a cart saved to the account (it stays on the device).
Sending an order in several parcels is in `KIDS_FULFILMENT.md`.
