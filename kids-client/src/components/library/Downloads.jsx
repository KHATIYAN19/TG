/*
  Everything to download in one order: "Download all" as one ZIP, then each file under its book.
  Used on the downloads page and on order cards, so it looks and behaves the same everywhere.

  One download is started at a time: in Safari a second tap would cancel the first. After each one there
  is a plain link to the same file, in case the browser didn't start it by itself.
*/
import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { Link } from "react-router-dom";
import { BookOpen, CaretDown, CheckCircle, Copy, DownloadSimple, FileAudio, FilePdf, FileZip, Question, WarningCircle } from "@phosphor-icons/react";

import { deviceKind, downloadsPath, fileSize, inAppBrowser, startDownload } from "../../lib/download.js";
import Alert from "../ui/Alert.jsx";
import Button from "../ui/Button.jsx";

const HOLD_MS = 1500; // time for the browser to take over before the next tap counts
const ZIP_MAX_BYTES = 2 * 1024 ** 3; // the server's limit
const SHOWN = 2; // books shown before "show all", on order cards
/*
  One lock for the whole page, taken the instant a button is tapped. Every order card watches it, so every
  download button rests while one is starting: a tap is never silently ignored.
*/
let locked = false;
const watchers = new Set();
const setLocked = (value) => { locked = value; watchers.forEach((tell) => tell()); };
const watch = (tell) => { watchers.add(tell); return () => watchers.delete(tell); };

/* ---------------- opening in a real browser ---------------- */

export function InAppNotice({ orderId, orderKey }) {
  const [app] = useState(() => inAppBrowser());
  const [copied, setCopied] = useState(false);
  const [link] = useState(() => `${window.location.origin}${downloadsPath(orderId, orderKey)}`);
  if (!app) return null;
  const real = deviceKind() === "ios" ? "Safari" : "Chrome";
  const copy = () => navigator.clipboard?.writeText(link).then(() => setCopied(true), () => setCopied("failed"));
  return (
    <div role="note" className="space-y-2 rounded-2xl border-2 border-sun bg-sun-soft p-3 text-sm">
      <p className="flex gap-2 font-extrabold"><WarningCircle size={20} weight="fill" className="shrink-0" aria-hidden="true" /> Downloads may not work inside {app}.</p>
      <p>Open this page in {real}: use the <strong>⋯</strong> menu and choose “Open in browser”, or copy the link and paste it into {real}.</p>
      <Button type="button" variant="outline" size="sm" block className="!min-h-11 !bg-surface" onClick={copy}>
        <Copy size={18} weight="bold" aria-hidden="true" /> {copied === true ? "Link copied" : "Copy my link"}
      </Button>
      {copied === "failed" && <p className="select-all break-all rounded-xl bg-surface p-2">{link}</p>}
      {orderKey && <p className="text-muted">The link is private: it opens your files without logging in.</p>}
    </div>
  );
}

/* ---------------- where files go ---------------- */

const HELP = {
  ios: ["iPhone and iPad", [
    "Tap Download, then choose “Download” again if Safari asks.",
    "Open the Files app, then Downloads.",
    "A ZIP: tap it once, and a folder with your files appears beside it.",
    "To print: open a file, tap Share, then Print.",
  ]],
  android: ["Android phones and tablets", [
    "Tap Download. The progress shows in your notifications.",
    "Open the Files or Downloads app.",
    "A ZIP: tap it, then choose Extract.",
    "To print: open a file, tap the ⋮ menu, then Print.",
  ]],
  computer: ["Computer", [
    "Click Download. The file is saved in your Downloads folder.",
    "A ZIP: on a Mac double-click it; on Windows right-click and choose Extract All.",
    "To print: open a file and press Ctrl + P (⌘ + P on a Mac).",
  ]],
};

const Steps = ({ lines }) => <ol className="list-decimal space-y-1 pl-5">{lines.map((line) => <li key={line}>{line}</li>)}</ol>;

export function DownloadHelp({ open = false }) {
  const [mine] = useState(() => deviceKind());
  const others = Object.keys(HELP).filter((k) => k !== mine);
  return (
    <details open={open} className="group rounded-2xl border border-line bg-surface">
      <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 px-3 py-2 font-extrabold leading-snug [&::-webkit-details-marker]:hidden">
        <Question size={20} weight="duotone" className="shrink-0 text-primary" aria-hidden="true" />
        <span className="flex-1">Where do my files go? How to print</span>
        <CaretDown size={16} weight="bold" className="shrink-0 transition-transform group-open:rotate-180" aria-hidden="true" />
      </summary>
      <div className="space-y-3 border-t border-line p-3 text-sm">
        <div><p className="mb-1 font-extrabold">{HELP[mine][0]}</p><Steps lines={HELP[mine][1]} /></div>
        <p className="rounded-xl bg-surface-2 p-2.5">For the best print, use A4 paper and choose “Fit to page”.</p>
        {others.map((k) => (
          <details key={k}>
            <summary className="min-h-9 cursor-pointer py-1.5 font-bold text-primary">{HELP[k][0]}</summary>
            <Steps lines={HELP[k][1]} />
          </details>
        ))}
      </div>
    </details>
  );
}

/* ---------------- the files ---------------- */

/* Shown once a download has been asked for. The link is a real tap, which no browser blocks. */
function Started({ link }) {
  return (
    <p role="status" className="pop flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl bg-mint-soft px-3 py-2 text-sm font-bold text-success">
      <CheckCircle size={18} weight="fill" className="shrink-0" aria-hidden="true" />
      <span>Download started.</span>
      {link.url && <a href={link.url} className="inline-flex min-h-8 items-center underline">Didn't start? Tap here</a>}
    </p>
  );
}

function FileRow({ file, left, state, busy, locked, onDownload }) {
  const none = left === 0;
  const audio = file.contentType?.startsWith("audio/");
  const Icon = audio ? FileAudio : FilePdf;
  return (
    <li className="space-y-2 rounded-2xl border border-line bg-surface p-2.5 sm:p-3">
      <div className="flex items-center gap-2.5 sm:gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-grape-soft text-primary"><Icon size={22} weight="duotone" aria-hidden="true" /></span>
        <div className="min-w-0 flex-1">
          <p className="break-words font-bold leading-snug">{file.name}</p>
          <p className={`text-xs ${none ? "font-bold text-danger" : "text-muted"}`}>
            {audio ? "Audio" : file.contentType === "application/epub+zip" ? "EPUB" : "PDF"} · {fileSize(file.size)}
            {left !== null && (none ? " · No downloads left" : ` · ${left} download${left === 1 ? "" : "s"} left`)}
          </p>
        </div>
        {/* On the narrowest phones the button is the icon alone, so the file's name keeps its room. */}
        <Button type="button" size="sm" variant={state?.link ? "outline" : "buy"} className="!h-11 !min-w-11 shrink-0 !px-0 min-[400px]:!px-4" busy={busy} disabled={none || locked} onClick={onDownload} aria-label={`Download ${file.saveName || file.name}${state?.link ? " again" : ""}`}>
          {!busy && <DownloadSimple size={20} weight="bold" aria-hidden="true" />} <span className="hidden min-[400px]:inline">{state?.link ? "Again" : "Download"}</span>
        </Button>
      </div>
      {state?.link && <Started link={state.link} />}
      {state?.error && <Alert>{state.error}</Alert>}
    </li>
  );
}

const Cover = ({ cover }) => (
  <span className="grid h-14 w-11 shrink-0 place-items-center overflow-hidden rounded-xl bg-surface-2">
    {cover?.url
      ? <img src={cover.variants?.[0]?.url || cover.url} alt="" loading="lazy" className="h-full w-full object-cover" />
      : <BookOpen size={24} weight="duotone" className="text-muted" aria-hidden="true" />}
  </span>
);

/*
  groups     one per book: [{ id, title, slug, cover, files, note }]
  getLink    (fileId) -> { url, expiresIn, downloadsLeft }
  getZip     () -> { url, expiresIn, fileCount, size, skipped, left }
  titles     show each book's name and cover (not needed when the page already names the one book)
  compact    on an order card: only the first books until asked for the rest
  moreLink   on an order card: also offer the downloads page
*/
export default function Downloads({ groups, getLink, getZip, titles = true, compact = false, moreLink }) {
  const [left, setLeft] = useState({});
  const [busy, setBusy] = useState("");
  const resting = useSyncExternalStore(watch, () => locked);
  const [state, setState] = useState({}); // "all" or a file id -> { link } | { error }
  const [all, setAll] = useState(false);
  const timers = useRef([]);
  const listId = useId();
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  const later = (ms, work) => timers.current.push(setTimeout(work, ms));

  const files = groups.flatMap((g) => g.files);
  const leftOf = (file) => (file.id in left ? left[file.id] : file.downloadsLeft);
  const ready = files.filter((f) => leftOf(f) !== 0);
  const size = ready.reduce((total, f) => total + (f.size || 0), 0);
  const zip = getZip && ready.length > 1 && size <= ZIP_MAX_BYTES;

  const run = async (id, ask, remember) => {
    if (locked) return;
    setLocked(true);
    setBusy(id);
    setState((s) => ({ ...s, [id]: undefined }));
    try {
      const link = await ask();
      setLeft((now) => ({ ...now, ...remember(link) }));
      startDownload(link.url);
      setState((s) => ({ ...s, [id]: { link } }));
      // Not tied to this card, so closing it can't leave the lock behind.
      setTimeout(() => setLocked(false), HOLD_MS);
      // The link stops working after a while: then the button is the way again.
      later(Math.max(30, link.expiresIn - 15) * 1000, () => setState((s) => (s[id]?.link?.url === link.url ? { ...s, [id]: { link: { ...link, url: "" } } } : s)));
    } catch (e) {
      if (e.code === "DOWNLOAD_LIMIT" && id !== "all") setLeft((now) => ({ ...now, [id]: 0 }));
      setState((s) => ({ ...s, [id]: { error: e.message } }));
      setLocked(false);
    } finally {
      setBusy("");
    }
  };
  const one = (file) => run(file.id, () => getLink(file.id), (link) => ({ [file.id]: link.downloadsLeft }));
  const everything = () => run("all", getZip, (link) => link.left);

  const withFiles = groups.filter((g) => g.files.length || g.note);
  const shown = compact && !all && withFiles.length > SHOWN + 1 ? withFiles.slice(0, SHOWN) : withFiles;
  const hidden = withFiles.length - shown.length;
  if (!withFiles.length) return null;

  return (
    <div className="space-y-3">
      {zip && (
        <div className="space-y-2 rounded-2xl bg-grape-soft p-2.5 sm:p-3">
          <Button type="button" variant="buy" size="lg" block busy={busy === "all"} disabled={resting} onClick={everything}>
            {busy !== "all" && <FileZip size={24} weight="fill" aria-hidden="true" />} Download all {ready.length} files
          </Button>
          <p className="px-1 text-center text-xs">
            {busy === "all" ? "Getting your files ready…" : <>One ZIP file · {fileSize(size)}{size > 100 * 1048576 ? " · best on Wi-Fi" : ""}{ready.length < files.length ? ` · ${files.length - ready.length} with no downloads left` : ""}</>}
          </p>
          {state.all?.link && <Started link={state.all.link} />}
          {state.all?.link?.skipped > 0 && <p className="text-center text-xs font-bold">{state.all.link.skipped} file{state.all.link.skipped === 1 ? " was" : "s were"} left out: no downloads left.</p>}
          {state.all?.error && <Alert>{state.all.error}</Alert>}
        </div>
      )}

      <ul id={listId} className="space-y-4">
        {shown.map((group) => (
          <li key={group.id} className="space-y-2">
            {titles && (
              <div className="flex items-center gap-3">
                <Cover cover={group.cover} />
                <p className="min-w-0 flex-1 break-words font-extrabold leading-snug">
                  {group.slug ? <Link to={`/books/${group.slug}`} className="hover:text-primary">{group.title}</Link> : group.title}
                  {group.files.length > 1 && <span className="block text-xs font-semibold text-muted">{group.files.length} files</span>}
                </p>
              </div>
            )}
            {group.note}
            {group.files.length > 0 && (
              <ul className="space-y-2">
                {group.files.map((file) => (
                  <FileRow key={file.id} file={file} left={leftOf(file)} state={state[file.id]} busy={busy === file.id} locked={resting} onDownload={() => one(file)} />
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
      {(hidden > 0 || (all && compact)) && (
        <Button type="button" variant="ghost" size="sm" block className="!min-h-11" aria-expanded={all} aria-controls={listId} onClick={() => setAll((a) => !a)}>
          {all ? "Show fewer books" : `Show ${hidden} more book${hidden === 1 ? "" : "s"}`}
          <CaretDown size={14} weight="bold" className={all ? "rotate-180" : ""} aria-hidden="true" />
        </Button>
      )}
      {moreLink && files.length > 0 && <p className="text-center text-sm"><Link to={moreLink} className="link inline-flex min-h-9 items-center">Download help and printing tips</Link></p>}
    </div>
  );
}
