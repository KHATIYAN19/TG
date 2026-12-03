/*
  THE KIDS STORE'S FILES: AWS S3, Google Cloud Storage or Cloudinary. Every kids code path goes through here.
  (The rest of the website keeps using services/storage/s3.js, which is AWS only.)

    · NEW uploads go where the admin chose in Settings > File storage.
    · EXISTING files are found through KidsFileLocation (no row = AWS), so files in different places
      work side by side and changing the setting never breaks an older file.
    · Copies made from a file (smaller pictures, video pieces) are stored with the original.
    · Videos need a bucket: while Cloudinary is chosen they go to Google Cloud Storage, or AWS without it.

  Google Cloud Storage is used through its S3-compatible API with an HMAC key:
    STORAGE_BUCKET, STORAGE_ACCESS_KEY_ID, STORAGE_SECRET_ACCESS_KEY    (required)
    STORAGE_ENDPOINT  default https://storage.googleapis.com
    STORAGE_REGION    default auto
  The bucket needs CORS for the shop and admin sites: node scripts/setS3Cors.mjs --gcs
*/
import KidsFileLocation, { STORAGE_PROVIDERS } from "../../../models/kids/KidsFileLocation.js";
import { getStoreSettings } from "../../../models/kids/KidsSettings.js";
import { awsStore, createBucketStore, s3Config, StorageError } from "../../storage/s3.js";
import { cloudinaryConfig, cloudinaryStore } from "./cloudinary.js";
import { errorFields, klog } from "../logger.js";

const env = (name) => String(process.env[name] || "").trim();

export const gcsConfig = () => {
  const accessKeyId = env("STORAGE_ACCESS_KEY_ID");
  const secretAccessKey = env("STORAGE_SECRET_ACCESS_KEY");
  const bucket = env("STORAGE_BUCKET");
  const region = env("STORAGE_REGION") || "auto";
  const endpoint = env("STORAGE_ENDPOINT") || "https://storage.googleapis.com";
  const missing = [
    ...(bucket ? [] : ["STORAGE_BUCKET"]),
    ...(accessKeyId ? [] : ["STORAGE_ACCESS_KEY_ID"]),
    ...(secretAccessKey ? [] : ["STORAGE_SECRET_ACCESS_KEY"]),
  ];
  const { uploadTtl, downloadTtl } = s3Config();
  return {
    accessKeyId, secretAccessKey, bucket, region, endpoint, uploadTtl, downloadTtl, missing, configured: !missing.length,
    // Google does not accept the extra checksums newer AWS SDKs add by default.
    clientOptions: { endpoint, forcePathStyle: true, requestChecksumCalculation: "WHEN_REQUIRED", responseChecksumValidation: "WHEN_REQUIRED" },
  };
};

export const gcsStore = createBucketStore(gcsConfig, { label: "Google Cloud Storage", notConfiguredCode: "GCS_NOT_CONFIGURED" });

export const PROVIDERS = {
  aws: { label: "Amazon S3", store: awsStore, config: s3Config, videos: true },
  gcs: { label: "Google Cloud Storage", store: gcsStore, config: gcsConfig, videos: true },
  cloudinary: { label: "Cloudinary", store: cloudinaryStore, config: cloudinaryConfig, videos: false },
};

const ready = (id) => Boolean(PROVIDERS[id]?.config().configured);
export const isStorageConfigured = () => STORAGE_PROVIDERS.some(ready);

/* Folder names are the same everywhere. */
export const keyPrefix = () => s3Config().keyPrefix;

/* ---------------- where a file is ---------------- */

const KEEP_MS = 60_000; // a move made elsewhere is noticed within this
const MAX_KEPT = 20_000;
const known = new Map(); // key -> { row, until }
let waiting = null; // lookups asked for at the same moment share one query

const keep = (key, row) => {
  known.delete(key);
  known.set(key, { row, until: Date.now() + KEEP_MS });
  if (known.size > MAX_KEPT) known.delete(known.keys().next().value);
};

export const forgetCachedLocations = () => known.clear();

const lookUp = (key) => {
  if (!waiting) {
    const batch = { keys: new Set() };
    batch.rows = new Promise((resolve, reject) => {
      setImmediate(() => {
        waiting = null;
        KidsFileLocation.find({ _id: { $in: [...batch.keys] } }).lean().then((rows) => resolve(new Map(rows.map((r) => [r._id, r]))), reject);
      });
    });
    waiting = batch;
  }
  waiting.keys.add(key);
  return waiting.rows.then((rows) => {
    const row = rows.get(key) || null;
    keep(key, row);
    return row;
  });
};

const warned = new Set();

/* The storage that holds this file. */
export const providerOf = async (key) => {
  const found = known.get(key);
  const row = found && found.until > Date.now() ? found.row : await lookUp(key);
  const provider = row?.provider || "aws";
  // A server without the new storage's settings still has the copied file's original.
  if (!ready(provider) && row?.copiedFrom && ready(row.copiedFrom)) {
    if (!warned.has(provider)) {
      warned.add(provider);
      console.warn(`[kids storage] ${PROVIDERS[provider].label} is not configured on this server: using the original files.`);
      klog.warn("storage_provider_missing", { provider, usingInstead: row.copiedFrom });
    }
    return row.copiedFrom;
  }
  return provider;
};

const remember = async (key, provider) => {
  if (provider === "aws") return; // no row means AWS
  await KidsFileLocation.updateOne({ _id: key }, { $set: { provider, copiedFrom: null } }, { upsert: true });
  keep(key, { _id: key, provider, copiedFrom: null });
};

const storeOf = async (key) => PROVIDERS[await providerOf(key)].store;

/* ---------------- where new files go ---------------- */

export const chosenProvider = async () => (await getStoreSettings()).storage?.provider || "aws";

export const videoProviderFor = (provider) => (PROVIDERS[provider].videos ? provider : ready("gcs") ? "gcs" : "aws");

/* ---------------- the operations ---------------- */

/* Every operation is logged when it fails (with where the file is), and uploads when they work. */
const traced = async (op, key, provider, work, extra = () => ({})) => {
  const started = Date.now();
  try {
    const result = await work();
    if (op.startsWith("upload") || op === "delete") klog.info(`storage_${op}`, { key, provider, ms: Date.now() - started, ...extra(result) });
    return result;
  } catch (error) {
    klog.error("storage_failed", { op, key, provider, ms: Date.now() - started, ...errorFields(error) });
    throw error;
  }
};

export const createPostTarget = async (options) => {
  const provider = await chosenProvider();
  const target = await traced("upload_target", options.key, provider, () => PROVIDERS[provider].store.createPostTarget(options));
  await remember(options.key, provider);
  klog.info("storage_upload_target", { key: options.key, provider, contentType: options.contentType });
  return target;
};

export const createMultipartUpload = async (key, contentType) => {
  const provider = videoProviderFor(await chosenProvider());
  const uploadId = await traced("multipart_start", key, provider, () => PROVIDERS[provider].store.createMultipartUpload(key, contentType));
  await remember(key, provider);
  return uploadId;
};

/* A file the server makes. `like`: the file it was made from, so both are kept together. */
const write = async (method, key, source, contentType, { like } = {}) => {
  const provider = like ? await providerOf(like) : await chosenProvider();
  const size = await traced(method === "uploadFile" ? "upload_file" : "upload_buffer", key, provider, () => PROVIDERS[provider].store[method](key, source, contentType), (bytes) => ({ bytes, contentType }));
  await remember(key, provider);
  return size;
};
export const uploadBuffer = (key, buffer, contentType, options) => write("uploadBuffer", key, buffer, contentType, options);
export const uploadFile = (key, filePath, contentType, options) => write("uploadFile", key, filePath, contentType, options);

/* Reads: only their failures are logged (there are very many of them). */
const read = async (op, key, work) => {
  const provider = await providerOf(key);
  return traced(op, key, provider, () => work(PROVIDERS[provider].store));
};
export const headObject = (key) => read("head", key, (s) => s.headObject(key));
export const createDownloadUrl = (key, options) => read("download_url", key, (s) => s.createDownloadUrl(key, options));
export const getObjectStream = (key) => read("read_stream", key, (s) => s.getObjectStream(key));
export const getObjectBuffer = (key, maxBytes) => read("read_buffer", key, (s) => s.getObjectBuffer(key, maxBytes));
export const downloadToFile = (key, filePath) => read("read_file", key, (s) => s.downloadToFile(key, filePath));
export const presignParts = async (key, ...rest) => (await storeOf(key)).presignParts(key, ...rest);
export const listParts = async (key, uploadId) => (await storeOf(key)).listParts(key, uploadId);
export const completeMultipartUpload = async (key, uploadId, parts) => (await storeOf(key)).completeMultipartUpload(key, uploadId, parts);
export const abortMultipartUpload = async (key, uploadId) => (await storeOf(key)).abortMultipartUpload(key, uploadId);

/* Removes the file from where it is now. An original left behind by a copy is not touched. */
export const deleteObject = async (key) => {
  const provider = await providerOf(key);
  await traced("delete", key, provider, () => PROVIDERS[provider].store.deleteObject(key));
  await KidsFileLocation.deleteOne({ _id: key });
  known.delete(key);
};

/* ---------------- the admin's choice ---------------- */

/* For the settings screen. Names of missing settings only, never their values. */
export const storageOptions = () =>
  STORAGE_PROVIDERS.map((id) => {
    const cfg = PROVIDERS[id].config();
    return {
      id, label: PROVIDERS[id].label, configured: cfg.configured, missing: cfg.missing,
      bucket: cfg.bucket || cfg.cloudName || "", videosGoTo: PROVIDERS[videoProviderFor(id)].label,
    };
  });

/* Before new uploads are pointed somewhere: can a file really be written, found and removed there? */
export const checkProvider = async (id) => {
  const { label, store, config } = PROVIDERS[id];
  const cfg = config();
  if (!cfg.configured) throw new StorageError(`${label} is not set up on this server (missing: ${cfg.missing.join(", ")}).`, 400, "STORAGE_NOT_CONFIGURED");
  const key = [keyPrefix(), "kids", "_check", `${Date.now()}.txt`].filter(Boolean).join("/");
  try {
    await store.uploadBuffer(key, Buffer.from("storage check"), "text/plain");
    if (!(await store.headObject(key))) throw new Error("the test file could not be found");
    await store.deleteObject(key);
  } catch (error) {
    console.error(`[kids storage] check of ${id} failed:`, error.name, error.message);
    klog.error("storage_check_failed", { provider: id, ...errorFields(error) });
    throw new StorageError(`${label} refused a test file. Check its keys and permissions on the server.`, 400, "STORAGE_CHECK_FAILED");
  }
};
