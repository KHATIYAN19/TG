import { useCallback, useEffect, useRef, useState } from "react";
import toast from "react-hot-toast";
import { ArrowDown, ArrowUp, Check, GripVertical, Pencil, Trash2, Upload, X } from "lucide-react";

import { caseFilesAdminHttp as api, errMsg } from "../arena/api";
import { Badge, Button, Card, EmptyState, Field, Spinner, Toggle, inputClass } from "../arena/ui";
import { LoadError, useConfirm } from "./caseAdmin/ui.jsx";

const TONE = { ready: "emerald", processing: "amber", failed: "rose" };
const LABEL = { ready: "Ready", processing: "Processing…", failed: "Failed" };

/* The videos in the row on /cases: upload a video and a cover; the server turns it into a fast, adaptive stream. */
export default function AdminCaseVideos() {
  const [videos, setVideos] = useState(null);
  const [error, setError] = useState("");
  const [title, setTitle] = useState("");
  const [video, setVideo] = useState(null);
  const [cover, setCover] = useState(null);
  const [progress, setProgress] = useState(null); // null = idle, 0-100 = sending
  const fileRef = useRef(null);
  const coverRef = useRef(null);
  const [editing, setEditing] = useState(""); // id being renamed
  const [draft, setDraft] = useState("");
  const [dragId, setDragId] = useState("");
  const ask = useConfirm();

  const load = useCallback(() => api.get("/videos").then(({ data }) => { setVideos(data.data); setError(""); }).catch((e) => setError(errMsg(e))), []);
  useEffect(() => { load(); }, [load]);
  // while one is being processed, look again every few seconds
  useEffect(() => {
    if (!videos?.some((v) => v.status === "processing")) return;
    const t = setInterval(load, 4000);
    return () => clearInterval(t);
  }, [videos, load]);

  const upload = async (e) => {
    e.preventDefault();
    if (!video || !title.trim()) return toast.error("Add a title and choose a video.");
    const form = new FormData();
    form.append("title", title.trim());
    form.append("video", video);
    if (cover) form.append("cover", cover);
    setProgress(0);
    try {
      await api.post("/videos", form, { timeout: 0, onUploadProgress: (p) => setProgress(p.total ? Math.round((p.loaded / p.total) * 100) : 0) });
      toast.success("Uploaded. It is being prepared and will appear on /cases when ready.");
      setTitle(""); setVideo(null); setCover(null);
      if (fileRef.current) fileRef.current.value = "";
      if (coverRef.current) coverRef.current.value = "";
      load();
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setProgress(null);
    }
  };

  const patch = (id, body) => api.put(`/videos/${id}`, body).then(load).catch((e) => toast.error(errMsg(e)));
  /* Saves a new order at once, and puts the old one back if the server says no. */
  const reorder = async (next) => {
    const before = videos;
    setVideos(next);
    try {
      await api.put("/videos/reorder", { ids: next.map((v) => v.id) });
    } catch (e) {
      setVideos(before);
      toast.error(errMsg(e));
    }
  };
  const move = (i, dir) => {
    if (!videos[i + dir]) return;
    const next = [...videos];
    [next[i], next[i + dir]] = [next[i + dir], next[i]];
    reorder(next);
  };
  const drop = (targetId) => {
    if (!dragId || dragId === targetId) return setDragId("");
    const from = videos.findIndex((v) => v.id === dragId);
    const to = videos.findIndex((v) => v.id === targetId);
    const next = [...videos];
    next.splice(to, 0, next.splice(from, 1)[0]);
    setDragId("");
    reorder(next);
  };
  const saveTitle = async (v) => {
    const t = draft.trim();
    setEditing("");
    if (t && t !== v.title) await patch(v.id, { title: t });
  };
  const remove = async (v) => {
    if (!(await ask({ title: "Delete this video?", danger: true, confirmLabel: "Delete", body: <p>"{v.title}" will disappear from /cases and its files will be removed.</p> }))) return;
    api.delete(`/videos/${v.id}`).then(load).catch((e) => toast.error(errMsg(e)));
  };

  return (
    <div className="space-y-5">
      {ask.dialog}
      <Card className="p-5">
        <h2 className="text-base font-semibold">Add a video</h2>
        <p className="mt-1 text-sm text-stone-500">Up to 500 MB. Vertical (9:16) videos look best. The cover is optional; without one, a frame from the video is used.</p>
        <form onSubmit={upload} className="mt-4 grid gap-4 sm:grid-cols-2">
          <Field label="Title" htmlFor="v-title">
            <input id="v-title" className={inputClass()} value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Inside The Last Sangeet" />
          </Field>
          <Field label="Video file" htmlFor="v-file">
            <input id="v-file" ref={fileRef} type="file" accept="video/*" className={inputClass()} onChange={(e) => setVideo(e.target.files?.[0] || null)} />
          </Field>
          <Field label="Cover picture (JPEG, PNG or WebP)" htmlFor="v-cover">
            <input id="v-cover" ref={coverRef} type="file" accept="image/jpeg,image/png,image/webp" className={inputClass()} onChange={(e) => setCover(e.target.files?.[0] || null)} />
          </Field>
          <div className="flex items-end">
            <Button type="submit" loading={progress !== null}>
              <Upload size={16} /> {progress !== null ? `Uploading ${progress}%` : "Upload"}
            </Button>
          </div>
        </form>
      </Card>

      {error ? <LoadError message={error} retry={load} /> : !videos ? (
        <div className="flex justify-center p-8"><Spinner /></div>
      ) : !videos.length ? (
        <EmptyState title="No videos yet">Upload one above and it will show in a scrollable row on /cases.</EmptyState>
      ) : (
        <ul className="space-y-3">
          {videos.map((v, i) => (
            <li key={v.id} draggable={editing !== v.id} onDragStart={() => setDragId(v.id)} onDragOver={(e) => e.preventDefault()} onDrop={() => drop(v.id)} onDragEnd={() => setDragId("")} className={dragId === v.id ? "opacity-50" : ""}>
              <Card className="flex flex-wrap items-center gap-4 p-3">
                <GripVertical size={18} className="hidden shrink-0 cursor-grab text-stone-400 sm:block" aria-hidden />
                <div className="h-24 w-14 shrink-0 overflow-hidden rounded-lg bg-stone-200">
                  {v.coverUrl && <img src={v.coverUrl} alt="" className="h-full w-full object-cover" />}
                </div>
                <div className="min-w-0 flex-1">
                  {editing === v.id ? (
                    <div className="flex items-center gap-1">
                      <input autoFocus className={inputClass()} value={draft} maxLength={120} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") saveTitle(v); if (e.key === "Escape") setEditing(""); }} aria-label="Video title" />
                      <Button variant="ghost" size="sm" onClick={() => saveTitle(v)} aria-label="Save title"><Check size={16} /></Button>
                      <Button variant="ghost" size="sm" onClick={() => setEditing("")} aria-label="Cancel"><X size={16} /></Button>
                    </div>
                  ) : (
                    <p className="flex items-center gap-1 font-medium">
                      <span className="truncate">{v.title}</span>
                      <button type="button" className="shrink-0 rounded p-1 text-stone-400 hover:text-stone-700" onClick={() => { setEditing(v.id); setDraft(v.title); }} aria-label="Rename"><Pencil size={14} /></button>
                    </p>
                  )}
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-stone-500">
                    <Badge tone={TONE[v.status]}>{LABEL[v.status]}</Badge>
                    {v.durationSec > 0 && <span>{Math.round(v.durationSec)}s</span>}
                    {v.status === "failed" && <span className="text-red-700">{v.error}</span>}
                  </div>
                </div>
                <Toggle checked={v.published} onChange={(on) => patch(v.id, { published: on })} label={v.published ? "Shown on /cases" : "Hidden"} />
                <div className="flex items-center gap-1">
                  <Button variant="ghost" size="sm" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move earlier"><ArrowUp size={16} /></Button>
                  <Button variant="ghost" size="sm" disabled={i === videos.length - 1} onClick={() => move(i, 1)} aria-label="Move later"><ArrowDown size={16} /></Button>
                  <Button variant="ghost" size="sm" onClick={() => remove(v)} aria-label="Delete"><Trash2 size={16} /></Button>
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
