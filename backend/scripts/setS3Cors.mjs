/*
  Lets the browser upload photos and videos straight to your S3 bucket (presigned POST) and show them (GET).
  Without a CORS rule on the bucket, browsers block those requests and uploads fail with a network error.

    node scripts/setS3Cors.mjs                       show the rule that would be applied (changes nothing)
    node scripts/setS3Cors.mjs --apply               apply it to S3_BUCKET_NAME
    node scripts/setS3Cors.mjs --origin https://app.example.com --apply     add another allowed site
    node scripts/setS3Cors.mjs --gcs [--apply]       the Google Cloud Storage bucket (STORAGE_*): the fixed list GOOGLE_CORS below

  Allowed sites: FRONTEND_URL, its www / non-www twin, any --origin you pass, and localhost:5173 / 3000 outside production.
  NOTE: this REPLACES the bucket's whole CORS configuration. It needs the s3:PutBucketCORS permission (a bucket-admin key).
  Uses the same env as the app (S3_BUCKET_NAME, S3_REGION, AMAZON_ACCESS_KEY_ID, AMAZON_SECRET_ACCESS_KEY).
*/
import "dotenv/config";
import { S3Client, PutBucketCorsCommand, GetBucketCorsCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

import { gcsConfig } from "../services/kids/storage/index.js";
import { s3Config } from "../services/storage/s3.js";

const args = process.argv.slice(2);
const apply = args.includes("--apply");
const gcs = args.includes("--gcs");
const extra = args.flatMap((a, i) => (a === "--origin" && args[i + 1] ? [args[i + 1]] : []));

const origins = new Set(extra);
const front = String(process.env.FRONTEND_URL || "").replace(/\/+$/, "");
if (front) {
  origins.add(front);
  if (!/localhost|127\.0\.0\.1/.test(front)) origins.add(front.includes("//www.") ? front.replace("//www.", "//") : front.replace("//", "//www."));
}
const kids = String(process.env.KIDS_FRONTEND_URL || "").replace(/\/+$/, "");
if (kids) origins.add(kids);
if (process.env.NODE_ENV !== "production") ["http://localhost:5173", "http://localhost:3000", "http://localhost:5174"].forEach((o) => origins.add(o));

/* The Google bucket's whole rule. It does not depend on this computer's .env. */
const GOOGLE_CORS = {
  origins: [
    "http://localhost:5173", "http://127.0.0.1:5173", "http://localhost:5174",
    "https://targettrek.in", "https://www.targettrek.in", "https://ca.targettrek.in",
    "https://thedoodle.in", "https://www.thedoodle.in", "https://thedoodle.pages.dev",
  ],
  methods: ["GET", "PUT", "POST", "DELETE", "HEAD"],
  responseHeaders: ["Content-Type", "Content-MD5", "Content-Disposition", "Cache-Control", "ETag", "x-goog-resumable", "Content-Length", "Content-Range", "Accept-Ranges"],
  maxAge: 3000,
};
if (gcs) {
  origins.clear();
  [...GOOGLE_CORS.origins, ...extra].forEach((o) => origins.add(o));
}

const rule = {
  CORSRules: [{
    AllowedOrigins: [...origins],
    AllowedMethods: gcs ? GOOGLE_CORS.methods : ["GET", "HEAD", "POST", "PUT"], // PUT: chunked video uploads
    AllowedHeaders: ["*"],
    ExposeHeaders: ["ETag"],
    MaxAgeSeconds: 3000,
  }],
};

if (!gcs) console.log("CORS rule:\n" + JSON.stringify(rule, null, 2)); // Google's is printed below, in its own format
if (!origins.size) { console.error("\nNo allowed origins. Set FRONTEND_URL or pass --origin https://your-site."); process.exit(1); }

/* Google has its own CORS format, which the AWS commands can't send: sign the request, send Google's XML. */
if (gcs) {
  const cfg = gcsConfig();
  if (!cfg.configured) { console.error(`\nGoogle Cloud Storage is not configured (missing: ${cfg.missing.join(", ")}).`); process.exit(1); }
  const tags = (name, values) => values.map((v) => `<${name}>${String(v).replace(/&/g, "&amp;").replace(/</g, "&lt;")}</${name}>`).join("");
  const [{ AllowedOrigins, AllowedMethods, MaxAgeSeconds }] = rule.CORSRules;
  const headers = GOOGLE_CORS.responseHeaders;
  const xml = `<?xml version="1.0" encoding="UTF-8"?><CorsConfig><Cors><Origins>${tags("Origin", AllowedOrigins)}</Origins><Methods>${tags("Method", AllowedMethods)}</Methods><ResponseHeaders>${tags("ResponseHeader", headers)}</ResponseHeaders><MaxAgeSec>${MaxAgeSeconds}</MaxAgeSec></Cors></CorsConfig>`;
  const byHand = () => {
    console.error(`\nTo set it by hand, open Google Cloud Shell, save this as cors.json and run:\n  gcloud storage buckets update gs://${cfg.bucket} --cors-file=cors.json\n`);
    console.error(JSON.stringify([{ origin: AllowedOrigins, method: AllowedMethods, responseHeader: headers, maxAgeSeconds: MaxAgeSeconds }], null, 2));
  };
  if (!apply) { console.log(`\nDry run: nothing was changed. Run again with --apply to set this on Google bucket "${cfg.bucket}".`); byHand(); process.exit(0); }

  const s3 = new S3Client({ region: cfg.region, credentials: { accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey }, ...cfg.clientOptions });
  const signed = (command) => getSignedUrl(s3, command, { expiresIn: 60 });
  const put = await fetch(await signed(new PutBucketCorsCommand({ Bucket: cfg.bucket, CORSConfiguration: rule })), { method: "PUT", body: xml, headers: { "content-type": "application/xml" } });
  if (!put.ok) {
    console.error(`\nCould not set CORS: ${put.status} ${/<Code>(.*?)<\/Code>/.exec(await put.text())?.[1] || ""}`);
    byHand();
    process.exit(1);
  }
  const now = await fetch(await signed(new GetBucketCorsCommand({ Bucket: cfg.bucket })));
  console.log(`\nApplied to Google bucket "${cfg.bucket}". Now on the bucket:\n${await now.text()}`);
  process.exit(0);
}

const cfg = s3Config();
if (!cfg.configured) { console.error(`\nS3 is not configured (missing: ${cfg.missing.join(", ")}).`); process.exit(1); }
if (!apply) { console.log(`\nDry run: nothing was changed. Run again with --apply to set this on bucket "${cfg.bucket}".`); process.exit(0); }

const s3 = new S3Client({ region: cfg.region, credentials: { accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey, sessionToken: cfg.sessionToken } });
try {
  await s3.send(new PutBucketCorsCommand({ Bucket: cfg.bucket, CORSConfiguration: rule }));
  const now = await s3.send(new GetBucketCorsCommand({ Bucket: cfg.bucket }));
  console.log(`\nApplied to "${cfg.bucket}". Rules now on the bucket: ${now.CORSRules?.length}.`);
} catch (e) {
  console.error(`\nCould not set CORS: ${e.name}: ${e.message}`);
  if (e.name === "AccessDenied") console.error('\nThis key is not allowed to change bucket settings (that is normal for an app key). Set it by hand instead:\nAWS console > S3 > your bucket > Permissions > Cross-origin resource sharing (CORS) > Edit, then paste the "CORSRules" array printed above.');
  process.exit(1);
}
