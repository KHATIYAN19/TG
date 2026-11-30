import { useEffect, useRef, useState } from "react";
import toast from "react-hot-toast";
import { ArrowDown, ArrowUp, FilmStrip, Play, Trash } from "@phosphor-icons/react";

import Alert from "../ui/Alert.jsx";
import Button from "../ui/Button.jsx";
import { Spinner } from "../ui/index.jsx";
import { toastError } from "../../lib/notify.js";
import { adminApi } from "../lib/api.js";
import { fileProblem, fileSize, uploadVideo, UploadCancelled } from "../lib/upload.js";
import { StatusPill } from "./Badges.jsx";
import { ErrorNote } from "./dialogs.jsx";
import Modal from "../ui/Modal.jsx";
import { DropZone, IconButton, move, ProgressBar, useTrackUpload } from "./uploads.jsx";
import { Label, useEmpty } from "./fields.jsx";
import VideoPlayer from "../../components/media/VideoPlayer.jsx";

const POLL_MS = 6000;
const PENDING = ["queued", "processing"];
const length = (s) => (s ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}` : "");

function Library({ attached, room, onPick, onClose }) {
  const [state, setState] = useState({ loading: true });
  const load = () => adminApi.videos({ limit: 100 }).then((r) => setState({ videos: r.videos }), (error) => setState({ error }));
  useEffect(() => { load(); }, []);

  const remove = async (video) => {
    if (!window.confirm(`Delete "${video.title || video.fileName}" for good?`)) return;
    try { await adminApi.deleteVideo(video.id); toast.success("Video deleted."); await load(); }
    catch (error) { toastError(error); setState((s) => ({ ...s, error })); }
  };

  return (
    <Modal title="Video library" onClose={onClose} wide>
      {state.loading && <Spinner />}
      {state.error && <ErrorNote error={state.error} />}
      {state.videos?.length === 0 && <p className="text-muted">No videos yet.</p>}
      <ul className="space-y-3">
        {state.videos?.map((v) => (
          <li key={v.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-line p-3">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-bold">{v.title || v.fileName}</p>
              <p className="text-xs text-muted">{fileSize(v.size)} {length(v.duration)}</p>
            </div>
            <StatusPill status={v.status} />
            {attached.includes(v.id) ? <span className="text-sm text-muted">Added</span> : (
              <>
                <Button type="button" size="sm" disabled={v.status === "uploading" || room <= 0} onClick={() => onPick(v)}>Add</Button>
                <IconButton label={`Delete ${v.fileName} from library`} Icon={Trash} onClick={() => remove(v)} />
              </>
            )}
          </li>
        ))}
      </ul>
    </Modal>
  );
}

/*
  value    = [{ id, title }] in the form (order = order in the shop)
  details  = { id: video } with status, progress, poster, hlsUrl
*/
export default function VideoManager({ value, onChange, details, setDetails, rules, max, onSettled, error }) {
  const [uploads, setUploads] = useState([]); // running or interrupted: { local, file, progress, id, error }
  const [problems, setProblems] = useState("");
  const [playing, setPlaying] = useState(null);
  const [library, setLibrary] = useState(false);
  const controllers = useRef(new Map());
  const track = useTrackUpload();
  const room = max - value.length - uploads.length;
  const empty = useEmpty(value.length + uploads.length > 0, false);

  useEffect(() => () => controllers.current.forEach((c) => c.abort()), []);

  /* One request covers every video still converting, which keeps well inside the API's rate limit. */
  const waiting = value.filter((v) => PENDING.includes(details[v.id]?.status)).map((v) => v.id).join();
  useEffect(() => {
    if (!waiting) return undefined;
    const ids = waiting.split(",");
    let stopped = false;
    const timer = setInterval(async () => {
      try {
        const { videos } = await adminApi.videos({ limit: 100 });
        const found = videos.filter((v) => ids.includes(v.id));
        for (const id of ids) if (!found.some((v) => v.id === id)) found.push((await adminApi.video(id)).video);
        if (stopped) return;
        setDetails((d) => ({ ...d, ...Object.fromEntries(found.map((v) => [v.id, v])) }));
        if (found.some((v) => !PENDING.includes(v.status))) onSettled?.();
      } catch { /* try again on the next tick */ }
    }, POLL_MS);
    return () => { stopped = true; clearInterval(timer); };
  }, [waiting, setDetails, onSettled]);

  const patch = (local, fields) => setUploads((list) => list.map((u) => (u.local === local ? { ...u, ...fields } : u)));
  const drop = (local) => setUploads((list) => list.filter((u) => u.local !== local));

  const start = async (item) => {
    const controller = new AbortController();
    controllers.current.set(item.local, controller);
    const finish = track();
    let id = item.id;
    patch(item.local, { error: "", running: true });
    try {
      const video = await uploadVideo(item.file, {
        resumeId: item.id,
        signal: controller.signal,
        onStart: (videoId) => { id = videoId; patch(item.local, { id: videoId }); },
        onProgress: (progress) => patch(item.local, { progress }),
      });
      setDetails((d) => ({ ...d, [video.id]: video }));
      onChange((list) => [...list, { id: video.id, title: "" }]);
      drop(item.local);
    } catch (e) {
      if (e instanceof UploadCancelled) {
        drop(item.local);
        if (id) adminApi.deleteVideo(id).catch(() => {});
      } else {
        patch(item.local, { error: e.message, running: false });
      }
    } finally {
      finish();
    }
  };

  const choose = (files) => {
    const bad = [];
    for (const file of files.slice(0, Math.max(0, room))) {
      const problem = fileProblem(file, rules);
      if (problem) { bad.push(problem); continue; }
      const item = { local: `${file.name}-${file.size}-${Math.random()}`, file, progress: 0, running: true };
      setUploads((list) => [...list, item]);
      start(item);
    }
    setProblems(bad.join(" "));
  };

  const discard = (item) => {
    if (item.running) controllers.current.get(item.local)?.abort();
    else { drop(item.local); if (item.id) adminApi.deleteVideo(item.id).catch(() => {}); }
  };

  const retry = async (id) => {
    try {
      const { video } = await adminApi.retryVideo(id);
      setDetails((d) => ({ ...d, [id]: video }));
    } catch (e) { setProblems(e.message); }
  };

  return (
    <div className="space-y-3">
      <Label as="p" empty={empty}>Videos</Label>
      <ul className="space-y-3">
        {value.map((entry, i) => {
          const video = details[entry.id];
          return (
            <li key={entry.id} className="space-y-3 rounded-lg border border-line p-3">
              <div className="flex items-center gap-3">
                <span className="grid h-14 w-20 shrink-0 place-items-center overflow-hidden rounded-md bg-surface-2">
                  {video?.poster?.url ? <img src={video.poster.url} alt="" className="h-full w-full object-cover" /> : <FilmStrip size={24} weight="duotone" aria-hidden="true" />}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold">{video?.fileName || "Video"}</p>
                  <p className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-muted">
                    {video && <StatusPill status={video.status} />}
                    {length(video?.duration)} {video?.qualities?.join(" · ")}
                  </p>
                </div>
              </div>
              {PENDING.includes(video?.status) && <ProgressBar value={(video.progress || 0) / 100} label={video.status === "queued" ? "Waiting to be prepared" : "Preparing video"} />}
              {video?.status === "failed" && (
                <Alert>{video.error} <button type="button" onClick={() => retry(entry.id)} className="underline">Retry</button></Alert>
              )}
              {playing === entry.id && video?.hlsUrl && <VideoPlayer hlsUrl={video.hlsUrl} poster={video.poster?.url} />}
              <input className="field h-11 text-sm" aria-label={`Video ${i + 1} title`} placeholder="Title, e.g. Look inside" maxLength={120} value={entry.title} onChange={(e) => onChange((l) => l.map((v) => (v.id === entry.id ? { ...v, title: e.target.value } : v)))} />
              <div className="flex flex-wrap justify-end gap-2">
                {video?.hlsUrl && (
                  <Button type="button" variant="outline" size="sm" className="mr-auto" onClick={() => setPlaying(playing === entry.id ? null : entry.id)}>
                    <Play size={16} weight="fill" aria-hidden="true" /> {playing === entry.id ? "Close player" : "Watch"}
                  </Button>
                )}
                <IconButton label={`Move video ${i + 1} earlier`} Icon={ArrowUp} disabled={i === 0} onClick={() => onChange((l) => move(l, i, i - 1))} />
                <IconButton label={`Move video ${i + 1} later`} Icon={ArrowDown} disabled={i === value.length - 1} onClick={() => onChange((l) => move(l, i, i + 1))} />
                <IconButton label={`Remove video ${i + 1}`} Icon={Trash} onClick={() => onChange((l) => l.filter((v) => v.id !== entry.id))} />
              </div>
            </li>
          );
        })}
        {uploads.map((u) => (
          <li key={u.local} className="space-y-2 rounded-lg border border-line p-3">
            <ProgressBar value={u.progress} label={u.file.name} />
            {u.error && <Alert>{u.error}</Alert>}
            <div className="flex justify-end gap-2">
              {!u.running && <Button type="button" size="sm" onClick={() => start(u)}>Resume upload</Button>}
              <Button type="button" variant="outline" size="sm" onClick={() => discard(u)}>Cancel</Button>
            </div>
          </li>
        ))}
      </ul>

      <DropZone
        empty={empty} multiple disabled={room <= 0} accept={rules?.contentTypes.join(",")}
        label={room > 0 ? "Upload videos" : `Up to ${max} videos per book`}
        hint={rules ? `MP4, MOV or WebM, up to ${fileSize(rules.maxBytes)} and ${Math.round(rules.maxSeconds / 60)} minutes. Keep this page open while uploading.` : undefined}
        onFiles={choose}
      />
      <Button type="button" variant="ghost" size="sm" onClick={() => setLibrary(true)}>Choose from video library</Button>
      {problems && <Alert>{problems}</Alert>}
      {error && <p className="text-sm font-bold text-danger">{error}</p>}
      {library && (
        <Library
          attached={value.map((v) => v.id)} room={room} onClose={() => setLibrary(false)}
          onPick={(video) => { setDetails((d) => ({ ...d, [video.id]: video })); onChange((l) => [...l, { id: video.id, title: "" }]); }}
        />
      )}
    </div>
  );
}
