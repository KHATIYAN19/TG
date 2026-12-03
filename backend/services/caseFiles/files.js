import crypto from "node:crypto";
import path from "node:path";
import { v2 as cloudinary } from "cloudinary";
import { StorageError } from "../storage/s3.js";
import { BACKEND_URL, DEFAULT_BACKEND_URL } from "../../config/urls.js";
import "../../utils/cloudinary.js"; // configures the Cloudinary SDK
import * as store from "./storage.js";

/*
  PDFs: private objects in the chosen storage (AWS S3, Google Cloud Storage or Cloudinary). The browser uploads straight to it
  and buyers get a link that expires in minutes.
  Pictures: public. On Cloudinary they are normal public images. In a bucket they are private objects that this server serves
  (GET /api/case-files/media/:name, cached for a year), so no bucket has to be made public.
*/
export const MAX_PDF_BYTES = 100 * 1024 * 1024;
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

export const pdfPrefix = () => store.PDF_FOLDER();

export const createPdfUploadTarget = ({ filename, size, contentType }) => {
  if (contentType !== "application/pdf") throw new StorageError("Only PDF files can be uploaded.", 400, "INVALID_FILE_TYPE");
  if (!Number.isInteger(size) || size <= 0) throw new StorageError("The file looks empty.", 400, "INVALID_SIZE");
  if (size > MAX_PDF_BYTES) throw new StorageError("The PDF is larger than 100 MB. Compress it, or use a link instead.", 413, "FILE_TOO_LARGE");
  const base = path.parse(String(filename || "")).name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "case";
  const key = `${pdfPrefix()}${crypto.randomUUID()}-${base}.pdf`;
  return store.createPostTarget({ key, contentType, maxBytes: MAX_PDF_BYTES, cacheControl: "private, no-store" });
};

export const uploadedPdfSize = async (key) => {
  if (!key.startsWith(pdfPrefix()) || key.includes("..")) throw new StorageError("That file was not uploaded for a case.", 400, "INVALID_KEY");
  const found = await store.headObject(key);
  if (!found) throw new StorageError("An uploaded PDF could not be found. Upload it again.", 400, "OBJECT_NOT_FOUND");
  return found.size;
};

/* A link for the buyer's browser, from wherever the file is stored now. */
export const pdfDownloadLink = async (file) => {
  const name = file.fileName || `${file.title}.pdf`;
  const { url } = await store.createDownloadUrl(file.key, { filename: /\.pdf$/i.test(name) ? name : `${name}.pdf`, ttl: 300, sensitive: true, unicode: true });
  return url;
};

/* The PDF's bytes, for an email attachment. */
export const readPdf = (key, maxBytes) => store.getObjectBuffer(key, maxBytes);

/* ---------------- pictures ---------------- */

const IMAGE_TYPES = { jpg: "image/jpeg", png: "image/png", webp: "image/webp" };
export const imageKind = (b) =>
  b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff ? "jpg"
  : b[0] === 0x89 && b.toString("ascii", 1, 4) === "PNG" ? "png"
  : b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP" ? "webp"
  : "";

export const imageContentType = (name) => IMAGE_TYPES[String(name).split(".").pop().toLowerCase()] || "";

/* The address pictures are served from. A developer's machine writes the live address, since the link is saved for everyone. */
const isLocal = (value) => /^https?:\/\/(localhost|127\.|0\.0\.0\.0|192\.168\.|10\.)/i.test(value);
export const publicApiUrl = () => (isLocal(BACKEND_URL) ? DEFAULT_BACKEND_URL : BACKEND_URL);
export const MEDIA_PATH = "/api/case-files/media/";
export const mediaUrl = (name) => `${publicApiUrl()}${MEDIA_PATH}${name}`;
/** The storage key of a picture this server stores, or "" for a picture hosted anywhere else. */
export const mediaKeyOf = (url) => {
  const at = String(url || "").indexOf(MEDIA_PATH);
  const name = at < 0 ? "" : String(url).slice(at + MEDIA_PATH.length).split(/[?#]/)[0];
  return /^[a-f0-9-]{36}\.(jpg|png|webp)$/.test(name) ? `${store.MEDIA_FOLDER()}${name}` : "";
};
export const isCloudinaryImage = (url) => /^https:\/\/res\.cloudinary\.com\//i.test(String(url || ""));

export const uploadToCloudinary = async (buffer) => {
  const result = await new Promise((resolve, reject) => {
    cloudinary.uploader
      .upload_stream({ folder: "case-files", resource_type: "image", transformation: [{ width: 1600, height: 1600, crop: "limit" }] }, (error, out) => (error ? reject(error) : resolve(out)))
      .end(buffer);
  });
  return result.secure_url;
};

/** Stores a picture where the admin chose. @returns the public address to save on the case */
export const uploadCaseImage = async (buffer) => {
  const kind = buffer?.length ? imageKind(buffer) : "";
  if (!kind) throw new StorageError("Only JPEG, PNG or WebP pictures are allowed.", 400, "INVALID_FILE_TYPE");
  const provider = await store.imageProvider();
  if (provider === "cloudinary") return uploadToCloudinary(buffer);
  const name = `${crypto.randomUUID()}.${kind}`;
  await store.uploadBuffer(`${store.MEDIA_FOLDER()}${name}`, buffer, IMAGE_TYPES[kind], { provider });
  await store.setLocation(`${store.MEDIA_FOLDER()}${name}`, provider);
  return mediaUrl(name);
};
