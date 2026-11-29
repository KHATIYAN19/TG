/* Files go straight from the browser to storage; the API only hands out one-time links. */
import { adminApi } from "./api.js";

export class UploadCancelled extends Error {
  constructor() { super("Upload cancelled."); this.name = "UploadCancelled"; }
}

const TYPES = {
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", pdf: "application/pdf",
  epub: "application/epub+zip", mp3: "audio/mpeg", m4a: "audio/mp4", mp4: "video/mp4", mov: "video/quicktime", webm: "video/webm",
};
/* Some systems give no type (often for EPUB), so fall back to the file's extension. */
export const typeOf = (file) => file.type || TYPES[file.name.split(".").pop().toLowerCase()] || "";

export const fileSize = (bytes) =>
  bytes >= 1048576 ? `${Number((bytes / 1048576).toFixed(1))} MB` : `${Math.max(1, Math.round((bytes || 0) / 1024))} KB`;

/* XHR, because fetch cannot report upload progress. */
const send = (method, url, body, { signal, onProgress }) =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new UploadCancelled());
    const xhr = new XMLHttpRequest();
    const abort = () => xhr.abort();
    signal?.addEventListener("abort", abort, { once: true });
    const done = (fn, value) => { signal?.removeEventListener("abort", abort); fn(value); };
    xhr.open(method, url);
    xhr.upload.onprogress = (e) => onProgress?.(e.loaded);
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? done(resolve) : done(reject, new Error(`Storage refused the file (${xhr.status}).`)));
    xhr.onerror = () => done(reject, new Error("The upload was interrupted. Check your connection (or the storage CORS settings)."));
    xhr.onabort = () => done(reject, new UploadCancelled());
    xhr.send(body);
  });

/* Checks type and size before any upload starts. rule = { contentTypes, maxBytes } from /catalog/meta. */
export const fileProblem = (file, rule) => {
  if (!rule) return "";
  if (!rule.contentTypes.includes(typeOf(file))) return `${file.name}: this kind of file is not allowed here.`;
  if (file.size > rule.maxBytes) return `${file.name}: too large (${fileSize(rule.maxBytes)} at most).`;
  if (!file.size) return `${file.name}: the file is empty.`;
  return "";
};

/*
  Images, PDFs, ebooks and audio. One request gets all the links; files then go 3 at a time.
  Returns one result per file: { file, key } or { file, error }.
*/
export const uploadFiles = async (items, { signal, onProgress } = {}) => {
  const { uploads } = await adminApi.presign(
    items.map(({ file, purpose }) => ({ purpose, contentType: typeOf(file), size: file.size, fileName: file.name }))
  );
  const sent = items.map(() => 0);
  const total = items.reduce((t, i) => t + i.file.size, 0);
  const results = new Array(items.length);
  let next = 0;

  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      const { file } = items[i];
      const form = new FormData();
      Object.entries(uploads[i].fields).forEach(([k, v]) => form.append(k, v));
      form.append("file", file); // must be last
      try {
        await send("POST", uploads[i].url, form, {
          signal,
          onProgress: (loaded) => {
            sent[i] = Math.min(loaded, file.size);
            onProgress?.(sent.reduce((a, b) => a + b, 0) / total);
          },
        });
        results[i] = { file, key: uploads[i].key };
      } catch (error) {
        if (error instanceof UploadCancelled) throw error;
        results[i] = { file, error: error.message };
      }
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  return results;
};

const wait = (ms, signal) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => { clearTimeout(timer); reject(new UploadCancelled()); }, { once: true });
  });

/*
  A video goes up in parts, 3 at a time, each retried. Pass resumeId to continue an interrupted upload:
  only the parts storage doesn't have are sent again.
*/
export const uploadVideo = async (file, { signal, onProgress, onStart, resumeId } = {}) => {
  let id = resumeId;
  let plan;
  if (id) {
    ({ upload: plan } = await adminApi.videoUpload(id));
  } else {
    const started = await adminApi.createVideo({ fileName: file.name, contentType: typeOf(file), size: file.size });
    id = started.video.id;
    plan = started.upload;
  }
  onStart?.(id);

  const sizeOf = (n) => Math.min(plan.partSize, file.size - (n - 1) * plan.partSize);
  const sent = new Map((plan.uploadedParts || []).map((n) => [n, sizeOf(n)]));
  const report = () => onProgress?.([...sent.values()].reduce((a, b) => a + b, 0) / file.size);
  report();

  const queue = [...plan.parts];
  const worker = async () => {
    for (let part = queue.shift(); part; part = queue.shift()) {
      const start = (part.partNumber - 1) * plan.partSize;
      const chunk = file.slice(start, start + sizeOf(part.partNumber));
      for (let attempt = 1; ; attempt += 1) {
        try {
          await send("PUT", part.url, chunk, { signal, onProgress: (loaded) => { sent.set(part.partNumber, loaded); report(); } });
          sent.set(part.partNumber, chunk.size);
          report();
          break;
        } catch (error) {
          sent.delete(part.partNumber);
          if (error instanceof UploadCancelled || attempt >= 4) {
            queue.length = 0; // stop the other workers taking more
            throw error;
          }
          await wait(attempt * 1500, signal);
        }
      }
    }
  };
  await Promise.all([worker(), worker(), worker()]);

  const { video } = await adminApi.completeVideo(id);
  return video;
};
