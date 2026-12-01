# Kids store: costs, profit and the balance sheet

Admin → Finance. Management figures only: no GST, depreciation or stock valuation.

## What is recorded

- **Order spend** (`order.spend`): what one paid order cost. Product, packaging, courier, gateway fee, other. Admins only.
- **Entries** (`kids_finance_entries`): business cost, other income, asset bought, owner money in/out, loan received/repaid.
  The first three can be unpaid (`paidOn: null`). Delete moves to the trash; only trashed entries can be deleted for good.
  Types and categories are in `config/kidsFinance.js`. The spend parts are repeated in
  `kids-client/src/admin/finance/meta.js`.

## How it is counted (`services/kids/finance/report.js`)

- Sales = paid − refunds sent − refunds still owed + replacement fees kept.
- An order, its refunds and its spend count on the day the order was paid. So a later refund changes that earlier period.
- Net profit = sales − order spend + other income − business costs.
- Order spend counts as paid in cash.
- The balance sheet is as of today and balances by construction:
  cash + to receive + assets = bills + refunds owed + loans + owner's money + profit.
- Test payments are shown apart, without hand-typed entries.
- Nothing stops the same bill being typed both as an order's spend and as a business cost. The form warns about it.
- Deleting an order for good removes its sale and spend from the books.

## Admin API (`/api/kids/admin`)

| Method | Path |
|---|---|
| GET | `/finance/report?from&to&mode`, `/finance/options`, `/finance/orders?view&from&to&mode&search&page` |
| GET, POST | `/finance/entries` |
| PATCH, DELETE | `/finance/entries/:id` (DELETE = move to trash) |
| POST, DELETE | `/finance/entries/:id/restore`, `/finance/entries/:id/permanent` |
| PUT, DELETE | `/orders/:orderId/spend` (paid orders only) |

Tests: the `finance:` cases in `tests/kids/orders.integration.test.mjs`.
