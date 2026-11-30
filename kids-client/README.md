# kids-client

Mobile-first React website for the kids store. API: `../backend/KIDS_AUTH.md`.

```bash
cp .env.example .env      # set VITE_GOOGLE_CLIENT_ID
npm install
npm run dev               # http://localhost:5174  (start the backend on port 5001 too)
npm run build
npm run check:colors      # contrast check
```

| To change | Edit |
|---|---|
| Colors (light only) | `src/styles/theme.css` |
| Brand name and domain (thedoodle, thedoodle.in) | `src/config/product.js`; also `index.html`, `public/site.webmanifest`, `backend/config/kids.js` |
| Logo | `src/components/brand/art.js`, then `npm run brand` to remake the files in `public/` |
| Home page text | `src/pages/home/content.js` and `HomePage.jsx` |

Pages: `/`, `/login`, `/signup`, `/forgot-password`, `/profile` (placeholder).

## Store (everyone)

`/books` lists published books with search, age and other filters; `/books/:slug` shows one book with its
pictures, videos, printed and digital prices and every detail. Ordering is not built yet.
Sample data: `npm run kids:sample` in `../backend`.

## Buying digital copies

`/bundles` and `/bundles/:slug` sell several books with one payment. "Buy now" opens `/checkout` (no login
needed: name, email, mobile with country code, coupon). Buyers land on `/payment/result` to download and
review; signed-in buyers also have `/library`. Admins have `/admin/bundles`, `/admin/coupons`,
`/admin/reviews`, `/admin/orders` and `/admin/settings`. See `../backend/KIDS_ORDERS.md`.

## Admin (kids admin accounts only)

| Page | What it does |
|---|---|
| `/admin/books` | All books: counts, search, filters, bulk actions, format switches, stock, history, trash |
| `/admin/books/new`, `/admin/books/:id` | Add or edit: details, ages, photos and videos, prices and formats, tax and safety, store settings |

Code is in `src/admin/` and is only downloaded when an admin opens it. Create an admin with
`npm run kids:admin` in `../backend`. Uploads go straight to S3, so the bucket's CORS must allow this
site (`../backend/scripts/setS3Cors.mjs`). API: `../backend/KIDS_CATALOG.md`.

Google Cloud Console: add `http://localhost:5174` and your live site to the client ID's
"Authorized JavaScript origins".

Production: host the API on a subdomain of the website (for example `api.thedoodle.in`).
Otherwise the login cookie is third-party, and browsers such as Safari may drop it, signing people
out when they reload.

## Search, answer and AI engines (SEO, AEO, GEO)

The app runs in the browser, so on Vercel each public page is also written on the server, for readers that don't run
JavaScript. Both sides build their tags from the same files, so they can't disagree.

| File | What it does |
|---|---|
| `src/seo/head.js` | Title, description, canonical, share card and schema.org data for every public page |
| `src/seo/faq.js` | The answers on `/faq`, the home page and each item page. **Change it when a store rule changes** |
| `src/seo/useSeo.js` | Applies them in the browser; `useNoIndex` keeps private pages out of search |
| `api/render.js`, `api/_html.js` | The server-sent page: tags plus the words. Unknown addresses get a real 404 |
| `api/sitemap.js`, `api/llms.js` | `/sitemap.xml` and `/llms.txt`, made from what is published now |
| `api/seo-image.js` | `/seo-image/:kind/:slug`, a lasting picture address (the stored links expire) |
| `public/robots.txt` | Allows everything except cart, checkout, account, search and admin |

- Needs `VITE_API_URL` on Vercel (the functions read it too; `KIDS_SEO_API` overrides it).
- The functions run only on Vercel: `npm run dev` shows the browser side.
- A new public route needs: an entry in `api/render.js`, `useSeo` on its page, and the sitemap. A new private route
  needs adding to `vercel.json`, `robots.txt` and the `PRIVATE` pattern in `SiteLayout.jsx`. Any other address is a 404.
- A new field on a book or product shown on its page should also be added to `api/_html.js`.
- Write each item's **Search title** and **Search description** in the admin; without them the title and short description are used.

After going live: add the site to Google Search Console and Bing Webmaster Tools, submit `/sitemap.xml`, and test a
book page in Google's Rich Results Test.
