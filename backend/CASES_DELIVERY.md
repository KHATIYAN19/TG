# Case Files: home delivery (physical kit)

Admin > Cases > **Shipping**. Off by default: the shop stays "PDF download only" until an admin switches **Settings > Home delivery** on.

## The flow
1. Admin sets the mode (and an optional flat delivery charge, "free above ₹X", and whether the PDF download is also kept). Applies to **new** orders; the mode is stored on each order (`delivery.type`).
2. Checkout shows the delivery charge. The server adds it to the total (`services/caseFiles/pricing.js` `quote(prices, offer, delivery)`); a buyer who saw a different total gets `PRICE_CHANGED`.
3. After payment the buyer gets **"Payment received: add your address to confirm your order"** (not the download mail). The link opens their private order page at the address form.
4. The buyer submits the address (`POST /api/case-files/orders/:id/address`, private token). The order is **confirmed** and a confirmation email goes out. The address can be changed until a courier is booked.
5. Admin books the parcel (Shiprocket: book > choose courier > pickup > label/manifest/invoice) or adds one sent with their own courier. Optional **auto-book** does book + courier + pickup when the address is confirmed.
6. Shiprocket's webhook (or the 10-minute backup poll, or "Sync now") moves the parcel; every change is pushed to the buyer's and admin's open pages over WebSocket and the buyer is emailed (shipped, out for delivery, delivered, missed, returning, delayed).
7. A buyer who never gives an address is reminded after the admin's "remind after" hours (default 24), at most twice.

## Buyer pages
- `/cases/order/:id?token=…` the private order page: address form, live tracker, files (if PDFs are kept).
- `/cases/track` **Check order details**: order ID + the email or mobile used at checkout. Read-only (address partly hidden). It can email the private link again.

## Policy (shown at checkout, on the order page, in every delivery email, in the footer)
No cancellation, no refund. A replacement is sent only if the item is wrong or damaged: the buyer emails a video of opening the parcel. Admin: order > **Send a replacement** makes a new parcel and emails the buyer.

## Admin can, per order
Edit the address · hold / release · private notes · book, choose courier (or see prices), request pickup, print label/manifest/invoice, sync, cancel · add an own-courier parcel · set any status by hand (with or without an email) · send any of the 12 emails or their own message · turn a PDF order into a delivery order (and back until a parcel is booked).

## Server setup
- `SHIPROCKET_EMAIL`, `SHIPROCKET_PASSWORD` (an API user), optional `SHIPROCKET_PICKUP_LOCATION`. Same account as the kids store (`services/kids/fulfilment/shiprocketClient.js`).
- Webhook: Shiprocket > Settings > API > Webhooks, token = `SHIPROCKET_WEBHOOK_TOKEN` (16+ chars), address `…/api/case-files/delivery/updates`. A Shiprocket account has ONE webhook: the kids address (`/api/kids/delivery/updates`) hands a parcel to the cases when it isn't a kids parcel, so either address works for both.
- Shiprocket has no test mode: real keys act on the real account.

## Code map
`config/caseShipping.js` stages and labels · `services/caseFiles/delivery.js` address, shipments, timeline, views, webhook apply · `shipping.js` the Shiprocket steps (locked, one at a time) · `shippingMail.js` the emails · `shippingJobs.js` reminders and backup polling · `socket.js` WebSocket `/ws/case-orders` · `controllers/caseFiles/delivery*.js` · tests: `npm run test:delivery`.

## WebSocket
`ws://host/ws/case-orders`, first frame `{type:"watch", orderId, token}` (private token or lookup token) or `{type:"admin", token}`. Connections live in one server's memory; with several instances a change handled by another instance reaches a page at its next minute refresh.

## Speed
The settings row is cached for 5 s (cleared on every write) so shop, checkout and payment reads cost no database round trip; the public shop answers are cached (60 s, refreshed in the background). New queries are indexed (`delivery.type+stage+paidAt`, `delivery.shipments.awb`, `sr.orderId`, `sr.ref`, `buyer.phone`) and read with `select`/`lean`.
