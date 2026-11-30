# Parcels: supplier orders (Meesho), Shiprocket and own courier

A paid order with something to post is sent in one or more **parcels**. Each parcel holds some units of some items
and is sent in one of three ways. They can be mixed in one order.

| Way | Who updates it | Use it for |
|---|---|---|
| Supplier order | staff | ordered by hand on Meesho or another seller |
| Shiprocket | the courier (webhook), staff can override | stock you pack yourself |
| Own courier | staff | India Post or any other courier |

Meesho has no ordering API that we found, so this website never talks to Meesho: staff order there and type the updates.

## Daily work

Admin → **Fulfilment**: *Needs action*, *To order or book*, *Preparing*, *On the way*, *Delivered*, *Closed*, *All*.
Search by order, buyer, PIN, supplier order number or tracking number.

### Supplier (Meesho) order
1. Open the order → **Parcels** → **Add parcel** → *Supplier order*. Choose the items.
2. Press **Copy address**, place the order on Meesho, then **Edit parcel**: supplier order number, account used, what you paid, product link.
3. **Mark ordered** → **Mark shipped** → **Mark out for delivery** → **Mark delivered**. Each can email the buyer.
   **Update status** moves to any step, forwards or back. **Add timeline update** adds a line such as "Reached Pune".
4. Delivery code (OTP): **Add code**. Choose whether the buyer sees it. It is removed once the parcel is delivered,
   and is never written into the order history or an email.

One order from several suppliers, or several Meesho orders: add one parcel for each. The same supplier order number
on two parcels shows a warning.

### Shiprocket
1. **Add parcel** → *Shiprocket*: items, box weight and size, pickup place.
2. **Send to Shiprocket** → **Choose courier** (prices shown; this gives the tracking number) → **Request pickup**.
3. **Label**, **Manifest** and **Invoice** open their PDFs. Pack and hand over.
4. Updates arrive by webhook. **Refresh tracking** asks for them; a background job also asks about parcels quiet for 3 hours.
5. No reply while booking: the parcel says *Check the booking*. Look for the reference in their dashboard, then
   **Link existing booking**, or **Book again** (same reference).
6. To control a parcel yourself: Edit → switch courier updates off.

## Cancelling

| Action | Order | Money | Parcel |
|---|---|---|---|
| **Cancel parcel** | carries on; items can go in a new parcel | none | Shiprocket: cancelled there first ("already cancelled in their dashboard" skips the call) |
| **Cancel order / Cancel items** (admin or buyer) | as in `KIDS_ORDERS.md` and `KIDS_SHOP.md` | refund recorded; admin sends it | see below |

After units are cancelled from an order, for each parcel left with nothing:

- not ordered or booked yet: closed at once;
- booked with Shiprocket: cancelled through the API; a failure shows on the parcel and is retried 5 times;
- ordered from a supplier: **you must cancel it with the supplier**, then press **I've done this**;
- already on its way: you are told to get it back.

A parcel left with *some* items: if nothing is booked, the units are removed; otherwise you are told to change the booking.
An order with a parcel still out can't be permanently deleted.

## Order step

Worked out from the parcels, so refunds, returns, reviews and emails keep working:

- **delivered**: every unit is in a parcel and all are delivered;
- **shipped**: any parcel has left (or one was lost or returned and not sent again);
- **packed**: every unit is in a parcel and all are at least packed;
- **placed**: anything else.

While an order has parcels, the old "Mark shipped / delivered" buttons are off. Orders without parcels work as before.

## Rules for buyers

- They see per parcel: status, items, delivery partner name, expected date, timeline, your note, the code (if shown),
  and tracking (if shown).
- They never get: how it was sent, supplier details, cost, private notes or booking IDs (`fulfilment/buyerParcels.js`
  picks each field).
- Words never shown: Meesho, Valmo, Shiprocket, Kartrocket, the parcel's supplier name, and Settings → Parcels words.
  Typed partner names, notes and updates with them are refused; courier text with them is replaced; tracking
  numbers and links with them are hidden. **Buyer view** on the order shows the result.
- Once a parcel exists they can't change the address. If staff change it, open parcels are flagged.
- Units in a delivered parcel can't be cancelled (they use returns). A single printed-book order with a delivered
  parcel can't be cancelled by the buyer.

**What the website can't hide:** the parcel's packaging, label and invoice, and any SMS, call or WhatsApp that the
supplier or courier sends to the receiver's number. A hidden-word check also can't catch every way of naming a source
(a courier name or tracking-link domain you didn't list). Check with one real Meesho order what the receiver gets.

## Setting up Shiprocket

1. In Shiprocket create an **API user** (Settings → API). Add a pickup location.
2. Server `.env`: `SHIPROCKET_EMAIL`, `SHIPROCKET_PASSWORD`, `SHIPROCKET_WEBHOOK_TOKEN` (16+ random characters),
   optionally `SHIPROCKET_PICKUP_LOCATION`. Restart.
3. Shiprocket → Settings → API → Webhooks: URL `{BACKEND_URL}/api/kids/delivery/updates`, security token = the same value.
   Their rule: the whole URL must not contain `shiprocket`, `kartrocket`, `sr` or `kr` (check your domain too).
4. Admin → Settings → Parcels: usual box and pickup place; check the two "set up" badges.
5. **Test with one real, cheap parcel, then cancel it.** Their API has no test mode.

**Not verified against their docs:** endpoint paths and the webhook format come from Shiprocket's public pages.
The request and response *fields*, the courier price and pickup-location calls, the shipment cancel call and the
list of status words could not be read there. The tests use a fake built on the same assumptions. All of it is in
`services/kids/fulfilment/shiprocketClient.js` and the status map in `tracking.js`.

Delivery OTP: we found no Shiprocket API for it, so the code is only ever what staff type.

## Admin API (`/api/kids/admin`)

| Method | Path |
|---|---|
| GET | `/fulfilment?view=&source=&search=&page=`, `/fulfilment/options?pickups=1` |
| POST, GET | `/orders/:id/parcels`, `/orders/:id/parcels/preview` |
| PATCH, DELETE | `/orders/:id/parcels/:pid` |
| POST | `…/:pid/status`, `/updates`, `/resolve`, `/cancel` |
| PATCH, DELETE | `…/:pid/updates/:updateId` |
| PUT | `…/:pid/code` |
| POST, GET | `…/:pid/courier/book\|assign\|pickup\|document\|sync\|link`, `…/courier/rates` |

Webhook: `POST /api/kids/delivery/updates` with header `x-api-key`. Safe to receive twice and out of order.

## Not built

Cash on delivery, Shiprocket return pickups and NDR actions (use their dashboard), automatic courier choice,
courier charges in the profit figure, a parcel for a replacement (returns keep their own courier fields).

Tests: the `parcels:` cases in `tests/kids/orders.integration.test.mjs` (`npm run test:kids`).
