/*
  Cloudinary, shaped like a bucket (see createBucketStore) for the kids store's files.

  Every file is a "raw" asset of type "authenticated": kept exactly as uploaded, its public id is our key,
  and no address works without a signature made here.
    · pictures and previews: a signed delivery address (served by Cloudinary's CDN; it does not expire)
    · paid files:            a download address from Cloudinary's API that expires

  Not for videos: they are uploaded in parts and played as many small pieces, which needs a bucket.
  Cloudinary's plan also limits how large one raw file may be, and free accounts must switch on
  "Allow delivery of PDF and ZIP files" (Settings > Security) before PDFs can be opened.

  Environment: CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET
*/
import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

import { v2 as cloudinary } from "cloudinary";

import { StorageError } from "../../storage/s3.js";

const env = (name) => String(process.env[name] || "").trim();

export const cloudinaryConfig = () => {
  const cfg = { cloudName: env("CLOUDINARY_CLOUD_NAME"), apiKey: env("CLOUDINARY_API_KEY"), apiSecret: env("CLOUDINARY_API_SECRET") };
  const missing = [
    ...(cfg.cloudName ? [] : ["CLOUDINARY_CLOUD_NAME"]),
    ...(cfg.apiKey ? [] : ["CLOUDINARY_API_KEY"]),
    ...(cfg.apiSecret ? [] : ["CLOUDINARY_API_SECRET"]),
  ];
  return { ...cfg, missing, configured: !missing.length };
};

const config = () => {
  const cfg = cloudinaryConfig();
  if (!cfg.configured) {
    throw new StorageError(`Cloudinary is not configured (missing: ${cfg.missing.join(", ")}).`, 503, "CLOUDINARY_NOT_CONFIGURED");
  }
  return cfg;
};
/* Passed with every call: other parts of the app set Cloudinary's global settings for their own use. */
const auth = () => {
  const cfg = config();
  return { cloud_name: cfg.cloudName, api_key: cfg.apiKey, api_secret: cfg.apiSecret, secure: true };
};
const ASSET = { resource_type: "raw", type: "authenticated" };

const TYPES = {
  ".jpg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".pdf": "application/pdf",
  ".epub": "application/epub+zip", ".mp3": "audio/mpeg", ".m4a": "audio/mp4", ".txt": "text/plain",
};

const failed = (error) => {
  const detail = error?.error?.message || error?.message || "unknown error";
  return new StorageError(`Cloudinary: ${detail}`, 502, "CLOUDINARY_ERROR");
};

const createPostTarget = async ({ key, contentType, maxBytes }) => {
  const cfg = config();
  // Signed, so the browser can send this one file under this one name and nothing else. Valid for an hour.
  const params = { overwrite: "false", public_id: key, timestamp: String(Math.floor(Date.now() / 1000)), type: ASSET.type };
  const signature = cloudinary.utils.api_sign_request(params, cfg.apiSecret);
  return {
    key,
    url: `https://api.cloudinary.com/v1_1/${encodeURIComponent(cfg.cloudName)}/raw/upload`,
    fields: { ...params, api_key: cfg.apiKey, signature },
    method: "POST",
    expiresIn: 3600,
    maxBytes, // checked after the upload (Cloudinary's signature can't hold a size limit)
  };
};

const headObject = async (key) => {
  try {
    const out = await cloudinary.api.resource(key, { ...ASSET, ...auth() });
    // The key's ending was chosen by the server from the declared type.
    return { key, size: out.bytes, contentType: TYPES[path.extname(key).toLowerCase()] || "application/octet-stream" };
  } catch (error) {
    if (error?.error?.http_code === 404) return null;
    throw failed(error);
  }
};

const deliveryUrl = (key) => cloudinary.url(key, { ...ASSET, ...auth(), sign_url: true });
const expiringUrl = (key, seconds, attachment = false) =>
  cloudinary.utils.private_download_url(key, "", { ...ASSET, ...auth(), expires_at: Math.floor(Date.now() / 1000) + seconds, attachment });

/* A paid file's link expires. Its saved name comes from the stored file (Cloudinary can't rename it per link). */
const createDownloadUrl = async (key, { filename, inline = false, ttl = 300, sensitive = false } = {}) =>
  sensitive || filename
    ? { url: expiringUrl(key, ttl, Boolean(filename) && !inline), expiresIn: ttl }
    : { url: deliveryUrl(key), expiresIn: ttl };

const open = async (key) => {
  const response = await fetch(expiringUrl(key, 600));
  if (!response.ok) throw new StorageError(`Cloudinary refused the file (${response.status}).`, response.status === 404 ? 404 : 502, "CLOUDINARY_ERROR");
  return response;
};

const getObjectStream = async (key) => Readable.fromWeb((await open(key)).body);

const getObjectBuffer = async (key, maxBytes = 15 * 1024 * 1024) => {
  const response = await open(key);
  const tooBig = () => new StorageError("File is too large to process.", 413, "FILE_TOO_LARGE");
  if (Number(response.headers.get("content-length")) > maxBytes) throw tooBig();
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length > maxBytes) throw tooBig();
  return buffer;
};

const downloadToFile = async (key, filePath) => pipeline(await getObjectStream(key), fs.createWriteStream(filePath));

const options = (key) => ({ ...ASSET, ...auth(), public_id: key, overwrite: true });

const uploadBuffer = (key, buffer) =>
  new Promise((resolve, reject) => {
    cloudinary.uploader
      .upload_stream(options(key), (error) => (error ? reject(failed(error)) : resolve(buffer.length)))
      .end(buffer);
  });

const uploadFile = async (key, filePath) => uploadBuffer(key, await fs.promises.readFile(filePath));

const deleteObject = async (key) => {
  try {
    await cloudinary.uploader.destroy(key, { ...ASSET, ...auth(), invalidate: true });
  } catch (error) {
    throw failed(error);
  }
};

export const cloudinaryStore = {
  createPostTarget, headObject, createDownloadUrl, getObjectStream, getObjectBuffer, downloadToFile, uploadBuffer, uploadFile, deleteObject,
};
