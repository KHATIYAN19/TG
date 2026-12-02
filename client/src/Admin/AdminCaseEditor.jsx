import { useState } from "react";
import axios from "axios";
import toast from "react-hot-toast";
import { ArrowLeft, ArrowUp, ImagePlus, Plus, Trash2, UploadCloud } from "lucide-react";

import { caseFilesAdminHttp as api, errMsg } from "../arena/api";
import { Button, Card, Field, cx, inputClass } from "../arena/ui";
import { DEFAULT_CONTENTS } from "../caseFiles/content";
import { useConfirm } from "./caseAdmin/ui.jsx";

const LEVELS = ["Very easy", "Beginner", "Intermediate", "Advanced", "Expert"];
const MUTED = "text-stone-500";
const FILE_SLOTS = [
  { kind: "case", title: "Case file", hint: "The story and evidence the buyer prints and solves. Don't put any answers in it." },
  { kind: "solution", title: "Hints & solution", hint: "Buyers are warned to open this only when stuck or finished. Put the hints first and start the solution on a new page, so a hint doesn't give the answer away." },
];
const MAX_IMAGES = 8;

const toRupees = (paise) => (paise ? String(paise / 100) : "");
const toPaise = (rupees) => Math.round((Number(rupees) || 0) * 100);
const lines = (text) => text.split("\n").map((l) => l.trim()).filter(Boolean);
let rowId = 0;
const withKey = (row) => ({ ...row, rowKey: row.rowKey || row._id || `new-${++rowId}` });

/* The saved case <-> what the form edits (rupees, and text boxes for lists). */
const toForm = (c, defaultPricePaise) => ({
  title: c?.title || "", slug: c?.slug || "", caseNumber: c?.caseNumber || "", tagline: c?.tagline || "", status: c?.status || "draft",
  sortOrder: String(c?.sortOrder ?? 0), price: toRupees(c ? c.pricePaise : defaultPricePaise), mrp: toRupees(c?.mrpPaise),
  level: c?.level || 3, levelName: c?.levelName ?? LEVELS[2], players: c?.players || "", duration: c?.duration || "", age: c?.age || "",
  place: c?.place || "", year: c?.year || "", tone: c?.tone || "#1f4e5f",
  story: (c?.story || []).join("\n\n"),
  victimName: c?.victim?.name || "", victimDetail: c?.victim?.detail || "",
  suspects: (c?.suspects || []).map(withKey),
  exhibitLabel: c?.exhibit?.label || "", exhibitTitle: c?.exhibit?.title || "", exhibitLines: (c?.exhibit?.lines || []).join("\n"),
  objectives: (c?.objectives || []).join("\n"),
  contents: (c ? c.contents || [] : DEFAULT_CONTENTS).map(withKey),
  scene: c?.scene || "", buyLine: c?.buyLine || "", goodFor: c?.goodFor || "",
  stages: (c?.stages || []).map(withKey),
  peek: (c?.peek || []).join("\n"), included: (c?.included || []).join("\n"), playSteps: (c?.playSteps || []).join("\n"),
  images: c?.images || [],
  // always the two slots, filled from the saved case
  files: FILE_SLOTS.map(({ kind }) => withKey({ source: "upload", key: "", url: "", fileName: "", ...c?.files?.find((f) => f.kind === kind), kind })),
});

const toPayload = (f) => ({
  title: f.title, slug: f.slug, caseNumber: f.caseNumber, tagline: f.tagline, status: f.status, sortOrder: Math.trunc(Number(f.sortOrder) || 0),
  pricePaise: toPaise(f.price), mrpPaise: toPaise(f.mrp),
  level: f.level, levelName: f.levelName, players: f.players, duration: f.duration, age: f.age, place: f.place, year: f.year, tone: f.tone,
  story: f.story.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean),
  victim: { name: f.victimName, detail: f.victimDetail },
  suspects: f.suspects.map(({ name = "", role = "", note = "" }) => ({ name, role, note })),
  exhibit: { label: f.exhibitLabel, title: f.exhibitTitle, lines: f.exhibitLines.trim() ? f.exhibitLines.replace(/\s+$/, "").split("\n") : [] },
  objectives: lines(f.objectives),
  contents: f.contents.map(({ title = "", text = "" }) => ({ title, text })),
  scene: f.scene, buyLine: f.buyLine, goodFor: f.goodFor,
  stages: f.stages.map(({ title = "", text = "" }) => ({ title, text })),
  peek: lines(f.peek), included: lines(f.included), playSteps: lines(f.playSteps),
  images: f.images.map(({ url, alt = "" }) => ({ url, alt })),
  // an empty slot is left out: a draft can be saved before its PDFs are ready
  files: f.files
    .filter((x) => (x.source === "upload" ? x.key : x.url?.trim()))
    .map(({ _id, kind, source, key = "", url = "", fileName = "" }) => ({ ...(_id ? { _id } : {}), kind, source, key, url, fileName })),
});

/* The PDF goes from the browser straight to private storage. */
const uploadPdf = async (file, onProgress) => {
  const { data } = await api.post("/uploads/pdf", { filename: file.name, size: file.size, contentType: "application/pdf" });
  const body = new FormData();
  Object.entries(data.data.fields).forEach(([k, v]) => body.append(k, v));
  body.append("file", file); // must be last
  try {
    await axios.post(data.data.url, body, { onUploadProgress: (e) => onProgress(Math.round((e.loaded / (e.total || file.size)) * 100)) });
  } catch {
    throw new Error("The upload didn't reach storage. Check your connection and the bucket's CORS rule, or use a link instead.");
  }
  return data.data.key;
};

function Block({ title, hint, children }) {
  return (
    <Card className="space-y-4 p-5">
      <div>
        <h2 className="text-base font-semibold text-stone-900">{title}</h2>
        {hint && <p className={cx("mt-0.5 text-sm", MUTED)}>{hint}</p>}
      </div>
      {children}
    </Card>
  );
}

function Text({ label, hint, value, onChange, rows, ...rest }) {
  const Input = rows ? "textarea" : "input";
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-medium text-stone-800">{label}</span>
      <Input className={inputClass(false)} rows={rows} value={value} onChange={(e) => onChange(e.target.value)} {...rest} />
      {hint && <span className={cx("mt-1.5 block text-xs", MUTED)}>{hint}</span>}
    </label>
  );
}

function RemoveButton({ onClick, label }) {
  return (
    <Button type="button" variant="ghost" size="sm" onClick={onClick} aria-label={label} title={label}>
      <Trash2 className="h-4 w-4 text-rose-600" aria-hidden />
    </Button>
  );
}

export default function AdminCaseEditor({ item, defaultPricePaise, onClose, onSaved }) {
  const [form, setForm] = useState(() => toForm(item, defaultPricePaise));
  const [dirty, setDirty] = useState(false);
  const ask = useConfirm();
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState("");
  const [progress, setProgress] = useState({}); // rowKey -> percent
  const [imageBusy, setImageBusy] = useState(false);
  const [imageLink, setImageLink] = useState("");

  const change = (updater) => {
    setDirty(true);
    setForm(updater);
  };
  const set = (name) => (value) => change((f) => ({ ...f, [name]: value }));
  const setRow = (list, rowKey, patch) => change((f) => ({ ...f, [list]: f[list].map((r) => (r.rowKey === rowKey ? { ...r, ...patch } : r)) }));
  const addRow = (list, row) => change((f) => ({ ...f, [list]: [...f[list], withKey(row)] }));
  const removeRow = (list, rowKey) => change((f) => ({ ...f, [list]: f[list].filter((r) => r.rowKey !== rowKey) }));

  const uploading = Object.keys(progress).length > 0 || imageBusy;

  const close = async () => {
    if (!dirty || (await ask({ title: "Leave without saving?", confirmLabel: "Leave", body: <p>Your changes to this case will be lost.</p> }))) onClose();
  };

  const save = async (event) => {
    event.preventDefault();
    setSaving(true);
    setProblem("");
    try {
      const payload = toPayload(form);
      const { data } = item?._id ? await api.put(`/${item._id}`, payload) : await api.post("/", payload);
      toast.success(data.data.status === "published" ? "Saved and live on the site" : "Saved");
      onSaved(data.data);
    } catch (e) {
      setProblem(errMsg(e));
    }
    setSaving(false);
  };

  const pickPdf = async (rowKey, file) => {
    if (!file) return;
    if (file.type !== "application/pdf") return toast.error("Choose a PDF file.");
    setProgress((p) => ({ ...p, [rowKey]: 0 }));
    try {
      const key = await uploadPdf(file, (percent) => setProgress((p) => ({ ...p, [rowKey]: percent })));
      change((f) => ({
        ...f,
        files: f.files.map((r) => (r.rowKey === rowKey ? { ...r, key, fileName: file.name, size: file.size } : r)),
      }));
      toast.success("PDF uploaded. Save the case to keep it.");
    } catch (e) {
      toast.error(e.response ? errMsg(e) : e.message);
    }
    setProgress((p) => Object.fromEntries(Object.entries(p).filter(([k]) => k !== rowKey)));
  };

  const pickImages = async (list) => {
    const chosen = [...list].slice(0, MAX_IMAGES - form.images.length);
    setImageBusy(true);
    for (const file of chosen) {
      const body = new FormData();
      body.append("image", file);
      try {
        const { data } = await api.post("/uploads/image", body);
        change((f) => ({ ...f, images: [...f.images, { url: data.data.url, alt: "" }] }));
      } catch (e) {
        toast.error(`${file.name}: ${errMsg(e)}`);
      }
    }
    setImageBusy(false);
  };

  const addImageLink = () => {
    const url = imageLink.trim();
    if (!url.startsWith("https://")) return toast.error("The picture link must start with https://");
    change((f) => ({ ...f, images: [...f.images, { url, alt: "" }] }));
    setImageLink("");
  };

  return (
    <form onSubmit={save} className="space-y-5">
      {ask.dialog}
      <button type="button" onClick={close} className="inline-flex items-center gap-1.5 text-sm font-semibold text-teal-800">
        <ArrowLeft className="h-4 w-4" aria-hidden /> All cases
      </button>
      <h2 className="text-xl font-bold text-stone-900">{item?._id ? `Edit: ${item.title}` : "New case"}</h2>

      <Block title="Basics">
        <div className="grid gap-4 sm:grid-cols-2">
          <Text label="Title *" value={form.title} onChange={set("title")} required minLength={3} maxLength={120} />
          <Text label="Page address (slug)" value={form.slug} onChange={set("slug")} maxLength={80} placeholder="made from the title" hint={`/cases/${form.slug || "…"}. Changing it breaks links you've already shared.`} />
          <Text label="Case number" value={form.caseNumber} onChange={set("caseNumber")} maxLength={20} placeholder="TT-001" />
          <Text label="Position in the list" type="number" value={form.sortOrder} onChange={set("sortOrder")} hint="Lower numbers come first." />
        </div>
        <Text label="Tagline" value={form.tagline} onChange={set("tagline")} maxLength={200} />
      </Block>

      <Block title="Price" hint="Buyers are always charged the price saved here, less any offer (set under Price & offer).">
        <div className="grid gap-4 sm:grid-cols-2">
          <Text label="Selling price (₹) *" type="number" min="0" max="100000" step="0.01" value={form.price} onChange={set("price")} />
          <Text label="Regular price (₹)" type="number" min="0" max="100000" step="0.01" value={form.mrp} onChange={set("mrp")} hint="Optional. Shown struck through. Use only a price you've really charged." />
        </div>
      </Block>

      <Block title="Printable PDF files" hint="Two PDFs, both needed before publishing. Uploads are private; each buyer's download link expires in 5 minutes.">
        {form.files.map((file, index) => (
          <fieldset key={file.rowKey} className="space-y-3 rounded-xl border border-stone-200 p-4">
            <legend className="px-1 text-sm font-semibold text-stone-900">{index + 1}. {FILE_SLOTS[index].title} *</legend>
            <p className={cx("text-sm", MUTED)}>{FILE_SLOTS[index].hint}</p>
            <div className="flex flex-wrap gap-4 text-sm">
              {[["upload", "Upload a PDF"], ["link", "Use a link"]].map(([value, label]) => (
                <label key={value} className="inline-flex items-center gap-2">
                  <input type="radio" name={`source-${file.kind}`} checked={file.source === value} onChange={() => setRow("files", file.rowKey, { source: value })} /> {label}
                </label>
              ))}
            </div>
            {file.source === "upload" ? (
              <div className="space-y-2">
                <input type="file" accept="application/pdf" aria-label={`Choose the ${FILE_SLOTS[index].title} PDF`} className="block w-full text-sm" disabled={file.rowKey in progress} onChange={(e) => pickPdf(file.rowKey, e.target.files?.[0])} />
                {file.rowKey in progress ? (
                  <p className="flex items-center gap-2 text-sm text-teal-800" role="status"><UploadCloud className="h-4 w-4" aria-hidden /> Uploading… {progress[file.rowKey]}%</p>
                ) : file.key ? (
                  <p className="text-sm text-emerald-700">✓ {file.fileName || "Uploaded"}{file.size ? ` (${(file.size / 1024 / 1024).toFixed(1)} MB)` : ""}</p>
                ) : (
                  <p className={cx("text-xs", MUTED)}>PDF up to 100 MB.</p>
                )}
              </div>
            ) : (
              <Text label="File link" type="url" value={file.url || ""} onChange={(v) => setRow("files", file.rowKey, { url: v })} placeholder="https://drive.google.com/…" hint="Buyers receive this exact link, so they can share it. Make sure anyone with the link can open it. Uploading is safer." />
            )}
          </fieldset>
        ))}
      </Block>

      <Block title="Pictures" hint="Public. The first one is the cover. With no picture, a drawn case folder is shown.">
        {form.images.length > 0 && (
          <ul className="grid gap-3 sm:grid-cols-3">
            {form.images.map((image, index) => (
              <li key={`${image.url}-${index}`} className="space-y-2 rounded-xl border border-stone-200 p-2">
                <img src={image.url} alt="" className="h-32 w-full rounded-lg object-cover" />
                <input className={inputClass(false)} value={image.alt || ""} placeholder="Describe the picture" aria-label={`Description of picture ${index + 1}`} onChange={(e) => change((f) => ({ ...f, images: f.images.map((x, i) => (i === index ? { ...x, alt: e.target.value } : x)) }))} />
                <div className="flex items-center justify-between">
                  {index === 0 ? <span className="px-2 text-xs font-semibold text-teal-800">Cover</span> : (
                    <Button type="button" variant="ghost" size="sm" onClick={() => change((f) => ({ ...f, images: [f.images[index], ...f.images.filter((_, i) => i !== index)] }))}>
                      <ArrowUp className="h-4 w-4" aria-hidden /> Make cover
                    </Button>
                  )}
                  <RemoveButton label="Remove picture" onClick={() => change((f) => ({ ...f, images: f.images.filter((_, i) => i !== index) }))} />
                </div>
              </li>
            ))}
          </ul>
        )}
        {form.images.length < MAX_IMAGES && (
          <div className="space-y-3">
            <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-teal-800">
              <ImagePlus className="h-5 w-5" aria-hidden /> {imageBusy ? "Uploading…" : "Upload pictures (JPEG, PNG or WebP, up to 8 MB)"}
              <input type="file" className="sr-only" accept="image/jpeg,image/png,image/webp" multiple disabled={imageBusy} onChange={(e) => { pickImages(e.target.files); e.target.value = ""; }} />
            </label>
            <div className="flex gap-2">
              <input className={inputClass(false)} type="url" value={imageLink} onChange={(e) => setImageLink(e.target.value)} placeholder="…or paste a picture link (https://)" aria-label="Picture link" />
              <Button type="button" variant="outline" onClick={addImageLink} disabled={!imageLink}>Add</Button>
            </div>
          </div>
        )}
      </Block>

      <Block title="Quick facts">
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Difficulty" htmlFor="case-level">
            <select id="case-level" className={inputClass(false)} value={form.level} onChange={(e) => change((f) => ({ ...f, level: Number(e.target.value), levelName: LEVELS[Number(e.target.value) - 1] }))}>
              {LEVELS.map((name, i) => <option key={name} value={i + 1}>{i + 1} · {name}</option>)}
            </select>
          </Field>
          <Text label="Players" value={form.players} onChange={set("players")} maxLength={30} placeholder="2–6" />
          <Text label="Play time" value={form.duration} onChange={set("duration")} maxLength={30} placeholder="90–120 min" />
          <Text label="Age" value={form.age} onChange={set("age")} maxLength={10} placeholder="16+" />
          <Text label="Place" value={form.place} onChange={set("place")} maxLength={80} />
          <Text label="Year of the story" value={form.year} onChange={set("year")} maxLength={20} />
          <Field label="Folder colour (when there's no picture)" htmlFor="case-tone">
            <input id="case-tone" type="color" className="h-11 w-24 rounded-lg border border-stone-300" value={form.tone} onChange={(e) => set("tone")(e.target.value)} />
          </Field>
        </div>
      </Block>

      <Block title="The story" hint="Everything here is public. Don't give away the solution.">
        <Text label="Case brief *" rows={7} value={form.story} onChange={set("story")} hint="Leave an empty line between paragraphs." />
        <div className="grid gap-4 sm:grid-cols-2">
          <Text label="Victim's name" value={form.victimName} onChange={set("victimName")} maxLength={120} />
          <Text label="About the victim" value={form.victimDetail} onChange={set("victimDetail")} maxLength={300} />
        </div>
        <Text label="Objectives (one per line)" rows={4} value={form.objectives} onChange={set("objectives")} />
      </Block>

      <Block title="Suspects">
        {form.suspects.map((s) => (
          <div key={s.rowKey} className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_2fr_auto]">
            <Text label="Name" value={s.name || ""} onChange={(v) => setRow("suspects", s.rowKey, { name: v })} maxLength={120} />
            <Text label="Role" value={s.role || ""} onChange={(v) => setRow("suspects", s.rowKey, { role: v })} maxLength={80} />
            <Text label="Why they're suspected" value={s.note || ""} onChange={(v) => setRow("suspects", s.rowKey, { note: v })} maxLength={300} />
            <RemoveButton label="Remove suspect" onClick={() => removeRow("suspects", s.rowKey)} />
          </div>
        ))}
        <Button type="button" variant="outline" size="sm" onClick={() => addRow("suspects", { name: "", role: "", note: "" })}>
          <Plus className="h-4 w-4" aria-hidden /> Add a suspect
        </Button>
      </Block>

      <Block title="Sample evidence" hint="An optional teaser shown on the case page.">
        <div className="grid gap-4 sm:grid-cols-2">
          <Text label="Label" value={form.exhibitLabel} onChange={set("exhibitLabel")} maxLength={40} placeholder="Exhibit A" />
          <Text label="Heading" value={form.exhibitTitle} onChange={set("exhibitTitle")} maxLength={160} />
        </div>
        <Text label="Text, line by line" rows={5} value={form.exhibitLines} onChange={set("exhibitLines")} />
      </Block>

      <Block title="What's in the download">
        {form.contents.map((c) => (
          <div key={c.rowKey} className="grid items-end gap-3 sm:grid-cols-[1fr_2fr_auto]">
            <Text label="Item" value={c.title || ""} onChange={(v) => setRow("contents", c.rowKey, { title: v })} maxLength={120} />
            <Text label="Description" value={c.text || ""} onChange={(v) => setRow("contents", c.rowKey, { text: v })} maxLength={400} />
            <RemoveButton label="Remove item" onClick={() => removeRow("contents", c.rowKey)} />
          </div>
        ))}
        <Button type="button" variant="outline" size="sm" onClick={() => addRow("contents", { title: "", text: "" })}>
          <Plus className="h-4 w-4" aria-hidden /> Add an item
        </Button>
      </Block>

      <Block title="More page sections" hint="All optional and only for this case. A section appears on the page when you fill it in. Everything here is public.">
        <Text label="The scene (opening paragraph)" rows={3} value={form.scene} onChange={set("scene")} maxLength={700} />
        <Text label="Line above the buy button" value={form.buyLine} onChange={set("buyLine")} maxLength={160} />
        <div className="space-y-3">
          <p className="text-sm font-medium text-stone-800">Evidence stages (envelopes, in order)</p>
          {form.stages.map((s) => (
            <div key={s.rowKey} className="grid items-end gap-3 sm:grid-cols-[1fr_2fr_auto]">
              <Text label="Stage name" value={s.title || ""} onChange={(v) => setRow("stages", s.rowKey, { title: v })} maxLength={120} placeholder="Envelope A: The Morning After" />
              <Text label="What the buyer does" value={s.text || ""} onChange={(v) => setRow("stages", s.rowKey, { text: v })} maxLength={300} />
              <RemoveButton label="Remove stage" onClick={() => removeRow("stages", s.rowKey)} />
            </div>
          ))}
          <Button type="button" variant="outline" size="sm" onClick={() => addRow("stages", { title: "", text: "" })}>
            <Plus className="h-4 w-4" aria-hidden /> Add a stage
          </Button>
        </div>
        <Text label="A peek inside (one per line, start with an emoji)" rows={5} value={form.peek} onChange={set("peek")} placeholder="🎥 CCTV stills from the lobby" />
        <Text label="What you get (one per line)" rows={4} value={form.included} onChange={set("included")} hint="When filled, this is shown instead of the “What's in the download” list above." />
        <Text label="How to play (one step per line)" rows={4} value={form.playSteps} onChange={set("playSteps")} hint="Leave empty to show the general steps." />
        <Text label="Good for" value={form.goodFor} onChange={set("goodFor")} maxLength={300} />
      </Block>

      <div className="sticky bottom-0 z-10 -mx-4 border-t border-stone-200 bg-white/95 px-4 py-3 backdrop-blur sm:mx-0 sm:rounded-2xl sm:border">
        {problem && <p role="alert" className="mb-2 text-sm font-medium text-rose-700">{problem}</p>}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="flex items-center gap-2 text-sm font-medium text-stone-800">
            Status
            <select className={cx(inputClass(false), "w-auto")} value={form.status} onChange={(e) => set("status")(e.target.value)}>
              <option value="draft">Draft (hidden)</option>
              <option value="published">Published (on sale)</option>
              <option value="archived">Archived (not sold; buyers keep access)</option>
            </select>
          </label>
          <Button type="submit" loading={saving} disabled={uploading}>{uploading ? "Wait for the upload…" : "Save case"}</Button>
        </div>
      </div>
    </form>
  );
}
