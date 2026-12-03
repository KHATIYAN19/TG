/*
  THE CASES' FILES: AWS S3, Google Cloud Storage or Cloudinary. Every case code path goes through here.

    · NEW uploads go where the admin chose (Admin > Cases > Storage); until then the AWS bucket, as before.
    · EXISTING files are found through CaseFileLocation (no row = AWS), so files in different places work side
      by side and changing the choice never breaks an older file or a buyer's download.
    · Moving files between storages is services/caseFiles/migration.js. It copies, checks, then records the new
      location. Keys are never rewritten and the original is kept unless the admin asks for it to go, so a server
      running older code keeps reading the AWS originals.

  The three stores are the kids store's (services/kids/storage): same environment variables, same behaviour.
*/
import CaseFileLocation, { STORAGE_PROVIDERS } from "../../models/caseFiles/CaseFileLocation.js";
import CaseFileSettings from "../../models/caseFiles/CaseFileSettings.js";
import { PROVIDERS } from "../kids/storage/index.js";
import { StorageError, s3Config } from "../storage/s3.js";
import { clog, errorFields } from "./logger.js";

export { STORAGE_PROVIDERS };

const ready = (id) => Boolean(PROVIDERS[id]?.config().configured);
export const isStorageConfigured = () => STORAGE_PROVIDERS.some(ready);
export const keyPrefix = () => s3Config().keyPrefix;

/* ---------------- where a file is ---------------- */

const KEEP_MS = 60_000; // a move made on another server is noticed within this
const MAX_KEPT = 5_000;
const known = new Map(); // key -> { row, until }
const keep = (key, row) => {
  known.delete(key);
  known.set(key, { row, until: Date.now() + KEEP_MS });
  if (known.size > MAX_KEPT) known.delete(known.keys().next().value);
};
export const forgetCachedLocations = () => known.clear();

const warned = new Set();

/* The storage that holds this file. */
export const providerOf = async (key) => {
  const found = known.get(key);
  let row;
  if (found && found.until > Date.now()) row = found.row;
  else {
    row = await CaseFileLocation.findById(key).lean();
    keep(key, row || null);
  }
  const provider = row?.provider || "aws";
  // A server without the new storage's settings still has the copied file's original.
  if (!ready(provider) && row?.copiedFrom && ready(row.copiedFrom)) {
    if (!warned.has(provider)) {
      warned.add(provider);
      clog.warn("storage_provider_missing", { provider, usingInstead: row.copiedFrom });
    }
    return row.copiedFrom;
  }
  return provider;
};

export const setLocation = async (key, provider, copiedFrom = null) => {
  if (provider === "aws") await CaseFileLocation.deleteOne({ _id: key }); // no row means AWS
  else await CaseFileLocation.updateOne({ _id: key }, { $set: { provider, copiedFrom } }, { upsert: true });
  known.delete(key);
};

const storeOf = async (key) => PROVIDERS[await providerOf(key)].store;

/* ---------------- where new files go ---------------- */

/** What the admin chose, or "" if they never did (then PDFs go to AWS and pictures to Cloudinary, as before there was a choice). */
export const savedProvider = async () => {
  const saved = (await CaseFileSettings.findOne({ key: "main" }).select("storage").lean())?.storage?.provider;
  return STORAGE_PROVIDERS.includes(saved) ? saved : "";
};
export const chosenProvider = async () => (await savedProvider()) || "aws";
export const imageProvider = async () => (await savedProvider()) || "cloudinary";

/* Pictures are public, so they can't sit in a private bucket: a bucket's pictures are served by this server (see media route). */
export const MEDIA_FOLDER = () => [keyPrefix(), "case-files", "img"].filter(Boolean).join("/") + "/";
export const PDF_FOLDER = () => [keyPrefix(), "case-files", "pdf"].filter(Boolean).join("/") + "/";

/* ---------------- the operations ---------------- */

const traced = async (op, key, provider, work, extra = () => ({})) => {
  const started = Date.now();
  try {
    const result = await work();
    if (op.startsWith("upload") || op === "delete") clog.info(`storage_${op}`, { key, provider, ms: Date.now() - started, ...extra(result) });
    return result;
  } catch (error) {
    clog.error("storage_failed", { op, key, provider, ms: Date.now() - started, ...errorFields(error) });
    throw error;
  }
};

/* A browser upload to the chosen storage. */
export const createPostTarget = async (options) => {
  const provider = await chosenProvider();
  if (!ready(provider)) {
    const cfg = PROVIDERS[provider].config();
    throw new StorageError(`${PROVIDERS[provider].label} isn't set up on this server (missing: ${cfg.missing.join(", ")}).`, 503, "STORAGE_NOT_CONFIGURED");
  }
  const target = await traced("upload_target", options.key, provider, () => PROVIDERS[provider].store.createPostTarget(options));
  await setLocation(options.key, provider);
  clog.info("storage_upload_target", { key: options.key, provider, contentType: options.contentType });
  return { ...target, provider };
};

/* Files written by the server itself. `provider` is for a move: write to exactly there. */
export const uploadBuffer = async (key, buffer, contentType, { provider } = {}) => {
  const where = provider || (await chosenProvider());
  const size = await traced("upload_buffer", key, where, () => PROVIDERS[where].store.uploadBuffer(key, buffer, contentType), (bytes) => ({ bytes, contentType }));
  if (!provider) await setLocation(key, where);
  return size;
};

const read = async (op, key, work) => {
  const provider = await providerOf(key);
  return traced(op, key, provider, () => work(PROVIDERS[provider].store));
};
export const headObject = (key) => read("head", key, (s) => s.headObject(key));
export const createDownloadUrl = (key, options) => read("download_url", key, (s) => s.createDownloadUrl(key, options));
export const getObjectStream = (key) => read("read_stream", key, (s) => s.getObjectStream(key));
export const getObjectBuffer = (key, maxBytes) => read("read_buffer", key, (s) => s.getObjectBuffer(key, maxBytes));
export const downloadToFile = (key, filePath) => read("read_file", key, (s) => s.downloadToFile(key, filePath));

/* Removes the file from where it is now. */
export const deleteObject = async (key) => {
  const provider = await providerOf(key);
  await traced("delete", key, provider, () => PROVIDERS[provider].store.deleteObject(key));
  await CaseFileLocation.deleteOne({ _id: key });
  known.delete(key);
};

/* ---- used by the migration: talk to ONE named storage, whatever the location record says ---- */
export const storeFor = (provider) => {
  if (!PROVIDERS[provider]) throw new StorageError(`Unknown storage: ${provider}`, 400, "UNKNOWN_STORAGE");
  if (!ready(provider)) {
    throw new StorageError(`${PROVIDERS[provider].label} isn't set up on this server (missing: ${PROVIDERS[provider].config().missing.join(", ")}).`, 503, "STORAGE_NOT_CONFIGURED");
  }
  return PROVIDERS[provider].store;
};
export const providerLabel = (id) => PROVIDERS[id]?.label || id;

/* ---------------- the admin's choice ---------------- */

export const storageOptions = () =>
  STORAGE_PROVIDERS.map((id) => {
    const cfg = PROVIDERS[id].config();
    return { id, label: PROVIDERS[id].label, configured: cfg.configured, missing: cfg.missing, bucket: cfg.bucket || cfg.cloudName || "" };
  });

/* Before new uploads are pointed somewhere: can a file really be written, found and removed there? */
export const checkProvider = async (id) => {
  const store = storeFor(id);
  const key = [keyPrefix(), "case-files", "_check", `${Date.now()}.txt`].filter(Boolean).join("/");
  try {
    await store.uploadBuffer(key, Buffer.from("storage check"), "text/plain");
    if (!(await store.headObject(key))) throw new Error("the test file could not be found");
    await store.deleteObject(key);
  } catch (error) {
    clog.error("storage_check_failed", { provider: id, ...errorFields(error) });
    throw new StorageError(`${providerLabel(id)} refused a test file. Check its keys and permissions on the server.`, 400, "STORAGE_CHECK_FAILED");
  }
};
