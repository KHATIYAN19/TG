import crypto from "node:crypto";
import path from "node:path";

import fs from "node:fs";
import { pipeline } from "node:stream/promises";

import {
  S3Client, GetObjectCommand, HeadObjectCommand, DeleteObjectCommand, PutObjectCommand,
  CreateMultipartUploadCommand, UploadPartCommand, ListPartsCommand, CompleteMultipartUploadCommand, AbortMultipartUploadCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { getSignedUrl as getCfSignedUrl } from "@aws-sdk/cloudfront-signer";
import { createPresignedPost } from "@aws-sdk/s3-presigned-post";

/*
  Amazon S3 storage via presigned URLs.

  The backend never touches file bytes: it signs a short-lived URL/form and the
  client talks to S3 directly.

  Environment
    S3_BUCKET_NAME                       bucket name                       (required)
    S3_REGION                            defaults to AMAZON_REGION / AWS_REGION
    AMAZON_ACCESS_KEY_ID / AMAZON_SECRET_ACCESS_KEY (or AWS_*)  same keys as SES/SQS
    AMAZON_SESSION_TOKEN                 optional
    S3_UPLOAD_URL_TTL_SECONDS            default 300
    S3_DOWNLOAD_URL_TTL_SECONDS          default 300
    S3_KEY_PREFIX                        optional, e.g. "prod" -> prod/uploads/...

  IAM needed on arn:aws:s3:::BUCKET/*: s3:PutObject, s3:GetObject, s3:DeleteObject
  Bucket CORS must allow POST + GET from the frontend origin (see README note in the
  controller header).
*/

const firstEnv = (...names) => {
  for (const name of names) {
    const value = String(process.env[name] || "").trim();
    if (value) return value;
  }
  return "";
};

const MB = 1024 * 1024;

/*
  Allow-list of upload purposes. The client picks a purpose; type and size limits
  are enforced here (and again by S3 itself through the presigned POST policy).
  Add or edit entries to suit the app.
*/
export const UPLOAD_PURPOSES = {
  avatar: { types: { "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp" }, maxBytes: 5 * MB },
  image: { types: { "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp", "image/gif": ".gif" }, maxBytes: 10 * MB },
  document: { types: { "application/pdf": ".pdf" }, maxBytes: 20 * MB },
  // Memory pages: the per-page photo/video limits are enforced by the admin settings in
  // controllers/memory; these are only the hard ceilings.
  memory_photo: { types: { "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp" }, maxBytes: 25 * MB },
  memory_audio: { types: { "audio/webm": ".webm", "audio/ogg": ".ogg", "audio/mp4": ".m4a", "audio/x-m4a": ".m4a", "audio/aac": ".aac", "audio/mpeg": ".mp3", "audio/wav": ".wav", "audio/x-wav": ".wav" }, maxBytes: 25 * MB },
  memory_video: { types: { "video/mp4": ".mp4", "video/webm": ".webm", "video/quicktime": ".mov" }, maxBytes: 500 * MB },
  resume: {
    types: {
      "application/pdf": ".pdf",
      "application/msword": ".doc",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ".docx",
    },
    maxBytes: 10 * MB,
  },
};

export class StorageError extends Error {
  constructor(message, status = 400, code = "STORAGE_ERROR") {
    super(message);
    this.name = "StorageError";
    this.status = status;
    this.code = code;
  }
}

const intEnv = (name, fallback) => {
  const n = Number.parseInt(process.env[name], 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

export const s3Config = () => {
  const accessKeyId = firstEnv("AMAZON_ACCESS_KEY_ID", "AWS_ACCESS_KEY_ID");
  const secretAccessKey = firstEnv("AMAZON_SECRET_ACCESS_KEY", "AWS_SECRET_ACCESS_KEY");
  const region = firstEnv("S3_REGION", "AMAZON_REGION", "AWS_REGION", "AWS_DEFAULT_REGION");
  const bucket = firstEnv("S3_BUCKET_NAME");

  const missing = [
    ...(accessKeyId ? [] : ["AMAZON_ACCESS_KEY_ID"]),
    ...(secretAccessKey ? [] : ["AMAZON_SECRET_ACCESS_KEY"]),
    ...(region ? [] : ["S3_REGION"]),
    ...(bucket ? [] : ["S3_BUCKET_NAME"]),
  ];

  return {
    accessKeyId,
    secretAccessKey,
    sessionToken: firstEnv("AMAZON_SESSION_TOKEN", "AWS_SESSION_TOKEN") || undefined,
    region,
    bucket,
    keyPrefix: firstEnv("S3_KEY_PREFIX").replace(/^\/+|\/+$/g, ""),
    uploadTtl: intEnv("S3_UPLOAD_URL_TTL_SECONDS", 300),
    downloadTtl: intEnv("S3_DOWNLOAD_URL_TTL_SECONDS", 300),
    missing,
    configured: missing.length === 0,
  };
};

export const isS3Configured = () => s3Config().configured;

/* ---------- keys ---------- */

const slug = (value) =>
  String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);

/** Everything a user owns lives under this prefix. */
export const userPrefix = (userId, cfg = s3Config()) =>
  [cfg.keyPrefix, "uploads", String(userId)].filter(Boolean).join("/") + "/";

export const buildKey = ({ userId, purpose, contentType, filename }) => {
  const rule = UPLOAD_PURPOSES[purpose];
  const ext = rule.types[contentType];
  const base = slug(path.parse(String(filename || "")).name) || "file";
  return `${userPrefix(userId)}${purpose}/${crypto.randomUUID()}-${base}${ext}`;
};

/** A key is only valid if it is non-empty, has no traversal, and sits under `prefix`. */
export const keyBelongsTo = (key, prefix) =>
  typeof key === "string" &&
  key.length > 0 &&
  key.length <= 1024 &&
  !key.includes("..") &&
  !key.includes("\\") &&
  key.startsWith(prefix);

/* ---------- validation ---------- */

export const validateUploadRequest = ({ purpose, contentType, size }) => {
  const rule = UPLOAD_PURPOSES[purpose];
  if (!rule) {
    throw new StorageError(`Unknown purpose. Allowed: ${Object.keys(UPLOAD_PURPOSES).join(", ")}.`, 400, "INVALID_PURPOSE");
  }
  if (!rule.types[contentType]) {
    throw new StorageError(`File type not allowed for "${purpose}". Allowed: ${Object.keys(rule.types).join(", ")}.`, 400, "INVALID_FILE_TYPE");
  }
  if (!Number.isInteger(size) || size <= 0) {
    throw new StorageError("size must be a positive integer (bytes).", 400, "INVALID_SIZE");
  }
  if (size > rule.maxBytes) {
    throw new StorageError(`File too large. Max ${Math.round(rule.maxBytes / MB)} MB for "${purpose}".`, 413, "FILE_TOO_LARGE");
  }
  return rule;
};

/* Uploaded media never changes under its key, so browsers and CDNs may keep it a long time (no re-download on revisit). */
const CACHE_CONTROL = "public, max-age=31536000, immutable";

/*
  OPTIONAL CDN (CloudFront in front of the same bucket, private, origin access control). When these are set, media is served from the
  nearest edge instead of the bucket's region, with signed URLs that last as long as the S3 ones.
    MEDIA_CDN_DOMAIN            e.g. media.example.com or d123.cloudfront.net
    MEDIA_CDN_KEY_PAIR_ID       CloudFront public key id
    MEDIA_CDN_PRIVATE_KEY       the matching private key (PEM; "\\n" is accepted for newlines)
*/
const cdnUrl = (key, now, life, hold) => {
  const domain = firstEnv("MEDIA_CDN_DOMAIN");
  const keyPairId = firstEnv("MEDIA_CDN_KEY_PAIR_ID");
  const privateKey = firstEnv("MEDIA_CDN_PRIVATE_KEY").replace(/\\n/g, "\n");
  if (!domain || !keyPairId || !privateKey) return "";
  // expire on a boundary so the url is identical for everyone for that long (browser + edge cache hits)
  const expires = Math.ceil((now + life * 1000) / (hold * 1000)) * hold;
  const base = `https://${domain.replace(/^https?:\/\//, "")}/${key.split("/").map(encodeURIComponent).join("/")}`;
  return getCfSignedUrl({ url: base, keyPairId, privateKey, dateLessThan: new Date(expires * 1000).toISOString() });
};

/* A name for the filename*= part of Content-Disposition (RFC 5987). */
export const encodeFileName = (name) =>
  encodeURIComponent(String(name).slice(0, 150).toWellFormed()).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

/* ---------- bucket operations ---------- */

const signatureOf = (cfg) => `${cfg.accessKeyId}|${cfg.region}|${cfg.endpoint || ""}`;

const buildClient = (cfg, extra = {}) =>
  new S3Client({
    region: cfg.region,
    credentials: { accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey, sessionToken: cfg.sessionToken },
    ...cfg.clientOptions,
    ...extra,
  });

/*
  Every operation on one S3-compatible bucket. `getConfig` is read on each call (so tests and .env changes apply).
  The AWS bucket is exported below under the plain names; other buckets (e.g. Google Cloud Storage through its
  S3-compatible API, used by the kids store) call this with their own config.
*/
export const createBucketStore = (getConfig, { label = "S3", notConfiguredCode = "S3_NOT_CONFIGURED", useCdn = false } = {}) => {
  let cached = null;
  const client = () => {
    const cfg = getConfig();
    if (!cfg.configured) {
      throw new StorageError(`${label} is not configured (missing: ${cfg.missing.join(", ")}).`, 503, notConfiguredCode);
    }
    const signature = signatureOf(cfg);
    if (!cached || cached.signature !== signature) cached = { signature, s3: buildClient(cfg) };
    return { s3: cached.s3, cfg };
  };

  /* The presigned POST itself, for callers that choose their own key and limits (kids catalogue). */
  const createPostTarget = async ({ key, contentType, maxBytes, cacheControl = CACHE_CONTROL }) => {
    const { s3, cfg } = client();

    const { url, fields } = await createPresignedPost(s3, {
      Bucket: cfg.bucket,
      Key: key,
      Expires: cfg.uploadTtl,
      Fields: { "Content-Type": contentType, "Cache-Control": cacheControl },
      Conditions: [
        ["content-length-range", 1, maxBytes],
        ["eq", "$Content-Type", contentType],
        ["eq", "$Cache-Control", cacheControl],
      ],
    });

    return { key, url, fields, method: "POST", expiresIn: cfg.uploadTtl, maxBytes };
  };

  /** Confirms the object really exists (and returns its real size/type). */
  const headObject = async (key) => {
    const { s3, cfg } = client();
    try {
      const out = await s3.send(new HeadObjectCommand({ Bucket: cfg.bucket, Key: key }));
      return { key, size: out.ContentLength, contentType: out.ContentType, lastModified: out.LastModified, etag: out.ETag };
    } catch (err) {
      if (err?.$metadata?.httpStatusCode === 404 || err?.name === "NotFound") return null;
      throw err;
    }
  };

  /**
   * `stable: true` signs at the start of the current hour instead of "now", so the same file gets the SAME url for the whole hour
   * (a fresh signature on every request means the browser can never reuse a photo/video it already downloaded). `holdSeconds` makes
   * that stretch longer (public catalogue pictures use a day). It is added to the expiry, so the link still lives at least `ttl` seconds.
   */
  const createDownloadUrl = async (key, { filename, inline = false, ttl, stable = false, holdSeconds = 3600, sensitive = false, unicode = false } = {}) => {
    const { s3, cfg } = client();
    const life = ttl || cfg.downloadTtl;
    const HOLD = holdSeconds * 1000;
    const now = Date.now();
    const signingDate = stable ? new Date(Math.floor(now / HOLD) * HOLD) : undefined;
    const expiresIn = stable ? life + holdSeconds : life; // constant, so the url is byte-identical all that time
    const cdn = useCdn ? cdnUrl(key, now, life, holdSeconds) : "";
    if (cdn && !filename) return { url: cdn, expiresIn };
    const safeName = filename ? String(filename).replace(/[^\w.\- ]+/g, "_").slice(0, 120) : "";
    // `unicode`: browsers also get the exact name (any language, apostrophes); old ones keep the plain one.
    const exact = unicode && filename && String(filename) !== safeName ? `; filename*=UTF-8''${encodeFileName(filename)}` : "";
    const url = await getSignedUrl(
      s3,
      new GetObjectCommand({
        Bucket: cfg.bucket,
        Key: key,
        ResponseCacheControl: sensitive ? "private, no-store" : CACHE_CONTROL, // personal documents (resumes) are never kept by shared caches
        ...(safeName ? { ResponseContentDisposition: `${inline ? "inline" : "attachment"}; filename="${safeName}"${exact}` } : {}),
      }),
      { expiresIn, ...(signingDate ? { signingDate } : {}) }
    );
    return { url, expiresIn };
  };

  /** A file as a stream, to pass straight on without holding it in memory. */
  const getObjectStream = async (key) => {
    const { s3, cfg } = client();
    return (await s3.send(new GetObjectCommand({ Bucket: cfg.bucket, Key: key }))).Body;
  };

  const deleteObject = async (key) => {
    const { s3, cfg } = client();
    try {
      await s3.send(new DeleteObjectCommand({ Bucket: cfg.bucket, Key: key }));
    } catch (err) {
      if (err?.name !== "NoSuchKey") throw err; // Google answers this for a file that is already gone
    }
  };

  /** Reads a (small) object fully into memory, e.g. a resume to hand to the AI reviewer. Refuses anything over `maxBytes`. */
  const getObjectBuffer = async (key, maxBytes = 15 * MB) => {
    const { s3, cfg } = client();
    const out = await s3.send(new GetObjectCommand({ Bucket: cfg.bucket, Key: key }));
    if (Number(out.ContentLength) > maxBytes) throw new StorageError("File is too large to process.", 413, "FILE_TOO_LARGE");
    const chunks = [];
    for await (const chunk of out.Body) chunks.push(chunk);
    return Buffer.concat(chunks);
  };

  /** Streams an object to a local file (for the media processor). */
  const downloadToFile = async (key, filePath) => {
    const { s3, cfg } = client();
    const out = await s3.send(new GetObjectCommand({ Bucket: cfg.bucket, Key: key }));
    await pipeline(out.Body, fs.createWriteStream(filePath));
  };

  /** Uploads a local file under `key` with long-lived caching (derived files never change under their key). */
  const uploadFile = async (key, filePath, contentType) => {
    const { s3, cfg } = client();
    const { size } = await fs.promises.stat(filePath);
    await s3.send(new PutObjectCommand({ Bucket: cfg.bucket, Key: key, Body: fs.createReadStream(filePath), ContentLength: size, ContentType: contentType, CacheControl: CACHE_CONTROL }));
    return size;
  };

  const uploadBuffer = async (key, buffer, contentType) => {
    const { s3, cfg } = client();
    await s3.send(new PutObjectCommand({ Bucket: cfg.bucket, Key: key, Body: buffer, ContentType: contentType, CacheControl: CACHE_CONTROL }));
    return buffer.length;
  };

  /* ---------- multipart (chunked) upload: for big files. The browser PUTs each part straight to S3 ----------
     IAM also needs s3:AbortMultipartUpload and s3:ListMultipartUploadParts; bucket CORS must allow PUT. */

  /* A client of its own: by default the SDK adds a checksum of the (empty, unsigned) body to presigned part URLs,
     which makes every browser PUT fail. */
  let partSigner = null;
  const partClient = () => {
    const { cfg } = client();
    const signature = signatureOf(cfg);
    if (!partSigner || partSigner.signature !== signature) {
      partSigner = { signature, s3: buildClient(cfg, { requestChecksumCalculation: "WHEN_REQUIRED" }) };
    }
    return { s3: partSigner.s3, cfg };
  };

  const createMultipartUpload = async (key, contentType) => {
    const { s3, cfg } = client();
    const out = await s3.send(new CreateMultipartUploadCommand({ Bucket: cfg.bucket, Key: key, ContentType: contentType, CacheControl: "private, no-store" }));
    return out.UploadId;
  };

  const presignParts = async (key, uploadId, partNumbers, expiresIn = 3600) => {
    const { s3, cfg } = partClient();
    return Promise.all(
      partNumbers.map(async (partNumber) => ({
        partNumber,
        url: await getSignedUrl(s3, new UploadPartCommand({ Bucket: cfg.bucket, Key: key, UploadId: uploadId, PartNumber: partNumber }), { expiresIn }),
      }))
    );
  };

  /** What S3 actually holds. Used to resume, and to finish without trusting the browser. */
  const listParts = async (key, uploadId) => {
    const { s3, cfg } = client();
    const parts = [];
    let marker;
    do {
      const out = await s3.send(new ListPartsCommand({ Bucket: cfg.bucket, Key: key, UploadId: uploadId, PartNumberMarker: marker }));
      for (const p of out.Parts || []) parts.push({ partNumber: p.PartNumber, size: p.Size, etag: p.ETag });
      marker = out.IsTruncated ? out.NextPartNumberMarker : undefined;
    } while (marker);
    return parts;
  };

  const completeMultipartUpload = async (key, uploadId, parts) => {
    const { s3, cfg } = client();
    await s3.send(new CompleteMultipartUploadCommand({
      Bucket: cfg.bucket, Key: key, UploadId: uploadId,
      MultipartUpload: { Parts: parts.map((p) => ({ PartNumber: p.partNumber, ETag: p.etag })) },
    }));
  };

  const abortMultipartUpload = async (key, uploadId) => {
    const { s3, cfg } = client();
    await s3.send(new AbortMultipartUploadCommand({ Bucket: cfg.bucket, Key: key, UploadId: uploadId }));
  };

  return { createPostTarget, headObject, createDownloadUrl, getObjectStream, deleteObject, getObjectBuffer, downloadToFile, uploadFile, uploadBuffer, createMultipartUpload, presignParts, listParts, completeMultipartUpload, abortMultipartUpload };
};

export const awsStore = createBucketStore(s3Config, { useCdn: true });
export const {
  createPostTarget,
  headObject,
  createDownloadUrl,
  getObjectStream,
  deleteObject,
  getObjectBuffer,
  downloadToFile,
  uploadFile,
  uploadBuffer,
  createMultipartUpload,
  presignParts,
  listParts,
  completeMultipartUpload,
  abortMultipartUpload,
} = awsStore;

/**
 * Presigned POST: the client must submit `fields` + the file as multipart/form-data
 * to `url` (file field LAST, named "file"). S3 rejects anything outside the policy:
 * wrong key, wrong Content-Type, or size beyond the limit.
 */
export const createUploadTarget = async ({ userId, purpose, contentType, size, filename }) => {
  const rule = validateUploadRequest({ purpose, contentType, size });
  const key = buildKey({ userId, purpose, contentType, filename });
  return createPostTarget({ key, contentType, maxBytes: rule.maxBytes });
};
