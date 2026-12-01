/*
  Kids catalogue (integration): real routes over HTTP, in-memory MongoDB, fake Upstash Redis and
  an in-memory stand-in for S3. Nothing leaves the machine.
  Run: npm run test:kids
*/
import assert from "node:assert/strict";
import redisServer from "./fakeRedis.mjs";

Object.assign(process.env, {
  MONGO_URI: "mongodb://x/x",
  JWT_SECRET: "0123456789012345678901234567890123456789",
  UPSTASH_REDIS_REST_URL: `http://127.0.0.1:${redisServer.address().port}`,
  UPSTASH_REDIS_REST_TOKEN: "fake",
  FRONTEND_URL: "http://localhost:5173",
  COOKIE_SECURE: "false",
  BCRYPT_ROUNDS: "6",
  KIDS_LOGIN_OTP_ROLES: "",
  AMAZON_ACCESS_KEY_ID: "AKIDEXAMPLE",
  AMAZON_SECRET_ACCESS_KEY: "secret",
  S3_REGION: "ap-south-1",
  S3_BUCKET_NAME: "test-bucket",
  S3_KEY_PREFIX: "test",
  MEDIA_CDN_DOMAIN: "",
  KIDS_VIDEO_WORKER_ENABLED: "false", // the test runs the converter itself
  STORAGE_BUCKET: "gcs-test",
  STORAGE_ACCESS_KEY_ID: "GOOGEXAMPLE",
  STORAGE_SECRET_ACCESS_KEY: "secret",
  STORAGE_ENDPOINT: "https://storage.googleapis.com",
  CLOUDINARY_CLOUD_NAME: "demo",
  CLOUDINARY_API_KEY: "123",
  CLOUDINARY_API_SECRET: "secret",
});

/* Fake bucket holding real bytes, including multipart uploads. Presigning is offline. */
const { S3Client } = await import("@aws-sdk/client-s3");
const { Readable } = await import("node:stream");
const bucket = new Map();
const multiparts = new Map(); // uploadId -> { key, contentType, parts: Map }
const read = async (body) => {
  if (Buffer.isBuffer(body)) return body;
  const chunks = [];
  for await (const chunk of body) chunks.push(chunk);
  return Buffer.concat(chunks);
};
S3Client.prototype.send = async function send(command) {
  const { Key: key, UploadId: uploadId } = command.input;
  const name = command.constructor.name;
  if (name === "PutObjectCommand") {
    const body = await read(command.input.Body);
    bucket.set(key, { body, size: body.length, contentType: command.input.ContentType });
    return {};
  }
  if (name === "GetObjectCommand") {
    const object = bucket.get(key);
    return { ContentLength: object.size, Body: Readable.from([object.body]) };
  }
  if (name === "CreateMultipartUploadCommand") {
    const id = `upload-${multiparts.size + 1}`;
    multiparts.set(id, { key, contentType: command.input.ContentType, parts: new Map() });
    return { UploadId: id };
  }
  if (name === "ListPartsCommand") {
    return { Parts: [...multiparts.get(uploadId).parts].map(([PartNumber, p]) => ({ PartNumber, Size: p.size, ETag: `"e${PartNumber}"` })) };
  }
  if (name === "CompleteMultipartUploadCommand") {
    const upload = multiparts.get(uploadId);
    const parts = command.input.MultipartUpload.Parts.map((p) => upload.parts.get(p.PartNumber));
    const size = parts.reduce((t, p) => t + p.size, 0);
    bucket.set(upload.key, { size, contentType: upload.contentType, body: Buffer.concat(parts.map((p) => p.body || Buffer.alloc(0))) });
    multiparts.delete(uploadId);
    return {};
  }
  if (name === "AbortMultipartUploadCommand") {
    multiparts.delete(uploadId);
    return {};
  }
  if (name === "HeadObjectCommand") {
    const object = bucket.get(key);
    if (!object) throw Object.assign(new Error("NotFound"), { name: "NotFound" });
    return { ContentLength: object.size, ContentType: object.contentType };
  }
  if (name === "DeleteObjectCommand") {
    bucket.delete(key);
    return {};
  }
  throw new Error(`unexpected S3 call ${name}`);
};

const { MongoMemoryServer } = await import("mongodb-memory-server");
const mongod = await MongoMemoryServer.create();
const mongoose = (await import("mongoose")).default;
await mongoose.connect(mongod.getUri());

const express = (await import("express")).default;
const cookieParser = (await import("cookie-parser")).default;
const { default: kidsRoutes } = await import("../../routes/kids/kidsRoutes.js");
const { default: KidsUser } = await import("../../models/kids/KidsUser.js");
const { default: KidsBook } = await import("../../models/kids/KidsBook.js");
const { hashPassword } = await import("../../utils/authUtils.js");
await Promise.all(Object.values(mongoose.models).map((m) => m.init()));

const app = express();
app.use(cookieParser());
app.use(express.json({ limit: "1mb" }));
app.use("/api/kids", kidsRoutes);
const server = app.listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const BASE = `http://127.0.0.1:${server.address().port}/api/kids`;

const request = async (method, path, body, token) => {
  const res = await fetch(BASE + path, {
    method,
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json() };
};

const PASS = "Correct#Pass1";
const tokenFor = async (email, role) => {
  await KidsUser.create({ name: role, email, role, passwordHash: await hashPassword(PASS) });
  return (await request("POST", "/auth/login", { email, password: PASS })).body.token;
};
const adminToken = await tokenFor("boss@example.com", "admin");
const userToken = await tokenFor("parent@example.com", "normal");
const admin = (method, path, body) => request(method, `/admin${path}`, body, adminToken);

const ok = (r, status = 200) => {
  assert.equal(r.status, status, JSON.stringify(r.body).slice(0, 700));
  return r.body;
};
const fails = (r, status, code) => {
  assert.equal(r.status, status, JSON.stringify(r.body).slice(0, 700));
  assert.equal(r.body.code, code, JSON.stringify(r.body).slice(0, 700));
  return r.body;
};
const paths = (body) => body.issues.map((i) => i.path);

const sharp = (await import("sharp")).default;
const picture = await sharp({ create: { width: 1600, height: 2000, channels: 3, background: "#58bdf0" } }).png().toBuffer();
const someBytes = Buffer.alloc(2000, 1);

/* Presign, then "send the file to S3". */
const upload = async (purpose, contentType = "image/png", fileName = "file.png", body) => {
  const data = body || (contentType.startsWith("image/") ? picture : someBytes);
  const { upload: target } = ok(await admin("POST", "/uploads/presign", { purpose, contentType, size: data.length, fileName }), 201);
  bucket.set(target.key, { body: data, size: data.length, contentType });
  return target.key;
};

const fullBook = async (n, extra = {}) => ({
  title: `Moon Adventures ${n}`,
  description: "A cheerful bedtime story about a rocket, a rabbit and the moon.",
  bookType: "picture",
  authors: ["Asha Rao"],
  languages: ["English"],
  categories: ["Story books"],
  pageCount: 32,
  audience: { ageMin: 3, ageMax: 6, readingLevel: "pre_reader" },
  compliance: { countryOfOrigin: "India", manufacturer: "Sample Press, Pune", hsnCode: "4901", gstPercent: 0 },
  media: { cover: { key: await upload("cover"), alt: "A rabbit on the moon" } },
  formats: {
    physical: { enabled: true, mrpPaise: 39900, pricePaise: 29900, sku: `kb-moon-${n}`, weightGrams: 180, stock: 10 },
    digital: { enabled: true, mrpPaise: 19900, pricePaise: 14900, files: [{ key: await upload("ebook", "application/pdf", "moon.pdf"), title: "PDF" }] },
  },
  ...extra,
});

const makeBook = async (n, { publish = true, ...extra } = {}) => {
  const { book } = ok(await admin("POST", "/books", await fullBook(n, extra)), 201);
  return publish ? ok(await admin("POST", `/books/${book.id}/publish`)).book : book;
};
const reload = async (id) => ok(await admin("GET", `/books/${id}`)).book;

let failures = 0;
const t = async (name, fn) => {
  try {
    await fn();
    console.log(`PASS  ${name}`);
  } catch (e) {
    failures++;
    console.log(`FAIL  ${name}\n      → ${e.message.split("\n").slice(0, 8).join("\n        ")}`);
  }
};

await t("only admins: guests get 401 and parents 403 on every kind of route", async () => {
  const id = "a".repeat(24);
  const routes = [
    ["GET", "/books"], ["POST", "/books"], ["PATCH", `/books/${id}`], ["DELETE", `/books/${id}`], ["DELETE", `/books/${id}/permanent`],
    ["PATCH", `/books/${id}/stock`], ["POST", `/books/${id}/publish`], ["POST", "/books/bulk"], ["POST", "/bundles"],
    ["DELETE", `/bundles/${id}`], ["POST", "/uploads/presign"], ["GET", "/catalog/meta"], ["GET", `/books/${id}/files/${id}/download`],
  ];
  for (const [method, path] of routes) {
    assert.equal((await request(method, `/admin${path}`)).status, 401, `guest ${method} ${path}`);
    assert.equal((await request(method, `/admin${path}`, undefined, userToken)).status, 403, `parent ${method} ${path}`);
  }
});

await t("uploads: type and size limits; paid files are kept uncacheable", async () => {
  const presign = (purpose, contentType, size) => admin("POST", "/uploads/presign", { purpose, contentType, size, fileName: "../../Evil Name.exe" });
  fails(await presign("cover", "application/pdf", 10), 400, "INVALID_FILE_TYPE");
  fails(await presign("cover", "image/png", 6 * 1024 * 1024), 413, "FILE_TOO_LARGE");
  fails(await presign("virus", "image/png", 10), 400, "VALIDATION_ERROR");
  const { upload: target } = ok(await presign("ebook", "application/pdf", 1000), 201);
  assert.match(target.key, /^test\/kids\/catalog\/ebook\/[0-9a-f-]{36}-evil-name\.pdf$/);
  assert.equal(target.fields["Cache-Control"], "private, no-store");
});

await t("a title is enough for a draft; publishing lists exactly what is missing", async () => {
  const { book } = ok(await admin("POST", "/books", { title: "  Just a Title  " }), 201);
  assert.equal(book.status, "draft");
  assert.equal(book.slug, "just-a-title");
  assert.equal(book.availability, "none");
  assert.equal(ok(await admin("POST", "/books", { title: "Just a Title" }), 201).book.slug, "just-a-title-2");
  const body = fails(await admin("POST", `/books/${book.id}/publish`), 422, "NOT_READY");
  for (const p of ["description", "categories", "media.cover", "formats", "audience.ageMin"]) assert.ok(paths(body).includes(p), p);
  for (const p of ["authors", "languages", "pageCount"]) assert.ok(!paths(body).includes(p), p);
  assert.equal(ok(await admin("GET", `/books/${book.id}/checklist`)).ready, false);
});

await t("validation: unknown fields, status injection, bad ISBN, price above MRP, wrong ages", async () => {
  for (const bad of [
    { status: "published" }, { stats: { unitsSold: 5 } }, { pirce: 1 }, { isbn13: "9781234567890" },
    { formats: { physical: { pricePaise: 10.5 } } }, { formats: { physical: { mrpPaise: 100, pricePaise: 200 } } },
    { formats: { digital: { isFree: true, pricePaise: 100 } } }, { audience: { ageMin: 8, ageMax: 3 } },
    { compliance: { gstPercent: 13 } }, { media: { videoUrl: "javascript:alert(1)" } },
  ]) fails(await admin("POST", "/books", { title: "Bad", ...bad }), 400, "VALIDATION_ERROR");
  ok(await admin("POST", "/books", { title: "Good ISBN", isbn13: "978-0-306-40615-7", isbn10: "0-306-40615-2" }), 201);
  fails(await admin("POST", "/books", { title: "Same ISBN", isbn13: "9780306406157" }), 409, "DUPLICATE");
  ok(await admin("POST", "/books", { title: "No ISBN a", isbn13: "" }), 201);
  ok(await admin("POST", "/books", { title: "No ISBN b", isbn13: "" }), 201);
});

await t("files: a paid ebook can't be a free preview or cover; missing uploads are refused", async () => {
  const ebook = await upload("ebook", "application/pdf", "paid.pdf");
  for (const media of [{ preview: { key: ebook } }, { cover: { key: ebook } }, { gallery: [{ key: ebook }] }, { cover: { key: "uploads/someone/avatar/a.png" } }]) {
    fails(await admin("POST", "/books", { title: "Leak", media }), 400, "INVALID_FILE_KEY");
  }
  fails(await admin("POST", "/books", { title: "Ghost", media: { cover: { key: "test/kids/catalog/cover/not-there.png" } } }), 400, "FILE_NOT_UPLOADED");
});

let moon;
await t("full create → publish: both formats, signed cover link, no link for paid files", async () => {
  moon = await makeBook("one");
  assert.equal(moon.status, "published");
  assert.equal(moon.availability, "both");
  assert.equal(moon.formats.physical.sku, "KB-MOON-ONE");
  assert.equal(moon.formats.physical.stockState, "in_stock");
  assert.match(moon.media.cover.url, /X-Amz-Signature=/);
  assert.equal(moon.media.cover.size, picture.length);
  assert.ok(!("url" in moon.formats.digital.files[0]));
  assert.deepEqual(moon.publishIssues, []);
  const link = ok(await admin("GET", `/books/${moon.id}/files/${moon.formats.digital.files[0].id}/download`));
  assert.match(link.url, /X-Amz-Expires=300/);
});

await t("update: only sent fields change; stale version is refused; a live book stays complete", async () => {
  const edited = ok(await admin("PATCH", `/books/${moon.id}`, { version: moon.version, formats: { physical: { pricePaise: 25900 } } })).book;
  assert.equal(edited.formats.physical.pricePaise, 25900);
  assert.equal(edited.formats.physical.sku, "KB-MOON-ONE");
  assert.equal(edited.formats.physical.stock, 10);
  assert.equal(edited.formats.digital.files.length, 1);
  fails(await admin("PATCH", `/books/${moon.id}`, { version: moon.version, title: "Stale" }), 409, "VERSION_CONFLICT");
  fails(await admin("PATCH", `/books/${moon.id}`, { title: "No version" }), 400, "VALIDATION_ERROR");
  fails(await admin("PATCH", `/books/${moon.id}`, { version: edited.version, formats: { physical: { stock: 99 } } }), 400, "VALIDATION_ERROR");
  assert.ok(paths(fails(await admin("PATCH", `/books/${moon.id}`, { version: edited.version, categories: [] }), 422, "NOT_READY")).includes("categories"));
  assert.deepEqual((await reload(moon.id)).authors, ["Asha Rao"]);
});

await t("author, language and page count are optional: a live book works without them", async () => {
  const bare = await makeBook("no-extras", { authors: [], languages: [], pageCount: null });
  assert.equal(bare.status, "published");
  assert.deepEqual(bare.publishIssues, []);
});

await t("format switches: virtual only or physical only; both off or incomplete is blocked when live", async () => {
  const toggle = (format, enabled) => admin("PATCH", `/books/${moon.id}/formats/${format}`, { enabled });
  assert.equal(ok(await toggle("physical", false)).book.availability, "digital_only");
  fails(await toggle("digital", false), 422, "NOT_READY");
  assert.equal(ok(await toggle("physical", true)).book.availability, "both");
  assert.equal(ok(await toggle("digital", false)).book.availability, "physical_only");
  ok(await toggle("digital", true));
  const draft = ok(await admin("POST", "/books", { title: "Half" }), 201).book;
  ok(await admin("PATCH", `/books/${draft.id}/formats/digital`, { enabled: true }));
});

await t("stock: atomic add/remove, never negative, safe in parallel, logged with a reason", async () => {
  const stock = (mode, quantity) => admin("PATCH", `/books/${moon.id}/stock`, { mode, quantity, reason: "count check" });
  assert.equal(ok(await stock("set", 10)).stock, 10);
  fails(await stock("add", -11), 409, "NOT_ENOUGH_STOCK");
  fails(await stock("set", -1), 400, "VALIDATION_ERROR");
  const results = await Promise.all(Array.from({ length: 15 }, () => stock("add", -1)));
  assert.equal(results.filter((r) => r.status === 200).length, 10);
  assert.equal((await reload(moon.id)).formats.physical.stockState, "out_of_stock");
  ok(await stock("add", 4));
  assert.equal(ok(await admin("GET", "/books?lowStock=true")).books.some((b) => b.id === moon.id), true);
  ok(await stock("set", 20));
  const { history } = ok(await admin("GET", `/books/${moon.id}/history`));
  assert.equal(history[0].action, "stock");
  assert.equal(history[0].details.to, 20);
  assert.equal(history[0].by.email, "boss@example.com");
});

let sun, bundle;
const bundleBody = async (books, extra = {}) => ({
  title: "Bedtime Pack",
  description: "Two cheerful bedtime stories together, at a friendlier price.",
  books,
  media: { cover: { key: await upload("cover") } },
  formats: { physical: { enabled: true, pricePaise: 49900, sku: "kb-pack-1" } },
  ...extra,
});

await t("bundles: preview shows MRP and savings; stock follows the scarcest book", async () => {
  sun = await makeBook("two", { formats: { physical: { enabled: true, mrpPaise: 39900, pricePaise: 29900, sku: "kb-sun", weightGrams: 200, stock: 3 }, digital: { enabled: true, mrpPaise: 19900, pricePaise: 14900, files: [{ key: await upload("ebook", "application/pdf") }] } } });
  const preview = ok(await admin("POST", "/bundles/preview", { books: [moon.id, sun.id], formats: { physical: { enabled: true, pricePaise: 49900 } } })).pricing;
  assert.equal(preview.physical.separatePaise, 25900 + 29900);
  assert.equal(preview.physical.mrpPaise, 79800);
  assert.equal(preview.physical.savingsPaise, 5900);
  assert.equal(preview.physical.stock, 3);
  assert.equal(preview.physical.weightGrams, 380);

  bundle = ok(await admin("POST", "/bundles", await bundleBody([moon.id, sun.id])), 201).bundle;
  assert.equal(bundle.status, "draft");
  bundle = ok(await admin("POST", `/bundles/${bundle.id}/publish`)).bundle;
  assert.deepEqual(bundle.publishIssues, []);
  assert.deepEqual(bundle.books.map((b) => b.id), [moon.id, sun.id]);
});

await t("bundles: refused with one book, repeats, unpublished books, a missing format or an overprice", async () => {
  fails(await admin("POST", "/bundles", await bundleBody([moon.id, moon.id])), 400, "VALIDATION_ERROR");
  fails(await admin("POST", "/bundles", await bundleBody([moon.id, "b".repeat(24)])), 400, "VALIDATION_ERROR");
  const draftBook = await makeBook("draft", { publish: false });
  const digitalOnly = await makeBook("digi", { formats: { digital: { enabled: true, pricePaise: 9900, files: [{ key: await upload("ebook", "application/pdf") }] } } });
  const cases = [
    [[moon.id], {}, "books"],
    [[moon.id, draftBook.id], {}, "books"],
    [[moon.id, digitalOnly.id], {}, "formats.physical.enabled"],
    [[moon.id, sun.id], { formats: { digital: { enabled: true, pricePaise: 999900 } } }, "formats.digital.pricePaise"],
  ];
  for (const [books, extra, path] of cases) {
    const { bundle: b } = ok(await admin("POST", "/bundles", await bundleBody(books, { formats: { physical: { enabled: true, pricePaise: 19900, sku: `s${Math.random().toString(36).slice(2, 8)}` } }, ...extra })), 201);
    assert.ok(paths(fails(await admin("POST", `/bundles/${b.id}/publish`), 422, "NOT_READY")).includes(path), path);
  }
});

await t("a live bundle protects its books: no unpublish, archive, trash or switching a sold format off", async () => {
  for (const [method, path] of [["POST", "unpublish"], ["POST", "archive"], ["DELETE", ""]]) {
    const body = fails(await admin(method, `/books/${sun.id}${path ? `/${path}` : ""}`), 409, "BOOK_IN_BUNDLE");
    assert.ok(body.bundles.some((b) => b.id === bundle.id));
  }
  fails(await admin("PATCH", `/books/${sun.id}/formats/physical`, { enabled: false }), 409, "BOOK_IN_BUNDLE");
  assert.equal((await reload(sun.id)).formats.physical.enabled, true);
});

await t("a price drop flags the live bundle; its toggle and update still enforce the rules", async () => {
  const s = await reload(sun.id);
  ok(await admin("PATCH", `/books/${sun.id}`, { version: s.version, formats: { physical: { pricePaise: 10000 } } }));
  const listed = ok(await admin("GET", `/bundles?bookId=${sun.id}&status=published`)).bundles[0];
  assert.equal(listed.needsAttention, true);
  let b = ok(await admin("GET", `/bundles/${bundle.id}`)).bundle;
  b = ok(await admin("PATCH", `/bundles/${bundle.id}`, { version: b.version, formats: { physical: { pricePaise: 30000 } } })).bundle;
  assert.deepEqual(b.publishIssues, []);
  fails(await admin("PATCH", `/bundles/${bundle.id}/formats/physical`, { enabled: false }), 422, "NOT_READY");
  assert.ok(paths(fails(await admin("PATCH", `/bundles/${bundle.id}/formats/digital`, { enabled: true }), 422, "NOT_READY")).includes("formats"));
});

await t("bundles are one kind: switched whole, listed with their books, and copied as a draft", async () => {
  let b = ok(await admin("GET", `/bundles/${bundle.id}`)).bundle;
  assert.deepEqual([b.books[0].id, b.books[0].authors.length >= 0, "cover" in b.books[0], "ageMin" in b.books[0]], [moon.id, true, true, true]);
  const pdf = async () => ({ digital: { enabled: true, pricePaise: 9900, files: [{ key: await upload("ebook", "application/pdf") }] } });
  const pages = [await makeBook("set-pdf-a", { formats: await pdf() }), await makeBook("set-pdf-b", { formats: await pdf() })];
  const body = await bundleBody(pages.map((x) => x.id), { title: "Printable Pack", formats: { digital: { enabled: true, pricePaise: 14900 } } });
  let { bundle: printable } = ok(await admin("POST", "/bundles", body), 201);
  printable = ok(await admin("POST", `/bundles/${printable.id}/publish`)).bundle;
  assert.equal(ok(await admin("GET", "/bundles?format=digital")).bundles.find((x) => x.id === printable.id).kind, "digital");
  // these books have no printed copy, so the live set can't become a printed one
  const swap = { physical: { enabled: true, pricePaise: 14900, sku: "kb-swap" }, digital: { enabled: false } };
  assert.ok(paths(fails(await admin("PATCH", `/bundles/${printable.id}`, { version: printable.version, formats: swap }), 422, "NOT_READY")).includes("formats.physical.enabled"));
  ok(await admin("DELETE", `/bundles/${printable.id}`));

  const row = ok(await admin("GET", "/bundles?format=physical")).bundles.find((x) => x.id === bundle.id);
  assert.deepEqual([row.kind, row.bookCovers.length], ["physical", 2]);
  const { bundle: copy } = ok(await admin("POST", `/bundles/${bundle.id}/duplicate`), 201);
  assert.deepEqual([copy.status, copy.formats.physical.sku ?? null, copy.books.length], ["draft", null, 2]);
  assert.notEqual(copy.slug, b.slug);
  ok(await admin("DELETE", `/bundles/${copy.id}`));
  ok(await admin("DELETE", `/bundles/${copy.id}/permanent`, { confirmSlug: copy.slug }));
});

await t("list: search, filters, paging, reorder", async () => {
  const find = async (query) => ok(await admin("GET", `/books?${query}`));
  assert.equal((await find("search=kb-sun")).total, 1);
  assert.ok((await find("search=asha&status=published&age=4&category=Story%20books&language=English&bookType=picture&format=both")).total >= 2);
  assert.equal((await find("age=12")).total, 0);
  assert.equal((await find("search=(")).total, 0);
  const page = await find("limit=2&page=2&sort=title");
  assert.equal(page.books.length, 2);
  assert.ok(page.pages > 1);
  ok(await admin("PUT", "/books/reorder", { items: [{ id: sun.id, position: 1 }, { id: moon.id, position: 2 }] }));
  assert.deepEqual((await find("status=published")).books.slice(0, 2).map((b) => b.id), [sun.id, moon.id]);
  fails(await admin("GET", "/books?status[$ne]=x"), 400, "VALIDATION_ERROR");
});

await t("duplicate: a draft copy without files, ISBN, SKU or stock", async () => {
  const { book } = ok(await admin("POST", `/books/${moon.id}/duplicate`), 201);
  assert.equal(book.status, "draft");
  assert.match(book.slug, /copy/);
  assert.equal(book.formats.physical.stock, 0);
  assert.equal(book.formats.physical.sku, undefined);
  assert.equal(book.formats.digital.files.length, 0);
  assert.equal(book.media.cover, null);
  assert.equal(book.formats.physical.mrpPaise, 39900);
});

await t("replacing a file deletes the old one from storage", async () => {
  const book = await makeBook("swap");
  const oldKey = book.media.cover.key;
  ok(await admin("PATCH", `/books/${book.id}`, { version: book.version, media: { cover: { key: await upload("cover") } } }));
  assert.equal(bucket.has(oldKey), false);
  assert.equal(bucket.has(book.formats.digital.files[0].key), true);
});

await t("trash → restore → permanent delete (typed slug; never if sold; shared files survive)", async () => {
  const first = await makeBook("bin");
  const shared = first.media.cover.key;
  const second = await makeBook("keep", { media: { cover: { key: shared } } });
  const ownFile = first.formats.digital.files[0].key;
  const remove = (id, confirmSlug) => admin("DELETE", `/books/${id}/permanent`, { confirmSlug });

  assert.equal(ok(await admin("DELETE", `/books/${first.id}`)).book.status, "draft");
  assert.equal(ok(await admin("GET", "/books?trash=true")).books.some((b) => b.id === first.id), true);
  assert.equal(ok(await admin("GET", "/books?search=bin")).total, 0);
  fails(await admin("PATCH", `/books/${first.id}/formats/digital`, { enabled: false }), 409, "IN_TRASH");
  fails(await admin("POST", `/books/${first.id}/publish`), 409, "IN_TRASH");
  assert.equal(ok(await admin("POST", `/books/${first.id}/restore`)).book.status, "draft");
  ok(await admin("DELETE", `/books/${first.id}`));

  fails(await remove(first.id, "wrong"), 400, "CONFIRMATION_MISMATCH");
  await KidsBook.updateOne({ _id: first.id }, { "stats.unitsSold": 1 });
  fails(await remove(first.id, first.slug), 409, "HAS_SALES");
  await KidsBook.updateOne({ _id: first.id }, { "stats.unitsSold": 0 });
  ok(await remove(first.id, first.slug));
  assert.equal((await admin("GET", `/books/${first.id}`)).status, 404);
  assert.equal(bucket.has(ownFile), false);
  assert.equal(bucket.has(shared), true, "still used by the second book");
  assert.equal((await reload(second.id)).media.cover.key, shared);
});

await t("permanent delete works without the trash, and other books forget the deleted one", async () => {
  const gone = await makeBook("direct");
  const fan = await makeBook("direct-fan", { merchandising: { relatedBooks: [gone.id] } });
  fails(await admin("DELETE", `/books/${gone.id}/permanent`, { confirmSlug: "wrong" }), 400, "CONFIRMATION_MISMATCH");
  ok(await admin("DELETE", `/books/${gone.id}/permanent`, { confirmSlug: gone.slug }));
  assert.equal((await admin("GET", `/books/${gone.id}`)).status, 404);
  assert.deepEqual((await reload(fan.id)).merchandising.relatedBooks, []);
});

await t("bulk actions report each book; bundles have the same lifecycle", async () => {
  const a = await makeBook("bulk-a", { publish: false });
  const { book: empty } = ok(await admin("POST", "/books", { title: "Empty" }), 201);
  const result = ok(await admin("POST", "/books/bulk", { action: "publish", ids: [a.id, empty.id] }));
  assert.deepEqual([result.done, result.failed], [1, 1]);
  assert.equal(result.results[1].code, "NOT_READY");

  for (const step of ["unpublish", "publish", "archive"]) ok(await admin("POST", `/bundles/${bundle.id}/${step}`));
  fails(await admin("DELETE", `/books/${sun.id}`), 409, "BOOK_IN_BUNDLE");
  const { bundle: gone } = ok(await admin("DELETE", `/bundles/${bundle.id}`));
  ok(await admin("POST", `/bundles/${bundle.id}/restore`));
  ok(await admin("DELETE", `/bundles/${bundle.id}`));
  ok(await admin("DELETE", `/bundles/${bundle.id}/permanent`, { confirmSlug: gone.slug }));
});

await t("dashboard summary, form choices and a bad id", async () => {
  const s = ok(await admin("GET", "/catalog/summary"));
  assert.ok(s.books.published > 0 && s.books.draft > 0);
  const meta = ok(await admin("GET", "/catalog/meta"));
  assert.ok(meta.bookTypes.includes("board") && meta.uploads.ebook.maxBytes > 0);
  assert.deepEqual(meta.inUse.languages, ["English"]);
  fails(await admin("GET", "/books/not-an-id"), 400, "INVALID_ID");
});

/* ================= images and videos ================= */

await t("images: lighter copies, real size and blur preview; fake or broken images refused; all removed together", async () => {
  const { book } = ok(await admin("POST", "/books", { title: "Pictures", media: { cover: { key: await upload("cover") } } }), 201);
  const cover = book.media.cover;
  assert.deepEqual([cover.width, cover.height], [1600, 2000]);
  assert.deepEqual(cover.variants.map((v) => v.width), [320, 640, 1280]);
  assert.match(cover.placeholder, /^data:image\/webp;base64,/);
  assert.match(cover.srcset, / 320w, .* 640w, .* 1280w$/);
  const made = [...bucket.keys()].filter((k) => k.startsWith(`${cover.key}.d/`));
  assert.equal(made.length, 3);
  assert.equal((await sharp(bucket.get(`${cover.key}.d/w640.webp`).body).metadata()).width, 640);

  const small = await sharp({ create: { width: 200, height: 100, channels: 3, background: "#fff" } }).jpeg().toBuffer();
  const tiny = ok(await admin("PATCH", `/books/${book.id}`, { version: book.version, media: { cover: { key: await upload("cover", "image/jpeg", "s.jpg", small) } } })).book;
  assert.deepEqual(tiny.media.cover.variants.map((v) => v.width), [200], "never upscaled, no repeats");
  assert.ok(![cover.key, ...made].some((k) => bucket.has(k)), "old image and its copies are gone");

  for (const body of [Buffer.from("<script>alert(1)</script>"), picture.subarray(0, 400)]) {
    fails(await admin("POST", "/books", { title: "Broken", media: { cover: { key: await upload("cover", "image/png", "x.png", body) } } }), 400, "INVALID_IMAGE");
  }
});

await t("multiple images: up to 20 in one gallery, links requested in one call", async () => {
  const files = Array.from({ length: 20 }, (_, i) => ({ purpose: "gallery", contentType: "image/png", size: picture.length, fileName: `g${i}.png` }));
  const { uploads } = ok(await admin("POST", "/uploads/presign-batch", { files }), 201);
  assert.equal(uploads.length, 20);
  uploads.forEach((u) => bucket.set(u.key, { body: picture, size: picture.length, contentType: "image/png" }));
  const gallery = uploads.map((u, i) => ({ key: u.key, alt: `Page ${i + 1}` }));
  const { book } = ok(await admin("POST", "/books", { title: "Gallery", media: { gallery } }), 201);
  assert.deepEqual(book.media.gallery.map((g) => g.alt), gallery.map((g) => g.alt), "order is kept");
  assert.ok(book.media.gallery.every((g) => g.variants.length === 3));
  fails(await admin("POST", "/books", { title: "Too many", media: { gallery: [...gallery, { key: "x" }] } }), 400, "VALIDATION_ERROR");
  fails(await admin("POST", "/uploads/presign-batch", { files: [...files, files[0]] }), 400, "VALIDATION_ERROR");
});

const { processQueuedVideos } = await import("../../services/kids/video/processor.js");
const { runFfmpeg } = await import("../../services/kids/video/ffmpeg.js");
const { default: KidsVideo } = await import("../../models/kids/KidsVideo.js");
const { mkdtemp, writeFile, readFile, rm } = await import("node:fs/promises");
const os = await import("node:os");
const scratch = await mkdtemp(`${os.tmpdir()}/kidsvideotest-`);

const makeClip = async (file, size, seconds = 10) => {
  await runFfmpeg([
    "-f", "lavfi", "-i", `testsrc2=size=${size}:rate=25:duration=${seconds}`,
    "-f", "lavfi", "-i", `sine=frequency=440:duration=${seconds}`,
    "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", `${scratch}/${file}`,
  ]);
  return readFile(`${scratch}/${file}`);
};

const startVideo = (size, extra = {}) => admin("POST", "/videos", { fileName: "Trailer.mp4", contentType: "video/mp4", size, ...extra });
const sendParts = (video, body, numbers, size = body?.length) => {
  const stored = [...multiparts.values()].find((m) => m.key.includes("/video/") && !m.claimed) || [...multiparts.values()].at(-1);
  const partSize = 8 * 1024 * 1024;
  for (const n of numbers) {
    const start = (n - 1) * partSize;
    const length = Math.min(partSize, size - start);
    stored.parts.set(n, { size: length, body: body?.subarray(start, start + length) });
  }
};
const uploadVideo = async (body) => {
  const started = ok(await startVideo(body.length), 201);
  sendParts(started.video, body, started.upload.parts.map((p) => p.partNumber));
  return ok(await admin("POST", `/videos/${started.video.id}/complete`)).video;
};

await t("chunked upload: 8 MB parts, resume sends only what is missing, incomplete files are refused", async () => {
  const size = 20 * 1024 * 1024 + 5;
  const { video, upload: target } = ok(await startVideo(size), 201);
  assert.equal(video.status, "uploading");
  assert.equal(target.partCount, 3);
  assert.equal(target.parts.length, 3);
  const url = new URL(target.parts[1].url);
  assert.equal(url.searchParams.get("partNumber"), "2");
  assert.ok(![...url.searchParams.keys()].some((k) => /checksum/i.test(k)), "a checksum here would break browser uploads");

  sendParts(video, null, [1, 3], size);
  assert.deepEqual(fails(await admin("POST", `/videos/${video.id}/complete`), 409, "UPLOAD_INCOMPLETE").missingParts, [2]);
  const resume = ok(await admin("GET", `/videos/${video.id}/upload`)).upload;
  assert.deepEqual(resume.uploadedParts.sort(), [1, 3]);
  assert.deepEqual(resume.parts.map((p) => p.partNumber), [2]);
  fails(await admin("POST", "/books", { title: "Early", media: { videos: [{ videoId: video.id }] } }), 400, "VALIDATION_ERROR");

  sendParts(video, null, [2], size);
  assert.equal(ok(await admin("POST", `/videos/${video.id}/complete`)).video.status, "queued");
  assert.equal(ok(await admin("POST", `/videos/${video.id}/complete`)).video.status, "queued", "pressing twice is safe");
  ok(await admin("DELETE", `/videos/${video.id}`));

  const abandoned = ok(await startVideo(1000), 201).video;
  const open = multiparts.size;
  ok(await admin("DELETE", `/videos/${abandoned.id}`));
  assert.equal(multiparts.size, open - 1, "the unfinished upload is cancelled in S3");

  fails(await startVideo(600 * 1024 * 1024), 413, "FILE_TOO_LARGE");
  fails(await startVideo(100, { contentType: "application/x-mpegurl" }), 400, "INVALID_FILE_TYPE");
});

let readyVideo;
await t("conversion: a real video becomes HLS in several qualities with 4-second pieces and a poster", async () => {
  const clip = await makeClip("clip.mp4", "854x480");
  const queued = await uploadVideo(clip);
  const { book } = ok(await admin("POST", "/books", await fullBook("video", { media: { cover: { key: await upload("cover") }, videos: [{ videoId: queued.id, title: "Look inside" }] } })), 201);
  assert.equal(book.media.videos[0].status, "queued");
  assert.ok(paths(fails(await admin("POST", `/books/${book.id}/publish`), 422, "NOT_READY")).includes("media.videos"), "not live until it plays");

  await processQueuedVideos();
  readyVideo = ok(await admin("GET", `/videos/${queued.id}`)).video;
  assert.equal(readyVideo.status, "ready", readyVideo.error);
  assert.deepEqual(readyVideo.qualities, ["240p", "360p", "480p"], "never upscaled");
  assert.ok(Math.abs(readyVideo.duration - 10) < 0.2);
  assert.match(readyVideo.poster.url, /X-Amz-Signature/);
  const live = ok(await admin("POST", `/books/${book.id}/publish`)).book;
  assert.equal(live.media.videos[0].title, "Look inside");

  const stored = await KidsVideo.findById(queued.id);
  for (const r of stored.renditions) {
    assert.deepEqual(r.segments.map((s) => Math.round(s.duration)), [4, 4, 2], r.name);
    assert.ok(r.bandwidth > 0 && r.segments.every((s) => bucket.has(`${r.folder}/${s.file}`)));
  }
  assert.equal(ok(await admin("GET", `/videos/${queued.id}`)).usedIn[0].id, book.id);
  fails(await admin("DELETE", `/videos/${queued.id}`), 409, "VIDEO_IN_USE");
});

const text = async (path) => {
  const res = await fetch(BASE.replace("/api/kids", "") + path);
  return { status: res.status, type: res.headers.get("content-type"), body: await res.text() };
};

await t("playback: playlists need a valid pass; every quality decodes from its signed pieces", async () => {
  const master = await text(readyVideo.hlsUrl);
  assert.equal(master.status, 200, master.body);
  assert.match(master.type, /mpegurl/);
  const lines = master.body.split("\n");
  assert.equal(lines.filter((l) => l.startsWith("#EXT-X-STREAM-INF")).length, 3);
  assert.match(master.body, /RESOLUTION=854x480/);
  const folder = readyVideo.hlsUrl.split("master.m3u8")[0];

  for (const link of lines.filter((l) => l.includes(".m3u8?token="))) {
    const level = await text(folder + link);
    assert.equal(level.status, 200, level.body);
    const segments = level.body.split("\n").filter((l) => l.startsWith("https://"));
    assert.equal(segments.length, 3);
    let local = level.body;
    for (const [i, segment] of segments.entries()) {
      assert.match(segment, /X-Amz-Signature/);
      const key = decodeURIComponent(new URL(segment).pathname.slice(1));
      await writeFile(`${scratch}/${i}.ts`, bucket.get(key).body);
      local = local.replace(segment, `${i}.ts`);
    }
    await writeFile(`${scratch}/local.m3u8`, local);
    const log = await runFfmpeg(["-xerror", "-i", `${scratch}/local.m3u8`, "-f", "null", "-"]);
    assert.match(log, /time=00:00:(09\.9|10\.0)/, "plays to the end, with no errors");
  }

  const bare = readyVideo.hlsUrl.split("?")[0];
  assert.equal((await text(bare)).status, 403);
  assert.equal((await text(`${bare}?token=${adminToken}`)).status, 403, "a sign-in token is not a video pass");
  assert.equal((await text(readyVideo.hlsUrl.replace(readyVideo.id, "a".repeat(24)))).status, 403, "a pass opens one video only");
  const pass = readyVideo.hlsUrl.split("token=")[1];
  assert.equal((await request("GET", "/auth/me", undefined, pass)).status, 401, "a video pass is not a sign-in");
});

await t("portrait phone video keeps its shape; disguised or broken files fail safely; retry; clean delete", async () => {
  const portrait = await uploadVideo(await makeClip("tall.mp4", "360x640", 3));
  const playlist = await uploadVideo(Buffer.from("#EXTM3U\n#EXTINF:1,\nfile:///etc/passwd\n"));
  const junk = await uploadVideo(Buffer.concat([Buffer.from("\0\0\0 ftypisom"), Buffer.alloc(500, 7)]));
  await processQueuedVideos();
  const get = async (id) => ok(await admin("GET", `/videos/${id}`)).video;

  const tall = await get(portrait.id);
  assert.equal(tall.status, "ready", tall.error);
  assert.deepEqual(tall.qualities, ["240p", "360p"]);
  assert.ok(tall.poster.height > tall.poster.width);
  for (const bad of [playlist, junk]) {
    const v = await get(bad.id);
    assert.equal(v.status, "failed");
    assert.ok(v.error);
  }
  fails(await admin("POST", `/videos/${tall.id}/retry`), 409, "INVALID_STATE");
  assert.equal(ok(await admin("POST", `/videos/${junk.id}/retry`)).video.status, "queued");
  await processQueuedVideos();

  const doc = await KidsVideo.findById(tall.id);
  const keys = [doc.sourceKey, ...doc.outputKeys];
  assert.ok(keys.length > 2 && keys.every((k) => bucket.has(k)));
  ok(await admin("DELETE", `/videos/${tall.id}`));
  assert.ok(!keys.some((k) => bucket.has(k)), "source, pieces and poster are all removed");
});

await t("a job left by a stopped server is picked up again, and gives up after 3 tries", async () => {
  const left = await uploadVideo(await makeClip("again.mp4", "320x240", 2));
  const stale = { token: "dead-server", until: new Date(Date.now() - 1000) };
  await KidsVideo.updateOne({ _id: left.id }, { status: "processing", tries: 1, lock: stale });
  await processQueuedVideos();
  assert.equal((await KidsVideo.findById(left.id)).status, "ready");
  await KidsVideo.updateOne({ _id: left.id }, { status: "processing", tries: 3, lock: stale });
  await processQueuedVideos();
  assert.equal((await KidsVideo.findById(left.id)).status, "failed");
});

await t("videos are admin only; bundles carry videos too", async () => {
  const id = readyVideo.id;
  for (const [method, path] of [["POST", "/videos"], ["GET", "/videos"], ["DELETE", `/videos/${id}`], ["POST", `/videos/${id}/complete`], ["POST", "/uploads/presign-batch"]]) {
    assert.equal((await request(method, `/admin${path}`)).status, 401);
    assert.equal((await request(method, `/admin${path}`, undefined, userToken)).status, 403);
  }
  const { bundle: b } = ok(await admin("POST", "/bundles", { title: "With video", books: [], media: { videos: [{ videoId: id }] } }), 201);
  assert.equal(b.media.videos[0].hlsUrl.includes(id), true);
  assert.ok(ok(await admin("GET", "/videos?status=ready&search=trailer")).total >= 1);
});
/* ================= the public store ================= */

const shop = (path) => request("GET", `/store${path}`); // no token at all

await t("store: only live, individually sold books are visible, to anyone", async () => {
  const live = await makeBook("shop-live");
  const draft = await makeBook("shop-draft", { publish: false });
  const bundleOnly = await makeBook("shop-bundle-only", { merchandising: { soldIndividually: false } });
  const trashed = await makeBook("shop-trashed");
  ok(await admin("DELETE", `/books/${trashed.id}`));
  const archived = await makeBook("shop-archived");
  ok(await admin("POST", `/books/${archived.id}/archive`));

  const { books } = ok(await shop("/books?search=shop-&limit=48"));
  const all = ok(await shop("/books?limit=48")).books.map((b) => b.slug);
  assert.ok(all.includes(live.slug));
  for (const hidden of [draft, bundleOnly, trashed, archived]) {
    assert.ok(!all.includes(hidden.slug), hidden.slug);
    fails(await shop(`/books/${hidden.slug}`), 404, "NOT_FOUND");
  }
  assert.ok(Array.isArray(books));
  fails(await shop("/books/nope"), 404, "NOT_FOUND");
});

await t("store: full details, but never paid files, stock counts, SKUs, notes or ids of people", async () => {
  const secretBook = await makeBook("shop-secret", { internalNotes: "SECRET-NOTE", internalLink: "https://supplier.example.com/SECRET-LINK" });
  const { book } = ok(await shop(`/books/${secretBook.slug}`));
  assert.equal(book.physical.pricePaise, 29900);
  assert.equal(book.physical.discountPercent, 25);
  assert.equal(book.physical.availability, "in_stock");
  assert.deepEqual(book.digital.includes, ["PDF"]);
  assert.ok(book.images[0].url && book.images[0].srcset);

  const raw = JSON.stringify(ok(await shop(`/books/${secretBook.slug}`)));
  for (const secret of ["SECRET-NOTE", "internalNotes", "SECRET-LINK", "internalLink", "createdBy", "updatedBy", "/ebook/", "unitsSold", "lowStockAt", "sku", "KB-MOON", "hsnCode", "\"stock\"", "\"files\"", "\"key\""]) {
    assert.ok(!raw.includes(secret), `leaked: ${secret}`);
  }
});

await t("free sample: optional; shoppers get it only when a file is uploaded AND the admin allows it", async () => {
  const book = await makeBook("sample-switch");
  const shown = async () => ok(await shop(`/books/${book.slug}`)).book.previewUrl;
  const edit = async (media) => ok(await admin("PATCH", `/books/${book.id}`, { version: (await reload(book.id)).version, media })).book;

  assert.equal(book.status, "published", "no sample needed to publish");
  assert.equal(book.media.showSample, true);
  assert.equal(await shown(), null, "allowed, but nothing uploaded");

  const key = await upload("preview", "application/pdf", "sample.pdf");
  await edit({ preview: { key, fileName: "sample.pdf" } });
  assert.match(await shown(), /sample|preview/);

  const off = await edit({ showSample: false });
  assert.equal(off.media.showSample, false);
  assert.ok(off.media.preview, "the file is kept");
  assert.equal(await shown(), null);
  assert.ok(!JSON.stringify(ok(await shop(`/books/${book.slug}`))).includes("/preview/"), "no link anywhere in the answer");

  await edit({ showSample: true });
  assert.ok(await shown());

  // chosen while adding a book, and kept when it is copied
  const added = await makeBook("sample-off", { publish: false, media: { cover: { key: await upload("cover") }, preview: { key: await upload("preview", "application/pdf", "s.pdf") }, showSample: false } });
  assert.equal(added.media.showSample, false);
  assert.equal(ok(await admin("POST", `/books/${added.id}/duplicate`), 201).book.media.showSample, false);
  assert.equal((await admin("PATCH", `/books/${book.id}`, { version: (await reload(book.id)).version, media: { showSample: "yes" } })).status, 400);
});

await t("store: a published book's video plays with the pass it is given", async () => {
  const withVideo = await makeBook("shop-video", { media: { cover: { key: await upload("cover") }, videos: [{ videoId: readyVideo.id, title: "Look inside" }] } });
  const { book } = ok(await shop(`/books/${withVideo.slug}`));
  assert.equal(book.videos[0].title, "Look inside");
  assert.equal((await text(book.videos[0].hlsUrl)).status, 200);
  // Only what a player needs: no upload file name, size, status or error. (The signed poster link's path is harmless.)
  assert.deepEqual(Object.keys(book.videos[0]).sort(), ["duration", "hlsUrl", "id", "poster", "title"]);
});

await t("store: search, filters, age bands, price order, safe input; filter choices match what is visible", async () => {
  const cheap = await makeBook("shop-cheap", { categories: ["Rare shelf"], audience: { ageMin: 9, ageMax: 12 }, formats: { digital: { enabled: true, pricePaise: 100, files: [{ key: await upload("ebook", "application/pdf") }] } } });
  assert.deepEqual(ok(await shop("/books?category=Rare%20shelf")).books.map((b) => b.slug), [cheap.slug]);
  assert.ok(ok(await shop("/books?ages=9-12&limit=48")).books.some((b) => b.slug === cheap.slug));
  assert.ok(!ok(await shop("/books?ages=0-2&limit=48")).books.some((b) => b.slug === cheap.slug));
  assert.ok(!ok(await shop("/books?format=physical&limit=48")).books.some((b) => b.slug === cheap.slug));
  assert.equal(ok(await shop("/books?sort=price_low")).books[0].slug, cheap.slug);
  const high = ok(await shop("/books?sort=price_high&limit=48")).books;
  assert.equal(high.at(-1).slug, cheap.slug);
  assert.equal(ok(await shop("/books?search=.*(")).total, 0);
  for (const bad of ["?status=draft", "?limit=500", "?ages=old", "?category[$ne]=x"]) fails(await shop(`/books${bad}`), 400, "VALIDATION_ERROR");
  assert.ok(ok(await shop("/filters")).categories.includes("Rare shelf"));
  await admin("POST", `/books/${cheap.id}/unpublish`);
  assert.ok(!ok(await shop("/filters")).categories.includes("Rare shelf"));
});

await t("home hero: four light cards, toys and books taking turns; cached, and cleared by an admin change", async () => {
  const { default: Product } = await import("../../models/kids/KidsProduct.js");
  const { default: Book } = await import("../../models/kids/KidsBook.js");
  const { clearHomeHero } = await import("../../services/kids/catalog/homeHero.js");
  const hero = async () => ok(await shop("/hero")).cards;

  const first = await makeBook("hero-one", { merchandising: { isFeatured: true, position: 1 } });
  const second = await makeBook("hero-two", { merchandising: { isFeatured: true, position: 2 }, formats: { digital: { enabled: true, pricePaise: 14900, files: [{ key: await upload("ebook", "application/pdf") }] } } });
  const cover = (await Book.findById(first.id)).media.cover.toObject();
  const toy = (n, extra = {}) => Product.create({ title: `Toy ${n}`, slug: `hero-toy-${n}`, status: "published", productType: "puzzle", pricePaise: 49900 + n, createdBy: new mongoose.Types.ObjectId(), media: { cover }, merchandising: { isFeatured: true, position: n }, ...extra });
  await toy(1); await toy(2); await toy(3);
  await toy(4, { status: "draft", merchandising: { isFeatured: true, position: 0 } });
  await toy(5, { deletedAt: new Date(), merchandising: { isFeatured: true, position: 0 } });
  await toy(6, { media: {}, merchandising: { isFeatured: true, position: 0 } }); // no picture, nothing to show
  clearHomeHero();

  const cards = await hero();
  assert.deepEqual(cards.map((c) => [c.type, c.slug]), [["toy", "hero-toy-1"], ["book", first.slug], ["toy", "hero-toy-2"], ["book", second.slug]]);
  assert.deepEqual(cards.map((c) => [c.pricePaise, c.printable]), [[49901, false], [29900, false], [49902, false], [14900, true]]);
  assert.ok(cards.every((c) => c.cover.url && c.title));
  assert.deepEqual(Object.keys(cards[0]).sort(), ["cover", "pricePaise", "printable", "slug", "title", "type"]);
  assert.ok(!JSON.stringify(cards).includes("catalog/ebook"), "never a paid file");
  assert.ok(JSON.stringify(cards).length < 12_000, `${JSON.stringify(cards).length} bytes`);
  const raw = await fetch(`${BASE}/store/hero`);
  assert.match(raw.headers.get("cache-control"), /public, max-age=30/);

  // Served from memory: a change made behind the admin's back is not asked about again for a minute.
  await Product.updateOne({ slug: "hero-toy-1" }, { title: "Renamed toy" });
  assert.equal((await hero())[0].title, "Toy 1");
  // After a minute the old answer still comes at once, and the next visitor has the new one.
  const now = Date.now;
  Date.now = () => now() + 61_000;
  try {
    assert.equal((await hero())[0].title, "Toy 1");
    await new Promise((r) => setTimeout(r, 400));
    assert.equal((await hero())[0].title, "Renamed toy");
  } finally {
    Date.now = now;
  }
  // Any successful admin catalogue change shows at once.
  ok(await admin("POST", `/books/${first.id}/unpublish`));
  assert.ok(!(await hero()).some((c) => c.slug === first.slug));
  // A refused one changes nothing.
  await Product.updateOne({ slug: "hero-toy-1" }, { title: "Quiet change" });
  assert.equal((await admin("POST", `/books/${"a".repeat(24)}/publish`)).status, 404);
  assert.equal((await hero())[0].title, "Renamed toy");

  clearHomeHero();
  const together = await Promise.all(Array.from({ length: 6 }, hero));
  assert.ok(together.every((c) => c.length === 4));
});

await t("file storage: the admin chooses where new uploads go; older files stay where they are", async () => {
  const { default: Location } = await import("../../models/kids/KidsFileLocation.js");
  const { createDownloadUrl, deleteObject, forgetCachedLocations, uploadBuffer } = await import("../../services/kids/storage/index.js");
  const host = async (key) => new URL((await createDownloadUrl(key)).url).host;
  const choose = (provider) => admin("PATCH", "/settings", { storage: { provider } });
  const presign = async (purpose = "cover") =>
    ok(await admin("POST", "/uploads/presign", { purpose, contentType: "image/png", size: 100, fileName: "a.png" }), 201).upload;

  const { settings } = ok(await admin("GET", "/settings"));
  assert.equal(settings.storage.provider, "aws");
  assert.deepEqual(settings.server.storage.map((o) => [o.id, o.configured]), [["aws", true], ["gcs", true], ["cloudinary", true]]);
  assert.equal(JSON.stringify(settings).includes("secret"), false, "no keys are sent to the browser");

  const before = await presign();
  assert.match(before.url, /test-bucket/);
  assert.equal(await Location.countDocuments(), 0, "AWS needs no record");

  ok(await choose("gcs"));
  const google = await presign();
  assert.match(google.url, /^https:\/\/storage\.googleapis\.com\/gcs-test/);
  assert.equal((await Location.findById(google.key)).provider, "gcs");
  assert.match(await host(google.key), /storage\.googleapis\.com/);
  assert.match(await host(before.key), /amazonaws\.com/);

  // A copy of a file is kept with the original, whatever is chosen now.
  await uploadBuffer(`${before.key}.d/w320.webp`, Buffer.from("x"), "image/webp", { like: before.key });
  assert.match(await host(`${before.key}.d/w320.webp`), /amazonaws\.com/);
  await uploadBuffer(`${google.key}.d/w320.webp`, Buffer.from("x"), "image/webp", { like: google.key });
  assert.match(await host(`${google.key}.d/w320.webp`), /storage\.googleapis\.com/);

  // A copied file is read from its new place, and from the original if this server lacks the settings.
  await Location.create({ _id: "test/kids/catalog/cover/moved.png", provider: "gcs", copiedFrom: "aws" });
  forgetCachedLocations();
  assert.match(await host("test/kids/catalog/cover/moved.png"), /storage\.googleapis\.com/);
  const bucketName = process.env.STORAGE_BUCKET;
  process.env.STORAGE_BUCKET = "";
  try {
    assert.match(await host("test/kids/catalog/cover/moved.png"), /amazonaws\.com/);
    await assert.rejects(host(google.key), { code: "GCS_NOT_CONFIGURED" });
    ok(await choose("aws"));
    fails(await choose("gcs"), 400, "STORAGE_NOT_CONFIGURED");
  } finally {
    process.env.STORAGE_BUCKET = bucketName;
  }

  await deleteObject(google.key);
  assert.equal(await Location.findById(google.key), null);

  // Cloudinary takes files by signed form post; videos still need a bucket.
  await mongoose.connection.db.collection("kids_settings").updateOne({ _id: "store" }, { $set: { "storage.provider": "cloudinary" } });
  const cloud = await presign();
  assert.equal(cloud.url, "https://api.cloudinary.com/v1_1/demo/raw/upload");
  assert.equal(cloud.fields.public_id, cloud.key);
  assert.equal(cloud.fields.type, "authenticated");
  assert.ok(cloud.fields.signature && !JSON.stringify(cloud).includes("secret"));
  assert.match(await host(cloud.key), /res\.cloudinary\.com/);
  const paid = new URL((await createDownloadUrl(cloud.key, { sensitive: true, ttl: 60 })).url);
  assert.ok(Number(paid.searchParams.get("expires_at")) <= Date.now() / 1000 + 61, "paid links expire");
  const video = ok(await admin("POST", "/videos", { fileName: "a.mp4", contentType: "video/mp4", size: 1000 }), 201);
  assert.match(video.upload.parts[0].url, /storage\.googleapis\.com/);

  fails(await admin("PATCH", "/settings", { storage: { provider: "dropbox" } }), 400, "VALIDATION_ERROR");
  ok(await choose("aws"));
});

await rm(scratch, { recursive: true, force: true });

server.close();
redisServer.close();
await mongoose.disconnect();
await mongod.stop();
console.log(failures ? `\n${failures} test(s) failed` : "\nAll kids catalogue tests passed");
process.exit(failures ? 1 : 0);
