import crypto from "node:crypto";
import path from "node:path";
import { v2 as cloudinary } from "cloudinary";
import { StorageError, s3Config, createPostTarget, headObject, createDownloadUrl } from "../storage/s3.js";
import "../../utils/cloudinary.js"; // configures the Cloudinary SDK

/*
  PDFs: private S3 objects. The browser uploads straight to S3 and buyers get a link that expires in minutes.
  Pictures: public, on Cloudinary.
*/
export const MAX_PDF_BYTES = 100 * 1024 * 1024;
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

export const pdfPrefix = () => [s3Config().keyPrefix, "case-files", "pdf"].filter(Boolean).join("/") + "/";

export const createPdfUploadTarget = ({ filename, size, contentType }) => {
  if (contentType !== "application/pdf") throw new StorageError("Only PDF files can be uploaded.", 400, "INVALID_FILE_TYPE");
  if (!Number.isInteger(size) || size <= 0) throw new StorageError("The file looks empty.", 400, "INVALID_SIZE");
  if (size > MAX_PDF_BYTES) throw new StorageError("The PDF is larger than 100 MB. Compress it, or use a link instead.", 413, "FILE_TOO_LARGE");
  const base = path.parse(String(filename || "")).name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "case";
  const key = `${pdfPrefix()}${crypto.randomUUID()}-${base}.pdf`;
  return createPostTarget({ key, contentType, maxBytes: MAX_PDF_BYTES, cacheControl: "private, no-store" });
};

export const uploadedPdfSize = async (key) => {
  if (!key.startsWith(pdfPrefix()) || key.includes("..")) throw new StorageError("That file was not uploaded for a case.", 400, "INVALID_KEY");
  const found = await headObject(key);
  if (!found) throw new StorageError("An uploaded PDF could not be found. Upload it again.", 400, "OBJECT_NOT_FOUND");
  return found.size;
};

export const pdfDownloadLink = async (file) => {
  const name = file.fileName || `${file.title}.pdf`;
  const { url } = await createDownloadUrl(file.key, { filename: /\.pdf$/i.test(name) ? name : `${name}.pdf`, ttl: 300, sensitive: true, unicode: true });
  return url;
};

const isImage = (b) =>
  (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) ||
  (b[0] === 0x89 && b.toString("ascii", 1, 4) === "PNG") ||
  (b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP");

export const uploadCaseImage = async (buffer) => {
  if (!buffer?.length || !isImage(buffer)) throw new StorageError("Only JPEG, PNG or WebP pictures are allowed.", 400, "INVALID_FILE_TYPE");
  const result = await new Promise((resolve, reject) => {
    cloudinary.uploader
      .upload_stream({ folder: "case-files", resource_type: "image", transformation: [{ width: 1600, height: 1600, crop: "limit" }] }, (error, out) => (error ? reject(error) : resolve(out)))
      .end(buffer);
  });
  return result.secure_url;
};
