import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, DownloadSimple, FileText, Star, Trash, UploadSimple } from "@phosphor-icons/react";

import Alert from "../ui/Alert.jsx";
import Button from "../ui/Button.jsx";
import { fileProblem, fileSize, typeOf, uploadFiles, UploadCancelled } from "../lib/upload.js";
import { Label, Select, useEmpty } from "./fields.jsx";

/* Lets the editor know an upload is running, so it can't be saved or closed by accident. */
export const UploadTracker = createContext(() => () => {});
export const useTrackUpload = () => useContext(UploadTracker);

export const ProgressBar = ({ value, label }) => (
  <div>
    <div className="mb-1 flex justify-between text-sm font-bold"><span className="truncate pr-2">{label}</span><span>{Math.round(value * 100)}%</span></div>
    <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value * 100)} className="h-2.5 overflow-hidden rounded-full bg-surface-2">
      <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${value * 100}%` }} />
    </div>
  </div>
);

export function DropZone({ onFiles, accept, multiple, label, hint, disabled, empty }) {
  const input = useRef(null);
  const [over, setOver] = useState(false);
  const take = (list) => { const files = [...list]; if (files.length) onFiles(multiple ? files : files.slice(0, 1)); };

  return (
    <div
      onDragOver={(e) => { e.preventDefault(); if (!disabled) setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); if (!disabled) take(e.dataTransfer.files); }}
    >
      <button
        type="button" disabled={disabled} onClick={() => input.current.click()} data-empty={empty}
        className={`drop flex w-full flex-col items-center gap-1 rounded-xl border-2 border-dashed px-4 py-7 text-center transition-colors disabled:opacity-50 ${over ? "border-primary bg-sky-soft" : "border-field-line hover:border-primary hover:bg-surface-2"}`}
      >
        <span data-tone="accent" className="mb-1 grid h-11 w-11 place-items-center rounded-full"><UploadSimple size={22} weight="bold" aria-hidden="true" /></span>
        <span className="font-semibold">{label}</span>
        <span className="text-[13px] text-muted">{hint || "Click to choose, or drag a file here"}</span>
      </button>
      <input ref={input} type="file" hidden accept={accept} multiple={multiple} onChange={(e) => { take(e.target.files); e.target.value = ""; }} />
    </div>
  );
}

/* Uploads a set of files and hands back the ones that worked, as form assets. */
export const useUploader = (rules) => {
  const [progress, setProgress] = useState(null);
  const [problems, setProblems] = useState([]);
  const controller = useRef(null);
  const track = useTrackUpload();
  useEffect(() => () => controller.current?.abort(), []);

  const upload = useCallback(async (files, purposeOf, onAsset) => {
    const bad = [];
    const items = [];
    for (const file of files) {
      const purpose = purposeOf(file);
      const problem = fileProblem(file, rules?.[purpose]);
      if (problem) bad.push(problem);
      else items.push({ file, purpose });
    }
    setProblems(bad);
    if (!items.length) return;

    controller.current = new AbortController();
    const finish = track();
    setProgress({ value: 0, count: items.length });
    try {
      const results = await uploadFiles(items, {
        signal: controller.current.signal,
        onProgress: (value) => setProgress({ value, count: items.length }),
      });
      for (const { file, key, error } of results) {
        if (error) bad.push(`${file.name}: ${error}`);
        else onAsset({ key, fileName: file.name, alt: "", title: "", size: file.size, url: typeOf(file).startsWith("image/") ? URL.createObjectURL(file) : null });
      }
      setProblems([...bad]);
    } catch (error) {
      if (!(error instanceof UploadCancelled)) setProblems([...bad, error.message]);
    } finally {
      finish();
      setProgress(null);
    }
  }, [rules, track]);

  const view = (
    <>
      {progress && (
        <div className="flex items-end gap-3">
          <div className="min-w-0 flex-1"><ProgressBar value={progress.value} label={`Uploading ${progress.count} file${progress.count > 1 ? "s" : ""}`} /></div>
          <Button type="button" variant="ghost" size="sm" onClick={() => controller.current?.abort()}>Cancel</Button>
        </div>
      )}
      {problems.length > 0 && <Alert>{problems.map((p) => <span key={p} className="block break-all">{p}</span>)}</Alert>}
    </>
  );

  return { upload, busy: Boolean(progress), view };
};

export const IconButton = ({ label, Icon, ...props }) => (
  <button type="button" aria-label={label} title={label} className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-line bg-surface hover:bg-surface-2 disabled:opacity-40" {...props}>
    <Icon size={18} weight="bold" aria-hidden="true" />
  </button>
);

export const move = (list, from, to) => {
  const next = [...list];
  next.splice(to, 0, next.splice(from, 1)[0]);
  return next;
};

const accept = (rule) => rule?.contentTypes.join(",");

const Thumb = ({ asset, className = "" }) =>
  asset.url ? <img src={asset.url} alt={asset.alt || ""} className={`rounded-md bg-surface-2 object-contain ${className}`} loading="lazy" />
    : <span className={`grid place-items-center rounded-md bg-surface-2 p-2 text-center text-xs text-muted ${className}`}>{asset.fileName || "Image"}</span>;

const AltInput = ({ value, onChange, label }) => (
  <input className="field h-11 text-sm" aria-label={label} placeholder="Describe the picture (for screen readers)" maxLength={200} value={value} onChange={(e) => onChange(e.target.value)} />
);

/* What a picture shows. Shop pages pick pictures by this, never by their position. */
export const ROLE_OPTIONS = [["", "Choose what it shows"], ["cover", "Front cover"], ["inside", "Inside page"], ["lifestyle", "Lifestyle shot"], ["contents", "What is in the box"], ["back", "Back cover"]];

/* "This is a real photograph": printed books show only these in the shop. */
const PhotoCheck = ({ label, checked, onChange }) => (
  <label className="flex min-h-11 items-center gap-2 text-sm font-bold">
    <input type="checkbox" className="h-5 w-5" checked={Boolean(checked)} onChange={(e) => onChange(e.target.checked)} /> Real photo of the product
    <span className="sr-only"> ({label})</span>
  </label>
);

/* One image: cover or back cover. */
export function ImageSlot({ label, hint, value, onChange, rules, purpose = "cover", error, required }) {
  const { upload, busy, view } = useUploader(rules);
  const empty = useEmpty(Boolean(value), required);
  return (
    <div className="space-y-2">
      <Label as="p" empty={empty}>{label}</Label>
      {value && (
        <div className="flex gap-3">
          <Thumb asset={value} className="h-32 w-24 shrink-0" />
          <div className="min-w-0 flex-1 space-y-2">
            <AltInput label={`${label} description`} value={value.alt} onChange={(alt) => onChange((a) => ({ ...a, alt }))} />
            <PhotoCheck label={label} checked={value.photo} onChange={(photo) => onChange((a) => ({ ...a, photo }))} />
            <Button type="button" variant="outline" size="sm" onClick={() => onChange(null)}><Trash size={16} aria-hidden="true" /> Remove</Button>
          </div>
        </div>
      )}
      <DropZone empty={empty} disabled={busy} accept={accept(rules?.[purpose])} label={value ? `Replace ${label.toLowerCase()}` : `Upload ${label.toLowerCase()}`} hint={hint} onFiles={(files) => upload(files, () => purpose, onChange)} />
      {view}
      {error && <p className="text-sm font-bold text-danger">{error}</p>}
    </div>
  );
}

export function Gallery({ value, onChange, rules, max, onMakeCover }) {
  const { upload, busy, view } = useUploader(rules);
  const room = max - value.length;
  const empty = useEmpty(value.length > 0, false);
  return (
    <div className="space-y-3">
      <Label as="p" empty={empty}>Gallery photos</Label>
      {value.length > 0 && (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {value.map((image, i) => (
            <li key={image.key} className="space-y-2 rounded-lg border border-line p-2">
              <Thumb asset={image} className="h-36 w-full" />
              <AltInput label={`Image ${i + 1} description`} value={image.alt} onChange={(alt) => onChange((list) => list.map((a) => (a.key === image.key ? { ...a, alt } : a)))} />
              <Select hideLabel label={`What image ${i + 1} shows`} value={image.role || ""} options={ROLE_OPTIONS} onChange={(role) => onChange((list) => list.map((a) => (a.key === image.key ? { ...a, role } : a)))} />
              <PhotoCheck label={`image ${i + 1}`} checked={image.photo} onChange={(photo) => onChange((list) => list.map((a) => (a.key === image.key ? { ...a, photo } : a)))} />
              <div className="flex items-center justify-between">
                <span className="text-sm font-bold text-muted">#{i + 1}</span>
                <div className="flex gap-2">
                  {onMakeCover && <IconButton label={`Use image ${i + 1} as the cover`} Icon={Star} onClick={() => onMakeCover(i)} />}
                  <IconButton label={`Move image ${i + 1} earlier`} Icon={ArrowUp} disabled={i === 0} onClick={() => onChange((l) => move(l, i, i - 1))} />
                  <IconButton label={`Move image ${i + 1} later`} Icon={ArrowDown} disabled={i === value.length - 1} onClick={() => onChange((l) => move(l, i, i + 1))} />
                  <IconButton label={`Remove image ${i + 1}`} Icon={Trash} onClick={() => onChange((l) => l.filter((a) => a.key !== image.key))} />
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
      <DropZone
        empty={empty} multiple disabled={busy || room <= 0} accept={accept(rules?.gallery)}
        label={room > 0 ? "Add photos (choose or drop many)" : `The gallery is full (${max})`}
        hint={`${value.length} of ${max} used. JPG, PNG or WebP.`}
        onFiles={(files) => upload(files.slice(0, room), () => "gallery", (asset) => onChange((l) => [...l, asset].slice(0, max)))}
      />
      {view}
    </div>
  );
}

const FileRow = ({ file, children }) => (
  <div className="flex items-center gap-3">
    <FileText size={28} weight="duotone" className="shrink-0 text-primary" aria-hidden="true" />
    <div className="min-w-0 flex-1">
      <p className="truncate text-sm font-bold">{file.fileName || "File"}</p>
      {file.size > 0 && <p className="text-xs text-muted">{fileSize(file.size)}</p>}
    </div>
    {children}
  </div>
);

/* The free "look inside" PDF. */
export function PreviewSlot({ value, onChange, rules }) {
  const { upload, busy, view } = useUploader(rules);
  const empty = useEmpty(Boolean(value), false);
  return (
    <div className="space-y-2">
      <Label as="p" empty={empty}>Free sample (PDF)</Label>
      <p className="text-sm text-muted">Anyone can read this. Never upload the full book here.</p>
      {value && <FileRow file={value}><IconButton label="Remove sample" Icon={Trash} onClick={() => onChange(null)} /></FileRow>}
      <DropZone empty={empty} disabled={busy} accept={accept(rules?.preview)} label={value ? "Replace sample" : "Upload sample PDF"} onFiles={(files) => upload(files, () => "preview", onChange)} />
      {view}
    </div>
  );
}

/* The paid files buyers receive. */
export function DigitalFiles({ value, onChange, rules, max, error, onDownload, required }) {
  const { upload, busy, view } = useUploader(rules);
  const room = max - value.length;
  const empty = useEmpty(value.length > 0, required);
  return (
    <div className="space-y-3">
      <Label as="p" empty={empty}>Files the buyer gets <span className="font-normal text-muted">(private)</span></Label>
      <ul className="space-y-3">
        {value.map((file, i) => (
          <li key={file.key} className="space-y-2 rounded-lg border border-line p-3">
            <FileRow file={file}>
              {file.id && onDownload && <IconButton label={`Download ${file.fileName}`} Icon={DownloadSimple} onClick={() => onDownload(file.id)} />}
              <IconButton label={`Remove ${file.fileName}`} Icon={Trash} onClick={() => onChange((l) => l.filter((f) => f.key !== file.key))} />
            </FileRow>
            <input className="field h-11 text-sm" aria-label={`File ${i + 1} name shown to buyers`} placeholder="Name shown to buyers, e.g. Colour PDF" maxLength={120} value={file.title} onChange={(e) => onChange((l) => l.map((f) => (f.key === file.key ? { ...f, title: e.target.value } : f)))} />
          </li>
        ))}
      </ul>
      <DropZone
        empty={empty} multiple disabled={busy || room <= 0} label="Upload PDF, EPUB or audio"
        accept={[accept(rules?.ebook), accept(rules?.audio), ".epub"].filter(Boolean).join(",")}
        onFiles={(files) => upload(files.slice(0, room), (f) => (typeOf(f).startsWith("audio/") ? "audio" : "ebook"), (asset) => onChange((l) => [...l, asset].slice(0, max)))}
      />
      {view}
      {error && <p className="text-sm font-bold text-danger">{error}</p>}
    </div>
  );
}
