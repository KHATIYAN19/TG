import crypto from "node:crypto";
import path from "node:path";

import { KIDS } from "../../../config/kids.js";
import { UPLOAD_RULES, DIGITAL_PURPOSES } from "../../../config/kidsCatalog.js";
import KidsBook from "../../../models/kids/KidsBook.js";
import KidsBundle from "../../../models/kids/KidsBundle.js";
import KidsOrder from "../../../models/kids/KidsOrder.js";
import KidsProduct from "../../../models/kids/KidsProduct.js";
import { createDownloadUrl, createPostTarget, deleteObject, headObject, isStorageConfigured, keyPrefix } from "../storage/index.js";
import { KidsError } from "../errors.js";
import KidsVideo from "../../../models/kids/KidsVideo.js";
import { videoView } from "../video/playback.js";
import { BadImage, processImage, variantKeys } from "./images.js";

/* Keys look like  [prefix/]kids/catalog/<purpose>/<uuid>-name.ext  so a key says what it may be used for. */
const folder = (purpose) => [keyPrefix(), KIDS.slug, "catalog", purpose].filter(Boolean).join("/") + "/";

export const createCatalogUpload = async ({ purpose, contentType, size, fileName }) => {
  const rule = UPLOAD_RULES[purpose];
  const extension = rule.types[contentType];
  if (!extension) {
    throw new KidsError(400, "INVALID_FILE_TYPE", `Allowed for ${purpose}: ${Object.keys(rule.types).join(", ")}.`);
  }
  if (size > rule.maxBytes) {
    throw new KidsError(413, "FILE_TOO_LARGE", `The largest ${purpose} file is ${Math.round(rule.maxBytes / 1048576)} MB.`);
  }

  const name = path.parse(fileName).name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "file";
  return createPostTarget({
    key: `${folder(purpose)}${crypto.randomUUID()}-${name}${extension}`,
    contentType,
    maxBytes: rule.maxBytes,
    cacheControl: rule.private ? "private, no-store" : undefined,
  });
};

/*
  Turns { key, alt?, title?, fileName? } from the admin into a stored asset.
  The folder is checked first, every time: a paid ebook key can never be attached as a free preview.
  Size and type come from storage, not from the browser.
*/
const resolveAsset = async (input, purposes, existing, field) => {
  const bad = (code, message) => new KidsError(400, code, message, { issues: [{ path: field, message }] });

  const purpose = purposes.find((p) => input.key.startsWith(folder(p)));
  if (!purpose || input.key.includes("..") || input.key.includes("\\")) {
    throw bad("INVALID_FILE_KEY", `This file was not uploaded as: ${purposes.join(" or ")}.`);
  }

  const current = existing.get(input.key);
  if (current) {
    const { key, ...changes } = input;
    return { ...current.toObject(), ...changes };
  }

  const object = await headObject(input.key);
  if (!object) throw bad("FILE_NOT_UPLOADED", "The file is not in storage. Upload it first.");

  const rule = UPLOAD_RULES[purpose];
  if (!rule.types[object.contentType] || object.size > rule.maxBytes) {
    throw bad("INVALID_FILE", "The uploaded file has the wrong type or size.");
  }

  const fileName = input.fileName || input.key.split("/").pop().replace(/^[a-f0-9-]{36}-/, "");
  const image = object.contentType.startsWith("image/")
    ? await processImage(input.key, rule.maxBytes).catch((error) => {
        throw error instanceof BadImage ? bad("INVALID_IMAGE", error.message) : error;
      })
    : {};

  return { ...input, ...image, fileName, contentType: object.contentType, size: object.size };
};

/* Like Promise.all, but only a few at a time: resizing 20 images together would exhaust memory. */
const inTurns = async (items, size, work) => {
  const results = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await work(items[index]);
    }
  }));
  return results;
};

const SINGLE = [["media", "cover", ["cover", "gallery"]], ["media", "backCover", ["cover", "gallery"]], ["media", "preview", ["preview"]]];

/* All assets a document currently holds. */
export const assetsOf = (doc) =>
  [
    doc.media?.cover, doc.media?.backCover, doc.media?.preview,
    ...(doc.media?.gallery || []), ...(doc.formats?.digital?.files || []),
  ].filter((a) => a?.key);

/* Verifies every file mentioned in a create/update body, in place. */
export const resolveBodyAssets = async (body, doc) => {
  const existing = new Map(doc ? assetsOf(doc).map((a) => [a.key, a]) : []);
  const many = (items, purposes, field) => inTurns(items, 3, (a) => resolveAsset(a, purposes, existing, field));

  for (const [group, name, purposes] of SINGLE) {
    if (body[group]?.[name]) body[group][name] = await resolveAsset(body[group][name], purposes, existing, `${group}.${name}`);
  }
  if (body.media?.gallery) body.media.gallery = await many(body.media.gallery, ["gallery", "cover"], "media.gallery");
  if (body.formats?.digital?.files) {
    body.formats.digital.files = await many(body.formats.digital.files, DIGITAL_PURPOSES, "formats.digital.files");
  }
};

/* Deletes files from storage only when no book or bundle (trash included) still points at them. */
export const deleteUnusedFiles = async (keys) => {
  for (const key of new Set(keys)) {
    try {
      const paths = ["media.cover.key", "media.backCover.key", "media.preview.key", "media.gallery.key", "formats.digital.files.key"];
      const filter = { $or: paths.map((p) => ({ [p]: key })) };
      if ((await KidsBook.exists(filter)) || (await KidsBundle.exists(filter)) || (await KidsProduct.exists(filter))) continue;
      if (await KidsOrder.exists({ "items.files.key": key, status: "paid" })) continue;
      await deleteObject(key);
      if (["cover", "gallery"].some((p) => key.startsWith(folder(p)))) {
        for (const variant of variantKeys(key)) await deleteObject(variant);
      }
    } catch (error) {
      console.error("[kids] file cleanup failed:", key, error.message);
    }
  }
};

const plain = (asset) => ({
  id: String(asset._id), key: asset.key, fileName: asset.fileName, contentType: asset.contentType,
  size: asset.size, alt: asset.alt, title: asset.title, role: asset.role || null, photo: asset.photo === true, branded: asset.branded === true,
});

/* Images and previews get a signed view link. Paid files never do: see the download endpoint. */
export const publicAsset = async (asset) => {
  if (!asset?.key) return null;
  const link = async (key) => (isStorageConfigured() ? (await createDownloadUrl(key, { stable: true, holdSeconds: 24 * 3600, ttl: 3600 })).url : null);
  const variants = await Promise.all(
    (asset.variants || []).map(async (v) => ({ width: v.width, height: v.height, url: await link(v.key) }))
  );
  return {
    ...plain(asset),
    url: await link(asset.key),
    width: asset.width ?? null,
    height: asset.height ?? null,
    placeholder: asset.placeholder || null,
    variants,
    srcset: variants.filter((v) => v.url).map((v) => `${v.url} ${v.width}w`).join(", "), // for <img srcset>
  };
};
export const privateAsset = (asset) => plain(asset);

/* ---------- uploaded videos attached to a book or bundle ---------- */

const attachedVideos = async (doc) => {
  const refs = doc.media?.videos || [];
  if (!refs.length) return [];
  const found = await KidsVideo.find({ _id: { $in: refs.map((r) => r.video) } });
  const byId = new Map(found.map((v) => [String(v._id), v]));
  return refs.map((ref) => ({ ref, video: byId.get(String(ref.video)) }));
};

/* When attaching: the video must exist and be fully uploaded (it may still be converting). */
export const checkVideoRefs = async (doc) => {
  for (const { video } of await attachedVideos(doc)) {
    if (!video || video.status === "uploading") {
      const message = video ? "A video has not finished uploading" : "A selected video does not exist";
      throw new KidsError(400, "VALIDATION_ERROR", message, { issues: [{ path: "media.videos", message }] });
    }
  }
};

/* Nothing goes live with a video that would not play. */
export const videoProblems = async (doc) =>
  (await attachedVideos(doc))
    .filter(({ video }) => video?.status !== "ready")
    .map(({ video }) => ({
      path: "media.videos",
      message: !video ? "A video no longer exists" : video.status === "failed" ? `Video "${video.fileName}" failed to convert` : `Video "${video.fileName}" is still being prepared`,
    }));

export const videosView = async (doc) =>
  Promise.all(
    (await attachedVideos(doc)).filter((x) => x.video).map(async ({ ref, video }) => {
      const view = await videoView(video);
      return { ...view, title: ref.title || view.title };
    })
  );
