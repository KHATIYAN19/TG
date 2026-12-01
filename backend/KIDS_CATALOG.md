# Kids store: books and bundles (admin API)

Base URL `{BACKEND_URL}/api/kids/admin`. **Admin only**: send `Authorization: Bearer <token>` from the
kids login (`KIDS_AUTH.md`). Guests get 401, parents get 403.

- **Money is in paise** (whole numbers): ₹299 = `29900`. Prices include GST.
- `PATCH /books/:id` and `PATCH /bundles/:id` need the `version` you loaded. A stale one gets `409 VERSION_CONFLICT`.
- An update changes only what you send. Inside `formats`, `audience`, `media` and other groups, siblings are kept.
  Lists (authors, gallery, digital files, bundle books) and `dimensions` are replaced whole. `null` clears an optional value.
- Unknown fields are rejected.

## File storage (AWS, Google Cloud Storage, Cloudinary)

Where **new** uploads go is chosen in admin Settings > File storage (`PATCH /admin/settings` `{ "storage": { "provider": "aws" | "gcs" | "cloudinary" } }`).
A switch is accepted only after a test file works there. The upload steps below are the same for all three: post `fields` + the file to `url`.

* Books and orders keep only the file's `key`. `kids_file_locations` records which storage holds it; **no record = AWS**.
* Videos need a bucket: with Cloudinary chosen they go to Google Cloud Storage (AWS if Google is not set up).
* Cloudinary stores everything as private ("authenticated") raw files. Its plan limits file size, free accounts must allow PDF delivery,
  and admin downloads keep Cloudinary's file name.
* Moving old files from AWS to Google: `node scripts/moveKidsFilesToGcs.mjs` (report), `--copy`, `--switch`, `--rollback`.
  Keys never change and AWS originals stay, so a server without this code keeps working.
* A server without the `STORAGE_*` settings reads moved files from their AWS originals.
* Google bucket CORS: `node scripts/setS3Cors.mjs --gcs` (`--apply` sets it).

## The flow

```
1. Upload files     POST /uploads/presign  →  browser POSTs the file to S3  →  keep the returned `key`
2. Save a draft     POST /books            (only `title` is required)
3. Finish it        PATCH /books/:id       (response lists `publishIssues`)
4. Go live          POST /books/:id/publish
5. Run it           stock, format switches, edits, unpublish / archive / trash
6. Bundle           POST /bundles/preview → POST /bundles → POST /bundles/:id/publish
```

## 1. Uploading a file

`POST /uploads/presign` `{ "purpose", "contentType", "size", "fileName" }` → `{ upload: { url, fields, key } }`.
Then send `multipart/form-data` to `url`: every entry of `fields` first, the file **last**, named `file`.
Put `key` in the book. The server checks the file is really there, and takes size and type from S3.

| purpose | types | max | who sees it |
|---|---|---|---|
| `cover` | JPG, PNG, WebP | 5 MB | storefront |
| `gallery` | JPG, PNG, WebP | 8 MB | storefront |
| `preview` | PDF | 25 MB | free sample |
| `ebook` | PDF, EPUB | 100 MB | buyers only |
| `audio` | MP3, M4A | 150 MB | buyers only |

A paid (`ebook` / `audio`) key is refused as a cover or preview. The bucket must allow `POST` from the
admin website in its CORS settings.

To add many images at once: `POST /uploads/presign-batch` `{ files: [ ...up to 20 of the bodies above ] }` → `{ uploads }`.

**Images** (cover, back cover, gallery up to 20): when attached, the server makes WebP copies 320, 640 and
1280 px wide and a tiny blur preview. Each image comes back with `url`, `width`, `height`, `placeholder`,
`variants[]` and `srcset`. A broken or fake image gets `400 INVALID_IMAGE`.

```jsx
<img src={image.variants.at(-1)?.url || image.url} srcSet={image.srcset} sizes="(max-width: 640px) 100vw, 480px"
     width={image.width} height={image.height} alt={image.alt} loading="lazy" decoding="async"
     style={{ background: `url(${image.placeholder}) center / cover` }} />
```

## Videos (up to 6 per book or bundle)

MP4, MOV or WebM, up to 500 MB and 15 minutes (`KIDS_VIDEO_MAX_MB`, `KIDS_VIDEO_MAX_MINUTES`).

```
uploading ──complete──▶ queued ──▶ processing (progress %) ──▶ ready
                                            └──▶ failed  (Retry)
```

| Method | Path | What it does |
|---|---|---|
| POST | `/videos` | `{ fileName, contentType, size, title? }` → `video`, `upload { partSize, partCount, parts: [{ partNumber, url }] }` |
| GET | `/videos/:id/upload` | Resume: `uploadedParts`, and fresh links in `parts` for the missing ones only |
| POST | `/videos/:id/complete` | Checks and joins the parts, queues conversion. `409 UPLOAD_INCOMPLETE` lists `missingParts` |
| GET | `/videos` | Library. Query: `status`, `search`, `page`, `limit` |
| GET | `/videos/:id` | Status, `progress`, `error`, `usedIn`. Poll about every 5 s while converting |
| PATCH | `/videos/:id` | `{ title }` |
| POST | `/videos/:id/retry` | Failed videos only |
| DELETE | `/videos/:id` | Removes everything. `409 VIDEO_IN_USE` while a book or bundle uses it (trash included) |

Attach with `media.videos: [{ videoId, title? }]` (list order = display order). A draft can hold a video that is
still converting; **publishing needs every video `ready`**. Removing a video from a book keeps it in the library.

### Browser upload (chunked, parallel, retries)

```js
export async function sendParts(file, { partSize, parts }, onProgress) {
  let next = 0, done = 0;
  const sendOne = async ({ partNumber, url }) => {
    const chunk = file.slice((partNumber - 1) * partSize, partNumber * partSize);
    for (let attempt = 1; ; attempt++) {
      const ok = await fetch(url, { method: "PUT", body: chunk }).then((r) => r.ok, () => false);
      if (ok) return onProgress?.(++done / parts.length);
      if (attempt === 4) throw new Error("Upload interrupted");   // then GET /videos/:id/upload and call again
      await new Promise((r) => setTimeout(r, attempt * 1500));
    }
  };
  await Promise.all(Array.from({ length: 3 }, async () => { while (next < parts.length) await sendOne(parts[next++]); }));
}
```
Then `POST /videos/:id/complete`. To resume after a reload, ask for the same file again and check its size matches.

### Playing without buffering

A ready video has `hlsUrl` (a path: put the API address in front) and `poster { url, placeholder, width, height }`.
It is adaptive HLS: several qualities (240p up to the source, 1080p at most) cut into 4-second pieces. The player
picks the quality that fits the connection and changes it while playing. The pieces come straight from S3
(or CloudFront when `MEDIA_CDN_*` is set), never through the API.

```js
import Hls from "hls.js";                       // npm install hls.js
if (Hls.isSupported()) { const hls = new Hls({ capLevelToPlayerSize: true }); hls.loadSource(src); hls.attachMedia(video); }
else video.src = src;                           // iPhone Safari plays HLS itself
// <video controls playsInline preload="metadata" poster={poster.url}>; call hls.destroy() on unmount
```

`hlsUrl` carries a 6-hour pass for that one video. Fetch the book again for a new one. Today only the admin API
hands out links; the future storefront must create them only for published books.

### Server and AWS setup for media

1. **Bucket CORS** must allow `GET`, `HEAD`, `POST`, `PUT` from the admin and shop sites:
   `node scripts/setS3Cors.mjs` shows the rule, `--apply` sets it (it replaces the bucket's whole CORS setting).
2. **IAM**: besides `s3:PutObject`, `s3:GetObject`, `s3:DeleteObject`, add `s3:AbortMultipartUpload` and `s3:ListMultipartUploadParts`.
3. **Lifecycle rule**: abort incomplete multipart uploads after 2 days, so abandoned uploads are not billed for ever.
4. **Cloud Run**: conversion happens after the request is answered. Use "CPU always allocated" with at least one
   instance, and give it enough memory: temporary files live in memory there (about 3x the largest video, plus
   ffmpeg). A separate worker service is better for heavy use: set `KIDS_VIDEO_WORKER_ENABLED=false` on the API.
5. **CDN** (recommended for viewers): set `MEDIA_CDN_DOMAIN`, `MEDIA_CDN_KEY_PAIR_ID`, `MEDIA_CDN_PRIVATE_KEY`
   (already supported) and give the CDN the same CORS headers.

## 2. Create a book (every field)

Example for `POST /books`. Replace the `key` values with real ones from step 1.

<!-- book-example -->
```json
{
  "title": "Moon Adventures",
  "slug": "moon-adventures",
  "subtitle": "A bedtime journey",
  "shortDescription": "A rabbit, a rocket and a very sleepy moon.",
  "description": "A cheerful bedtime story about a rocket, a rabbit and the moon.",
  "bookType": "picture",
  "authors": ["Author Name"],
  "illustrators": ["Illustrator Name"],
  "translators": [],
  "publisher": "Publisher Name",
  "imprint": "",
  "edition": "First edition",
  "publicationDate": "2026-01-15",
  "isbn13": "978-0-306-40615-7",
  "isbn10": "0-306-40615-2",
  "languages": ["English"],
  "pageCount": 32,
  "audience": {
    "ageMin": 3, "ageMax": 6, "readingLevel": "pre_reader",
    "gradeLevels": ["Nursery", "KG"], "readingTimeMinutes": 10,
    "skills": ["Vocabulary", "Listening"], "themes": ["Space", "Friendship"]
  },
  "categories": ["Story books"],
  "tags": ["bedtime", "space"],
  "highlights": ["Large pictures", "Read-aloud rhymes"],
  "tableOfContents": ["The rocket", "The moon"],
  "safety": { "warnings": "", "hasSmallParts": false, "contentNotes": "" },
  "compliance": { "countryOfOrigin": "India", "hsnCode": "4901", "gstPercent": 0, "manufacturer": "Printer name and address" },
  "media": {
    "cover": { "key": "kids/catalog/cover/FILE.webp", "alt": "A rabbit sitting on the moon" },
    "backCover": null,
    "gallery": [{ "key": "kids/catalog/gallery/FILE.webp", "alt": "Inside page with a rocket" }],
    "videos": [{ "videoId": "000000000000000000000003", "title": "Look inside" }],
    "preview": { "key": "kids/catalog/preview/FILE.pdf" },
    "videoUrl": ""
  },
  "formats": {
    "physical": {
      "enabled": true, "mrpPaise": 39900, "pricePaise": 29900, "sku": "KB-MOON-01",
      "binding": "paperback", "paperType": "170 gsm art paper", "isColorPrint": true,
      "weightGrams": 180, "dimensions": { "lengthMm": 240, "widthMm": 210, "heightMm": 5 },
      "stock": 50, "trackStock": true, "lowStockAt": 5, "allowBackorder": false,
      "maxPerOrder": 5, "dispatchDays": 2, "freeShipping": false, "shippingChargePaise": 4900,
      "codAllowed": true, "returnDays": 7
    },
    "digital": {
      "enabled": true, "mrpPaise": 19900, "pricePaise": 14900, "isFree": false,
      "files": [{ "key": "kids/catalog/ebook/FILE.pdf", "title": "Colour PDF" }],
      "accessDays": 0, "maxDownloads": 5, "allowOnlineReading": true
    }
  },
  "merchandising": { "badge": "New", "isFeatured": false, "isNewArrival": true, "soldIndividually": true, "position": 1, "relatedBooks": [] },
  "seo": { "metaTitle": "Moon Adventures picture book", "metaDescription": "A bedtime picture book for ages 3 to 6." },
  "internalNotes": "Only admins see this.",
  "internalLink": "https://docs.google.com/spreadsheets/d/SHEET"
}
```

`internalNotes` and `internalLink` are admin only; the public store never returns them. `internalLink` is empty or an
`https://` address (2000 characters at most). Physical products (`/products`) have both fields too.

`stock` is accepted only on create. Later, use the stock endpoint.

### Physical copy, digital copy, or both

`formats.physical.enabled` and `formats.digital.enabled` are independent switches, each with its own price.
`availability` in responses is `physical_only`, `digital_only`, `both` or `none`.
For a toggle button: `PATCH /books/:id/formats/physical` (or `digital`) `{ "enabled": false }`.
Switching a format off keeps its details, so it can be switched back on.

### Needed to publish

| Always | Physical on | Digital on |
|---|---|---|
| description (30+), category, age range, cover, at least one format | price, MRP, SKU, weight, country of origin, printer/packer | at least one file, and a price or `isFree` |

Author, language and page count are optional. The store pages leave out whichever is empty.

A published book must stay complete: an edit that would break this gets `422 NOT_READY`.

## Book endpoints

| Method | Path | What it does |
|---|---|---|
| POST | `/books` | Create a draft |
| GET | `/books` | List. Query: `search` (title, author, ISBN, SKU), `status`, `format=physical\|digital\|both`, `bookType`, `category`, `language`, `age`, `featured`, `lowStock`, `trash`, `sort=position\|newest\|oldest\|updated\|title`, `page`, `limit` |
| GET | `/books/:id` | Full book, plus the bundles that contain it |
| PATCH | `/books/:id` | Edit (`version` required) |
| PATCH | `/books/:id/formats/:format` | `{ enabled }` |
| PATCH | `/books/:id/stock` | `{ mode: "add"\|"set", quantity, reason }`. `add` with a negative number removes |
| GET | `/books/:id/checklist` | `{ ready, issues }` |
| POST | `/books/:id/publish` · `unpublish` · `archive` | Status changes |
| POST | `/books/:id/duplicate` | Draft copy without files, ISBN, SKU or stock |
| DELETE | `/books/:id` | Move to trash |
| POST | `/books/:id/restore` | Back from trash, as a draft |
| DELETE | `/books/:id/permanent` | `{ confirmSlug }`. In the trash or not, never if sold |
| POST | `/books/bulk` | `{ ids, action: publish\|unpublish\|archive\|trash\|restore\|feature\|unfeature }`, result per book |
| PUT | `/books/reorder` | `{ items: [{ id, position }] }` |
| GET | `/books/:id/history` | Who changed what, including stock reasons |
| GET | `/books/:id/files/:fileId/download` | 5-minute link to a paid file |
| GET | `/catalog/meta` | Dropdown choices and upload limits |
| GET | `/catalog/summary` | Counts by status, out of stock, low stock |

## Bundles

2 to 20 books at one price. A bundle is one kind: switch on `formats.physical` (printed set) **or**
`formats.digital` (printable set). To change kind, send both switches in one `PATCH /bundles/:id`.

<!-- bundle-example -->
```json
{
  "title": "Bedtime Pack",
  "slug": "bedtime-pack",
  "subtitle": "Two stories for sleepy evenings",
  "description": "Two cheerful bedtime stories together, at a friendlier price.",
  "highlights": ["Two picture books"],
  "books": ["000000000000000000000001", "000000000000000000000002"],
  "media": { "cover": { "key": "kids/catalog/cover/FILE.webp" }, "gallery": [] },
  "formats": {
    "physical": { "enabled": true, "pricePaise": 49900, "sku": "KB-PACK-01", "maxPerOrder": 3, "freeShipping": true, "shippingChargePaise": 0, "codAllowed": false },
    "digital": { "enabled": false }
  },
  "offer": { "startsAt": null, "endsAt": null },
  "merchandising": { "badge": "Save more", "isFeatured": true, "position": 1 },
  "seo": { "metaTitle": "Bedtime book pack", "metaDescription": "Two bedtime picture books together." },
  "internalNotes": ""
}
```

Responses include `pricing.physical` and `pricing.digital`: `separatePaise` (bought one by one), `mrpPaise`,
`savingsPaise`, `savingsPercent`, `available`. Physical also has `stock` (the scarcest book; `null` = no limit)
and total `weightGrams`. These are worked out live, so they follow book price and stock changes.

To publish: description, cover, every book published, at least one format on. For each format on: every book
sells in it, the price is set and is not above `separatePaise`; physical also needs a SKU.

Endpoints mirror books under `/bundles`: create, list (`search`, `status`, `bookId`, `format`, `featured`,
`trash`), get, patch, duplicate (`POST /:id/duplicate`, a draft without SKU or offer dates), format switch, checklist, publish, unpublish, archive, trash, restore, permanent delete,
bulk, reorder, history, plus `POST /bundles/preview` (pricing for a selection, saves nothing).

### Protections

- A book in a **published** bundle cannot be unpublished, archived, or lose a format that bundle sells.
- A book in **any** bundle (not in the trash) cannot be trashed. Both give `409 BOOK_IN_BUNDLE` with the bundle list.
- A book price change is never blocked. If it leaves a live bundle dearer than buying separately, the bundle list shows `needsAttention: true`.

## Public store (no sign-in): `/api/kids/store`

| Path | Returns |
|---|---|
| `GET /books` | `books, total, page, pages`. Query: `search`, `category`, `language`, `bookType`, `format=physical\|digital`, `ages=3-5`, `sort=recommended\|newest\|price_low\|price_high`, `page`, `limit` (48 at most) |
| `GET /books/:slug` | `book` (images, videos with playback passes, free sample, details) and `related` |
| `GET /filters` | `categories, languages, bookTypes` that have visible books |

Only published books that are sold on their own appear. Responses never include paid files, stock counts, SKUs,
internal notes or editor details.

## Sample data

`npm run kids:sample` adds one clearly marked sample book (`/books/sample-moon-adventures`) with generated pictures,
PDFs and a video. `npm run kids:sample -- --remove` deletes it and its files.

## Error codes

`VALIDATION_ERROR` 400 (see `issues[]`) · `INVALID_FILE_KEY`, `FILE_NOT_UPLOADED`, `INVALID_FILE` 400 ·
`CONFIRMATION_MISMATCH` 400 · `NOT_FOUND` 404 · `VERSION_CONFLICT`, `DUPLICATE` (slug, ISBN, SKU),
`INVALID_STATE`, `IN_TRASH`, `BOOK_IN_BUNDLE`, `NOT_ENOUGH_STOCK`, `HAS_SALES` 409 · `FILE_TOO_LARGE` 413 ·
`INVALID_IMAGE` 400 · `UPLOAD_INCOMPLETE`, `VIDEO_IN_USE` 409 · `UPLOAD_MISMATCH` 400 · `PLAYBACK_DENIED` 403 ·
`NOT_READY` 422 · `S3_NOT_CONFIGURED` 503

## Not built yet

Orders exist (see `KIDS_ORDERS.md`), including a cart with physical products (see `KIDS_SHOP.md`). COD, return days and online reading are saved but not enforced.
Files uploaded but never saved to a book stay in S3.
Admin screens for books and bundles are in `../kids-client`.

## Home page top cards

`GET /api/kids/store/hero` → `cards[]` (`type: toy|book, slug, title, pricePaise, printable, cover`): up to four
published things with a cover, in the recommended order, toys and books taking turns. Code:
`services/kids/catalog/homeHero.js`. Two queries sent together, and the answer is kept in memory: served as is for a
minute, then served while it is re-read behind (up to 10 minutes). Any successful catalogue change in admin clears
it on that server; other servers catch up within about a minute. Browsers may reuse it for 30 seconds.
