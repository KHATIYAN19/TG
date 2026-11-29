# Target Trek CA: website

React 19 + Vite + Tailwind. Sign-up, login (password or Google), password reset, and a placeholder profile page.
It talks to `/api/ca` in `../backend` (API and rules: [`../backend/CA_AUTH.md`](../backend/CA_AUTH.md)).

## Run it locally

1. Backend: in `backend/.env` add
   ```
   CA_PRODUCT_NAME="Target Trek CA"
   CA_LOGIN_OTP_ROLES=admin
   CA_DEV_LOG_OTP=true          # prints email codes in the backend terminal; ignored in production
   ```
   then `cd backend && npm run dev` (port 5001).
2. Website: `cd ca-client && npm install && cp .env.example .env && npm run dev`, then open http://localhost:5175.

The dev server proxies `/api/ca` to the backend. If you get logged out on every reload locally (some browsers,
e.g. Safari, refuse secure cookies on http), set `COOKIE_SECURE=false` in your **local** backend `.env` only.

## Rules the screens follow
- One slot is for one student.
- Students never see a guide's name: they see the guide's CA record (`components/guide/GuideRecord.jsx`).
- A guide (partner or admin) must fill that record (`GuideProfileEditor.jsx`) before adding slots.

## Guide area (`/host`, accounts that can create slots)
| Page | What it does |
|---|---|
| `/host` | my slots: booked or open, the student's questions, submit / edit / cancel / copy / delete, submit many |
| `/host/new` | add many slots at once (date range, weekdays, times) or one by one (`admin/sessions/SlotPicker.jsx`) |
| `/host/slots/:id` | edit a slot |
| `/host/profile` | CA record, with a preview of what students see |

Admins use `/admin/guide-record` for their own record and `/admin/users/:id/guide-record` to edit or check others.

## Student pages (no login needed except My bookings)

| Page | What it does |
|---|---|
| `/` | home page (`public/HomePage.jsx`: all its words are in that file) |
| `/sessions`, `/sessions/:slug` | open slots only, and one slot with the guide's full record |
| `/sessions/:slug/book` | details, preparation, questions, then payment |
| `/booking/status?ref=` | confirms the payment, shows meeting details, pay again or give up the seat |
| `/my-bookings` | sign in: meeting details, edit questions, cancel (with refund details), refund status |

Admin booking screens: `/admin/bookings`, `/admin/bookings/:id` (cancel, refunds, resend email) and
`/admin/booking-settings`. `src/lib/checkoutRunner.js` is a copy of the main site's gateway runner: keep them in step.
Rules and API: [`../backend/CA_BOOKING_API.md`](../backend/CA_BOOKING_API.md).

## Admin dashboard (`/admin`)

Accounts with admin permissions land here after login; everyone else lands on `/profile`.

| Page | What it does |
|---|---|
| `/admin` | counts, newest users, sessions waiting for review |
| `/admin/users` | search, filter, sort, bulk actions, CSV export, add user, per-user session counts |
| `/admin/users/:id` | profile, edit, role, suspend / block / delete / restore / erase, devices, hosting rules, notes, activity |
| `/admin/users/:id/sessions` | that user's guidance sessions, hosting rules, remove all from public |
| `/admin/sessions`, `/new`, `/:id`, `/:id/edit` | every session: review, create (one or many dates), edit and all actions |
| `/admin/settings` | platform rules for guidance sessions |
| `/admin/activity` | audit log |

Code is in `src/admin/` and is downloaded only when an admin opens it. Buttons are hidden by `user.permissions`,
and the API checks each request again. Each account action is data in `users/userActions.jsx` or
`sessions/sessionActions.jsx`, shown by one dialog (`ui/ActionDialog.jsx`).

## Google sign-in
Set `GOOGLE_CLIENT_ID` (or `CA_GOOGLE_CLIENT_ID`) in the backend. In Google Cloud Console add
`http://localhost:5175` and the live site's address to that client's **Authorized JavaScript origins**.
The website needs no Google setting: it gets the client id from the API. No id = no Google button.

## Deploy
- Website: build `npm run build`, publish `dist/`. Set `VITE_API_URL` to the backend's URL.
- Backend: set `CA_FRONTEND_URL` to the website's address (otherwise CORS blocks it) and `CA_LOGIN_OTP_ROLES=admin`.
- Best: serve the website and API from the same parent domain (e.g. `ca.targettrek.in` and `api.targettrek.in`),
  so the login cookie is not a cross-site cookie.

## Where to change things

| What | File |
|---|---|
| Colors (light only) | `src/theme/theme.css` (then `npm run check:colors`) |
| Fonts | `index.html`, `tailwind.config.js` |
| Shared field / card styles | `src/styles/index.css` |
| Product name | `CA_PRODUCT_NAME` (backend), `VITE_PRODUCT_NAME` (fallback) |
| Side panel text, terms and support links | `src/config/product.js` |
| Routes | `src/App.jsx` |
| Page after sign-in | `src/auth/guards.jsx` (`AFTER_AUTH_PATH`) |

Use theme color names (`bg-surface`, `text-muted`, `bg-primary`). Tailwind's own palette is switched off on
purpose, so every new page follows the theme file.

For roles, show or hide features using `user.permissions`, and enforce the same permission in the API.
