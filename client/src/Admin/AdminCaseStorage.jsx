import { useCallback, useEffect, useRef, useState } from "react";
import toast from "react-hot-toast";
import { ArrowRight, CheckCircle2, CloudUpload, FileText, Image as ImageIcon, Play, RotateCcw, Square, Trash2, XCircle } from "lucide-react";

import { caseFilesAdminHttp as api, errMsg } from "../arena/api";
import { Badge, Button, Card, Field, Spinner, cx, inputClass } from "../arena/ui";
import { Check, LoadError, MUTED, plural, useConfirm, when } from "./caseAdmin/ui.jsx";

const NAMES = { aws: "Amazon S3", gcs: "Google Cloud Storage", cloudinary: "Cloudinary" };
const mb = (bytes) => (bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);
const STATE_TONE = { planned: "slate", running: "amber", done: "emerald", failed: "rose", cancelled: "slate", rolled_back: "slate" };
const STATE_NAME = { planned: "Ready to start", running: "Moving…", done: "Finished", failed: "Finished with errors", cancelled: "Stopped", rolled_back: "Undone" };
const ITEM_TONE = { todo: "slate", done: "emerald", failed: "rose", skipped: "slate", undone: "slate" };

/* ------------------------------------------------------------------ where files go and where they are */
function Choice({ data, reload }) {
  const [busy, setBusy] = useState("");
  const pick = async (provider) => {
    setBusy(provider);
    try {
      await api.put("/storage", { provider });
      toast.success(`New uploads now go to ${NAMES[provider]}`);
      await reload();
    } catch (e) {
      toast.error(errMsg(e), { duration: 9000 });
    }
    setBusy("");
  };
  const test = async (provider) => {
    setBusy(`test-${provider}`);
    try {
      await api.post("/storage/check", { provider });
      toast.success(`${NAMES[provider]} accepted, found and removed a test file`);
    } catch (e) {
      toast.error(errMsg(e), { duration: 9000 });
    }
    setBusy("");
  };

  return (
    <div className="space-y-4">
      <Card className="p-4 text-sm text-stone-800">
        {data.chosen ? (
          <>New PDFs and pictures go to <b>{NAMES[data.chosen]}</b>.</>
        ) : (
          <>You haven&apos;t chosen yet: new PDFs go to <b>{NAMES[data.pdfsGoTo]}</b> and new pictures to <b>{NAMES[data.picturesGoTo]}</b>, as before.</>
        )}{" "}
        Files already uploaded stay where they are and keep working: choosing a storage only decides where the <i>next</i> upload goes. To move the existing ones, use the move tool below.
      </Card>
      <div className="grid gap-4 sm:grid-cols-3">
        {data.options.map((o) => {
          const have = data.census.counts[o.id];
          const active = data.chosen === o.id;
          return (
            <Card key={o.id} className={cx("space-y-3 p-5", active && "ring-2 ring-teal-700")}>
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-semibold text-stone-900">{NAMES[o.id]}</h3>
                {active ? <Badge tone="emerald">New uploads</Badge> : o.configured ? <Badge tone="slate">Ready</Badge> : <Badge tone="rose">Not set up</Badge>}
              </div>
              <p className="text-sm text-stone-700">
                <b>{have.pdf}</b> {have.pdf === 1 ? "PDF" : "PDFs"} · <b>{have.image}</b> {have.image === 1 ? "picture" : "pictures"} stored here now
              </p>
              {o.configured ? (
                <p className={cx("text-xs", MUTED)}>{o.bucket ? `Bucket: ${o.bucket}` : "Keys found on the server."}</p>
              ) : (
                <p className="rounded-lg bg-rose-50 p-2 text-xs text-rose-700">Missing on the server: {o.missing.join(", ")}</p>
              )}
              <div className="flex flex-wrap gap-2">
                <Button size="sm" disabled={!o.configured || active} loading={busy === o.id} onClick={() => pick(o.id)}>Use for new uploads</Button>
                <Button size="sm" variant="outline" disabled={!o.configured} loading={busy === `test-${o.id}`} onClick={() => test(o.id)}>Test</Button>
              </div>
            </Card>
          );
        })}
      </div>
      {(data.census.externalImages > 0 || data.census.linkedFiles > 0) && (
        <p className={cx("text-xs", MUTED)}>
          Not counted above, and never moved: {data.census.linkedFiles > 0 && plural(data.census.linkedFiles, "file linked from another website")}
          {data.census.linkedFiles > 0 && data.census.externalImages > 0 && " and "}
          {data.census.externalImages > 0 && plural(data.census.externalImages, "picture linked from another website")}.
        </p>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ one move, with its files */
function MoveDetail({ id, onChanged }) {
  const [job, setJob] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const changed = useRef(onChanged);
  changed.current = onChanged; // the parent makes a new function every render: the timer must not restart because of it
  const ask = useConfirm();

  const load = useCallback(async () => {
    try {
      const { data } = await api.get(`/storage/moves/${id}`);
      setJob(data.data);
      setError("");
      return data.data;
    } catch (e) {
      setError(errMsg(e));
      return null;
    }
  }, [id]);

  useEffect(() => { load(); }, [load]);

  // While it runs, look again every few seconds. (Looking also keeps a busy server awake.)
  const state = job?.state;
  const before = useRef(state);
  useEffect(() => {
    if (before.current === "running" && state && state !== "running") changed.current?.(); // it just finished: refresh the totals above
    before.current = state;
    if (state !== "running") return undefined;
    const every = setInterval(load, 2500);
    return () => clearInterval(every);
  }, [state, load]);

  if (error) return <LoadError message={error} retry={load} />;
  if (!job) return <Spinner />;

  const act = async (name, path, success) => {
    setBusy(name);
    try {
      const { data } = await api.post(`/storage/moves/${id}/${path}`);
      setJob(data.data);
      toast.success(typeof success === "function" ? success(data.data) : success, { duration: 6000 });
      changed.current?.();
    } catch (e) {
      toast.error(errMsg(e), { duration: 9000 });
    }
    setBusy("");
  };

  const start = async () => {
    const yes = await ask({
      title: `Move ${plural(job.total, "file")} to ${NAMES[job.to]}?`,
      confirmLabel: "Start moving",
      body: (
        <>
          <p>Each file is copied, checked to be the same size, and only then do the cases start using the new copy.</p>
          {job.deleteSource ? <p className="font-medium text-rose-700">The old copies will be deleted afterwards. A server still running older code will not find them.</p> : <p>The old copies are kept, so nothing can be lost and the move can be undone.</p>}
        </>
      ),
    });
    if (yes) act("start", "start", "The move has started");
  };
  const stop = () => act("stop", "stop", "Stopped. Files already moved stay moved.");
  const undo = async () => {
    const yes = await ask({
      title: "Undo this move?",
      confirmLabel: "Undo the move",
      body: <p>Every file this move changed goes back to where it was, and pictures get their old addresses back.</p>,
    });
    if (yes) act("undo", "undo", (j) => (j.state === "rolled_back" ? "Everything is back where it was" : `Undone, except: ${j.note}`));
  };
  const discard = async () => {
    try {
      await api.delete(`/storage/moves/${id}`);
      changed.current?.(true);
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  const percent = job.total ? Math.round(((job.done + job.undone) / job.total) * 100) : 0;
  const canStart = ["planned", "failed", "cancelled"].includes(job.state) && job.todo + job.failed > 0;

  return (
    <div className="space-y-3">
      {ask.dialog}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-stone-900">
          {job.from === "any" ? "Everything" : NAMES[job.from]} <ArrowRight className="h-4 w-4 text-stone-400" aria-hidden /> {NAMES[job.to]}
          <Badge tone={STATE_TONE[job.state]}>{STATE_NAME[job.state]}</Badge>
        </div>
        <div className="flex flex-wrap gap-2">
          {canStart && <Button size="sm" loading={busy === "start"} onClick={start}><Play className="h-4 w-4" aria-hidden /> {job.state === "planned" ? "Start" : "Continue"}</Button>}
          {job.state === "running" && <Button size="sm" variant="outline" loading={busy === "stop"} onClick={stop}><Square className="h-4 w-4" aria-hidden /> Stop</Button>}
          {job.done > 0 && job.state !== "running" && job.state !== "rolled_back" && <Button size="sm" variant="outline" loading={busy === "undo"} onClick={undo}><RotateCcw className="h-4 w-4" aria-hidden /> Undo</Button>}
          {job.state !== "running" && <Button size="sm" variant="ghost" className="!text-stone-500" onClick={discard}><Trash2 className="h-4 w-4" aria-hidden /> Remove from list</Button>}
        </div>
      </div>

      <div>
        <div className="h-2 overflow-hidden rounded-full bg-stone-200" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
          <div className={cx("h-full transition-all", job.failed ? "bg-rose-500" : "bg-teal-700")} style={{ width: `${percent}%` }} />
        </div>
        <p className={cx("mt-1 text-xs", MUTED)}>
          {job.done} of {job.total} moved{job.failed ? ` · ${job.failed} failed` : ""}{job.undone ? ` · ${job.undone} undone` : ""} · {mb(job.bytes)} · {plural(job.caseCount, "case")}
          {job.deleteSource ? " · old copies are deleted" : " · old copies are kept"}
        </p>
      </div>
      {job.note && <p className="rounded-xl bg-amber-50 p-3 text-xs text-amber-900">{job.note}</p>}
      {job.total === 0 && <p className="rounded-xl bg-emerald-50 p-3 text-sm font-medium text-emerald-800">Nothing needs moving: everything chosen is already there.</p>}

      {job.items.length > 0 && (
        <ul className="max-h-80 divide-y divide-stone-100 overflow-y-auto rounded-xl border border-stone-200 bg-white">
          {job.items.map((i) => (
            <li key={i.id} className="flex flex-wrap items-start justify-between gap-2 px-3 py-2 text-sm">
              <div className="min-w-0">
                <p className="flex items-center gap-1.5 font-medium text-stone-900">
                  {i.asset === "pdf" ? <FileText className="h-4 w-4 text-stone-400" aria-hidden /> : <ImageIcon className="h-4 w-4 text-stone-400" aria-hidden />}
                  {i.caseTitle} · {i.label}
                </p>
                <p className={cx("text-xs", MUTED)}>{NAMES[i.from]} → {NAMES[i.to]}{i.bytes ? ` · ${mb(i.bytes)}` : ""}</p>
                {i.error && <p className="mt-0.5 text-xs font-medium text-rose-700">{i.error}</p>}
              </div>
              <Badge tone={ITEM_TONE[i.state]}>{i.state === "todo" ? "waiting" : i.state}</Badge>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ the move tool */
function Mover({ data, reload }) {
  const ready = data.options.filter((o) => o.configured);
  const [from, setFrom] = useState("any");
  const [to, setTo] = useState(ready.find((o) => o.id !== data.chosen)?.id || ready[0]?.id || "");
  const [scope, setScope] = useState("all");
  const [picked, setPicked] = useState([]);
  const [deleteSource, setDeleteSource] = useState(false);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(data.jobs.find((j) => j.state === "running")?.id || "");
  const ask = useConfirm();

  const plan = async () => {
    if (deleteSource) {
      const yes = await ask({
        title: "Delete the old copies after moving?",
        danger: true,
        confirmLabel: "Yes, delete them afterwards",
        typeToConfirm: "DELETE",
        body: <p>Once a file is verified in its new place, the old one is removed. A server still running older code, and an undo, can no longer use it. Leave this off unless you are sure.</p>,
      });
      if (!yes) return;
    }
    setBusy(true);
    try {
      const { data: r } = await api.post("/storage/moves/plan", { from, to, caseIds: scope === "all" ? [] : picked, deleteSource });
      setOpen(r.data.id);
      await reload();
      toast.success(r.data.total ? `${plural(r.data.total, "file")} to move. Check the list, then press Start.` : "Nothing needs moving.");
    } catch (e) {
      toast.error(errMsg(e), { duration: 9000 });
    }
    setBusy(false);
  };

  const same = from === to;

  return (
    <div className="space-y-4">
      {ask.dialog}
      <Card className="space-y-4 p-5">
        <div>
          <h3 className="text-base font-semibold text-stone-900">Move files to another storage</h3>
          <p className={cx("text-sm", MUTED)}>Copies PDFs and pictures to the other storage, checks every copy, then changes the cases to use it. Downloads, emails and pictures follow automatically. You see the list first and nothing moves until you press Start.</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Move files that are in" htmlFor="mv-from">
            <select id="mv-from" className={inputClass(false)} value={from} onChange={(e) => setFrom(e.target.value)}>
              <option value="any">Anywhere else than the destination</option>
              {data.options.map((o) => <option key={o.id} value={o.id}>{NAMES[o.id]}{o.configured ? "" : " (not set up)"}</option>)}
            </select>
          </Field>
          <Field label="Move them to" htmlFor="mv-to">
            <select id="mv-to" className={inputClass(false)} value={to} onChange={(e) => setTo(e.target.value)}>
              {ready.map((o) => <option key={o.id} value={o.id}>{NAMES[o.id]}</option>)}
            </select>
          </Field>
        </div>
        <div className="flex flex-wrap gap-4 text-sm">
          {[["all", "Every case"], ["some", "Only some cases"]].map(([v, label]) => (
            <label key={v} className="inline-flex cursor-pointer items-center gap-2 font-medium text-stone-800">
              <input type="radio" name="mv-scope" className="accent-teal-700" checked={scope === v} onChange={() => setScope(v)} /> {label}
            </label>
          ))}
        </div>
        {scope === "some" && (
          <div className="grid max-h-48 gap-2 overflow-y-auto sm:grid-cols-2">
            {data.cases.map((c) => (
              <Check key={c.id} checked={picked.includes(c.id)} onChange={(on) => setPicked((p) => (on ? [...p, c.id] : p.filter((x) => x !== c.id)))}>{c.caseNumber ? `${c.caseNumber} · ` : ""}{c.title}</Check>
            ))}
          </div>
        )}
        <Check checked={deleteSource} onChange={setDeleteSource} hint="Off is safest: the old copies stay, so the move can be undone and older servers keep working.">Delete the old copies once the new ones are verified</Check>
        <div className="flex flex-wrap items-center gap-3">
          <Button loading={busy} disabled={same || !to || (scope === "some" && !picked.length)} onClick={plan}><CloudUpload className="h-4 w-4" aria-hidden /> Show what will move</Button>
          {same && <p className="text-xs text-rose-700">Choose two different storages.</p>}
        </div>
      </Card>

      {open && (
        <Card className="p-5">
          <MoveDetail key={open} id={open} onChanged={(gone) => { if (gone) setOpen(""); reload(); }} />
        </Card>
      )}

      <Card className="p-5">
        <h3 className="mb-2 text-base font-semibold text-stone-900">Earlier moves</h3>
        {!data.jobs.length ? <p className={cx("text-sm", MUTED)}>No file has been moved yet.</p> : (
          <ul className="divide-y divide-stone-100">
            {data.jobs.map((j) => (
              <li key={j.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                <div>
                  <p className="font-medium text-stone-900">{j.from === "any" ? "Everything" : NAMES[j.from]} → {NAMES[j.to]} <Badge tone={STATE_TONE[j.state]} className="ml-1">{STATE_NAME[j.state]}</Badge></p>
                  <p className={cx("text-xs", MUTED)}>{when(j.createdAt)} · {j.done}/{j.total} files{j.failed ? ` · ${j.failed} failed` : ""}{j.by ? ` · ${j.by}` : ""}</p>
                </div>
                <Button size="sm" variant="outline" onClick={() => setOpen(open === j.id ? "" : j.id)}>{open === j.id ? "Hide" : "Open"}</Button>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

export default function AdminCaseStorage() {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const load = useCallback(() => {
    setError("");
    return api.get("/storage").then(({ data: r }) => setData(r.data)).catch((e) => setError(errMsg(e)));
  }, []);
  useEffect(() => { load(); }, [load]);

  if (error) return <LoadError message={error} retry={load} />;
  if (!data) return <Spinner />;
  const anyBad = data.options.every((o) => !o.configured);

  return (
    <div className="space-y-6">
      <p className={cx("text-sm", MUTED)}>Where the cases&apos; PDFs and pictures are kept. Buyers&apos; download buttons, email attachments and the pictures on the shop all follow wherever each file is.</p>
      {anyBad && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700"><XCircle className="mr-1 inline h-4 w-4" aria-hidden />No storage is set up on this server.</p>}
      <Choice data={data} reload={load} />
      <Mover data={data} reload={load} />
      <p className={cx("flex items-center gap-1.5 text-xs", MUTED)}><CheckCircle2 className="h-3.5 w-3.5" aria-hidden /> Files are never renamed, and the old copy is kept unless you ask for it to be deleted.</p>
    </div>
  );
}
