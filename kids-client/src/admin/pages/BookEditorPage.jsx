import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import toast from "react-hot-toast";
import { useBlocker, useLocation, useNavigate, useParams } from "react-router-dom";
import { Baby, BookOpen, CaretRight, CheckCircle, ClockCounterClockwise, CurrencyInr, Images, Receipt, Storefront, Trash, WarningCircle } from "@phosphor-icons/react";

import { PRODUCT } from "../../config/product.js";
import { useCatalogMeta } from "../AdminLayout.jsx";
import { StatusPill } from "../components/Badges.jsx";
import { ConfirmDialog, DeleteDialog, ErrorNote, HistoryDialog, StockDialog } from "../components/dialogs.jsx";
import { FieldHighlight, Switch } from "../components/fields.jsx";
import { InternalLinkButton } from "../components/InternalLink.jsx";
import Alert from "../ui/Alert.jsx";
import Button from "../ui/Button.jsx";
import Modal from "../ui/Modal.jsx";
import { PageHeader, Spinner } from "../ui/index.jsx";
import { UploadTracker } from "../components/uploads.jsx";
import { Audience, Basics, Formats, Legal, Media, Store } from "../editor/sections.jsx";
import { adminApi } from "../lib/api.js";
import { changesBetween, createPayload, formFromBook, formProblems, liveProblems, requirements, SECTIONS, sectionOf, toPayload } from "../lib/bookForm.js";

const SECTION_ICONS = { basics: BookOpen, audience: Baby, media: Images, formats: CurrencyInr, legal: Receipt, store: Storefront };

/* How much of what publishing needs is filled in. */
const Ring = ({ percent, done }) => (
  <span className="relative grid h-16 w-16 shrink-0 place-items-center">
    <svg viewBox="0 0 36 36" className="absolute inset-0 -rotate-90" aria-hidden="true">
      <circle cx="18" cy="18" r="15.5" fill="none" strokeWidth="3.5" className="stroke-line" />
      <circle cx="18" cy="18" r="15.5" fill="none" strokeWidth="3.5" strokeLinecap="round" pathLength="100" strokeDasharray={`${percent} 100`} className={`transition-[stroke-dasharray] ${done ? "stroke-mint" : "stroke-primary"}`} />
    </svg>
    <span className="num text-sm font-bold">{percent}%</span>
  </span>
);

const PANELS = { basics: Basics, audience: Audience, media: Media, formats: Formats, legal: Legal, store: Store };

const setIn = (object, [key, ...rest], value) => ({
  ...object,
  [key]: rest.length ? setIn(object[key], rest, value) : typeof value === "function" ? value(object[key]) : value,
});

const HIGHLIGHT_KEY = "kids.admin.highlightEmpty";
const readHighlight = () => { try { return localStorage.getItem(HIGHLIGHT_KEY) !== "off"; } catch { return true; } };

const videoMap = (book) => Object.fromEntries((book?.media.videos || []).map((v) => [v.id, v]));

function Editor({ id }) {
  const meta = useCatalogMeta();
  const navigate = useNavigate();
  const location = useLocation();

  const [loadError, setLoadError] = useState(null);
  const [book, setBook] = useState(null);
  const [form, setForm] = useState(() => (id ? null : formFromBook()));
  const [initial, setInitial] = useState(() => formFromBook());
  const [videos, setVideos] = useState({});
  const [errors, setErrors] = useState({});
  const [failure, setFailure] = useState(null);
  const [busy, setBusy] = useState("");
  const [tab, setTab] = useState("basics");
  const [uploading, setUploading] = useState(0);
  const [dialog, setDialog] = useState(null);
  const [highlight, setHighlight] = useState(readHighlight);
  const toggleHighlight = (on) => { setHighlight(on); try { localStorage.setItem(HIGHLIGHT_KEY, on ? "on" : "off"); } catch { /* storage blocked */ } };
  const leaving = useRef(false);
  const saving = useRef(false);
  // Why publishing failed straight after creating the book. Kept until the admin does something else,
  // because the book can load more than once (React runs effects twice in development).
  const carried = useRef(location.state?.failure || null);

  /* Show what the server now holds. */
  const adopt = useCallback((next) => {
    const values = formFromBook(next);
    setBook(next);
    setForm(values);
    setInitial(values);
    setVideos(videoMap(next));
    setErrors({});
    setFailure(null);
  }, []);

  const load = useCallback(() => {
    setLoadError(null);
    return adminApi.book(id).then((r) => {
      adopt(r.book);
      if (carried.current) setFailure(carried.current);
    }, setLoadError);
  }, [id, adopt]);

  useEffect(() => { if (id) load(); }, [id, load]);

  useEffect(() => { document.title = `${id ? form?.title || "Book" : "Add a book"} | ${PRODUCT.name} admin`; }, [id, form?.title]);

  const dirty = useMemo(() => {
    if (!form) return false;
    return id
      ? Object.keys(changesBetween(toPayload(initial), toPayload(form))).length > 0
      : JSON.stringify(createPayload(form)) !== JSON.stringify(createPayload(initial));
  }, [form, initial, id]);

  /* Don't lose typing or uploads by leaving. */
  const unsafe = dirty || uploading > 0;
  const blocker = useBlocker(({ currentLocation, nextLocation }) => !leaving.current && unsafe && currentLocation.pathname !== nextLocation.pathname);
  useEffect(() => {
    if (!unsafe) return undefined;
    const warn = (e) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsafe]);

  const track = useCallback(() => {
    setUploading((n) => n + 1);
    return () => setUploading((n) => n - 1);
  }, []);

  const set = useCallback((path) => (value) => {
    setForm((current) => setIn(current, path.split("."), value));
    setErrors((current) => {
      const apiPath = path.replace(/\.(mrp|price)$/, ".$1Paise").replace(/\.(shippingCharge|cancellationFee)$/, ".$1Paise");
      const keys = Object.keys(current).filter((k) => k === apiPath || k.startsWith(`${apiPath}.`));
      if (!keys.length) return current;
      const next = { ...current };
      keys.forEach((k) => delete next[k]);
      return next;
    });
  }, []);

  /* Recalculated on every keystroke. */
  const typed = useMemo(() => (form ? liveProblems(form) : {}), [form]);
  const needs = useMemo(() => (form ? requirements(form) : []), [form]);

  const err = useCallback(
    (path) => errors[path] || typed[path] || (path.startsWith("media.") ? Object.entries(errors).find(([k]) => k.startsWith(`${path}.`))?.[1] : undefined),
    [errors, typed]
  );

  const jumpTo = (path) => {
    setTab(sectionOf(path));
    requestAnimationFrame(() => {
      const target = document.querySelector('[data-panel]:not([hidden]) [aria-invalid="true"]');
      if (target) target.focus();
      else window.scrollTo({ top: 0, behavior: "smooth" });
    });
  };

  const showFailure = (error) => {
    setFailure(error);
    const fields = Object.fromEntries((error.issues || []).filter((i) => i.path).map((i) => [i.path, i.message]));
    setErrors(fields);
    const first = Object.keys(fields)[0];
    if (first) jumpTo(first);
    else window.scrollTo({ top: 0, behavior: "smooth" });
  };

  /* publish: save first, then go live */
  const save = async (publish) => {
    if (saving.current) return;
    const problems = formProblems(form);
    setFailure(null);
    setErrors(problems);
    if (Object.keys(problems).length) {
      setFailure({ message: "Fix the highlighted fields first." });
      jumpTo(Object.keys(problems)[0]);
      return;
    }

    saving.current = true;
    carried.current = null;
    setBusy(publish ? "publish" : "save");
    try {
      if (!id) {
        const created = (await adminApi.createBook(createPayload(form))).book;
        const state = {};
        if (publish) {
          try {
            await adminApi.bookAction(created.id, "publish");
          } catch (error) {
            state.failure = { message: error.message, issues: error.issues, bundles: error.bundles };
          }
        }
        leaving.current = true;
        navigate(`/admin/books/${created.id}`, { replace: true, state });
        return;
      }

      let current = book;
      const changes = changesBetween(toPayload(initial), toPayload(form));
      if (Object.keys(changes).length) {
        current = (await adminApi.updateBook(id, { ...changes, version: book.version })).book;
        adopt(current);
      }
      if (publish) adopt((await adminApi.bookAction(id, "publish")).book);
    } catch (error) {
      showFailure(error);
    } finally {
      saving.current = false;
      setBusy("");
    }
  };

  const act = async (action) => {
    carried.current = null;
    const result = await adminApi.bookAction(id, action);
    adopt(result.book);
  };

  // A video finished converting: only the checklist needs refreshing (typing is left alone).
  const refreshChecklist = useCallback(() => {
    if (!id) return;
    adminApi.book(id).then((r) => {
      setBook((b) => b && { ...b, publishIssues: r.book.publishIssues });
      // An earlier "can't publish yet" message is out of date once nothing is left to fix.
      if (!r.book.publishIssues.length) {
        carried.current = null;
        setFailure(null);
        setErrors({});
        toast.success("Your videos are ready.", { id: "videos" });
      }
    }, () => {});
  }, [id]);

  const download = async (fileId) => {
    try {
      const { url } = await adminApi.fileLink(id, fileId);
      window.location.assign(url);
    } catch (error) { setFailure(error); }
  };

  if (loadError) {
    return (
      <div className="mx-auto max-w-md space-y-3 py-10">
        <ErrorNote error={loadError} />
        <Button type="button" block onClick={load}>Try again</Button>
        <Button to="/admin/books" variant="outline" block>Back to books</Button>
      </div>
    );
  }
  if (!form || (id && !book)) return <Spinner full label="Loading book" />;

  const trashed = Boolean(book?.deletedAt);
  const status = trashed ? "trash" : book?.status || "draft";
  const live = status === "published";
  const issues = book?.publishIssues || [];
  const errorSections = new Set([...Object.keys(errors), ...Object.keys(typed)].map(sectionOf));
  const locked = Boolean(busy) || uploading > 0;
  const missing = needs.filter((n) => !n.ok);
  const percent = needs.length ? Math.round(((needs.length - missing.length) / needs.length) * 100) : 0;
  // What the server found that the form can't know by itself (for example, a video still being prepared).
  const serverOnly = dirty ? [] : issues.filter((i) => !missing.some((n) => n.path === i.path));
  const open = (section) => { setTab(section); window.scrollTo({ top: 0 }); };
  const jumpToEmpty = (path) => {
    setTab(sectionOf(path));
    requestAnimationFrame(() => document.querySelector('[data-panel]:not([hidden]) [data-empty="required"], [data-panel]:not([hidden]) [aria-invalid="true"]')?.focus());
  };

  return (
    <UploadTracker.Provider value={track}>
      <div className="space-y-3 pb-24">
        <PageHeader back="/admin/books" backLabel="Products" title={id ? book.title : "Add a product"} badges={<StatusPill status={status} />}
          actions={id && (
            <>
              <InternalLinkButton link={book.internalLink} />
              <Button type="button" variant="outline" size="sm" onClick={() => setDialog("history")}><ClockCounterClockwise size={14} aria-hidden="true" /> History</Button>
              <Button type="button" variant="dangerOutline" size="sm" disabled={uploading > 0} onClick={() => setDialog("delete")}><Trash size={14} aria-hidden="true" /> Delete</Button>
            </>
          )} />

        {failure && <ErrorNote error={failure} />}
        {failure?.code === "VERSION_CONFLICT" && <Button type="button" variant="outline" block onClick={load}>Load the latest version (your unsaved changes will be lost)</Button>}
        {trashed && (
          <Alert>
            This book is in the trash. <button type="button" className="underline" onClick={() => act("restore").catch(showFailure)}>Restore it</button> to edit.
          </Alert>
        )}
        {serverOnly.length > 0 && !trashed && (
          <Alert tone="warning">
            Still to finish before publishing:
            <ul className="list-disc pl-4">{serverOnly.map((i) => <li key={`${i.path}${i.message}`}><button type="button" className="text-left underline" onClick={() => jumpTo(i.path)}>{i.message}</button></li>)}</ul>
          </Alert>
        )}

        <div className="grid items-start gap-5 pt-2 lg:grid-cols-[13rem_minmax(0,1fr)] xl:grid-cols-[13rem_minmax(0,1fr)_17rem]">
          <nav aria-label="Product form sections" className="sticky top-16 z-10 -mx-4 min-w-0 overflow-x-auto bg-bg px-4 py-2 lg:card lg:top-20 lg:mx-0 lg:overflow-visible lg:!bg-surface lg:p-2">
            <ol className="flex gap-1 lg:flex-col">
              {SECTIONS.map((s) => {
                const left = needs.filter((n) => n.section === s.id && !n.ok).length;
                const Icon = SECTION_ICONS[s.id];
                return (
                  <li key={s.id} className="shrink-0">
                    <button type="button" onClick={() => open(s.id)} aria-current={tab === s.id ? "step" : undefined}
                      className={`flex h-11 w-full items-center gap-2.5 rounded-lg border px-3 text-left font-semibold transition-colors ${tab === s.id ? "border-transparent bg-sky-soft text-primary" : "border-line bg-surface hover:bg-surface-2 lg:border-transparent"}`}>
                      <Icon size={18} weight="duotone" aria-hidden="true" />
                      <span className="flex-1 whitespace-nowrap">{s.label}</span>
                      {errorSections.has(s.id) ? <WarningCircle size={18} weight="fill" className="text-danger" aria-label="has problems" />
                        : left > 0 ? <span data-tone="red" className="num rounded-full px-1.5 text-xs leading-5" aria-label={`${left} required fields empty`}>{left}</span>
                          : <CheckCircle size={18} weight="fill" className="text-success" aria-label="nothing required is missing" />}
                    </button>
                  </li>
                );
              })}
            </ol>
          </nav>

          <div className="min-w-0">
            <FieldHighlight.Provider value={highlight && !trashed}>
              <form noValidate onSubmit={(e) => e.preventDefault()}>
                <fieldset disabled={trashed} className="min-w-0">
                  {/* All panels stay mounted (only hidden), so uploads keep going when you switch tabs. */}
                  {SECTIONS.map((s) => {
                    const Section = PANELS[s.id];
                    return (
                      <div key={s.id} data-panel hidden={tab !== s.id}>
                        <Section form={form} set={set} err={err} meta={meta} book={book} videos={videos} setVideos={setVideos} onVideoSettled={refreshChecklist} onDownload={download} onStock={() => setDialog("stock")} />
                      </div>
                    );
                  })}
                </fieldset>
              </form>
            </FieldHighlight.Provider>

            <div className="mt-4 flex justify-between gap-2">
              {[[-1, "Previous"], [1, "Next"]].map(([step, label]) => {
                const target = SECTIONS[SECTIONS.findIndex((s) => s.id === tab) + step];
                return target ? <Button key={label} type="button" variant="outline" size="sm" className={step === 1 ? "ml-auto" : ""} onClick={() => open(target.id)}>{label}: {target.label}</Button> : null;
              })}
            </div>
          </div>

          <aside className="space-y-3 lg:col-start-2 xl:sticky xl:top-20 xl:col-start-auto">
            <section aria-label="Ready to publish" className="card p-5">
              <div className="flex items-center gap-4">
                <Ring percent={percent} done={!missing.length} />
                <div>
                  <h2 className="text-[15px] font-semibold">Ready to publish</h2>
                  <p className="num text-[13px] text-muted">{needs.length - missing.length} of {needs.length} required items</p>
                </div>
              </div>
              <div role="progressbar" aria-label="Required items filled" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} className="sr-only" />
              {missing.length ? (
                <>
                  <p className="mt-4 text-xs font-semibold uppercase tracking-wide text-muted">Still to fill</p>
                  <ul className="mt-1">
                    {missing.map((n) => (
                      <li key={n.path}><button type="button" className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left hover:bg-surface-2" onClick={() => jumpToEmpty(n.path)}><span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-coral" /><span className="flex-1">{n.label}</span><CaretRight size={12} weight="bold" className="text-muted" aria-hidden="true" /></button></li>
                    ))}
                  </ul>
                </>
              ) : <p data-tone="green" className="mt-4 flex items-center gap-2 rounded-lg px-3 py-2 font-semibold"><CheckCircle size={18} weight="fill" aria-hidden="true" /> {live && !dirty ? "Live in the store" : "All required items are filled"}</p>}
              <div className="mt-4 border-t border-line pt-3">
                <Switch label="Highlight empty fields" hint="Red until filled" checked={highlight} onChange={toggleHighlight} />
              </div>
            </section>
          </aside>
        </div>
      </div>

      {!trashed && (
        <div className="safe-bottom fixed inset-x-0 bottom-0 z-20 border-t border-line bg-surface lg:left-[15.5rem]">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-4 py-3 sm:px-6">
            <p role="status" className="font-medium text-muted">
              {uploading > 0 ? "Uploading… keep this page open." : dirty ? "You have unsaved changes." : id ? "All changes saved." : "Only a title is needed to save a draft."}
              {Object.keys(typed).length > 0 && <span className="ml-2 text-danger">{Object.keys(typed).length} value{Object.keys(typed).length > 1 ? "s" : ""} to correct</span>}
            </p>
            <div className="ml-auto flex gap-2">
              <Button type="button" variant="outline" busy={busy === "save"} disabled={locked || (Boolean(id) && !dirty)} onClick={() => save(false)}>
                {id && status !== "draft" ? "Save changes" : "Save draft"}
              </Button>
              {live
                ? <Button type="button" variant="dangerOutline" disabled={locked || dirty} onClick={() => setDialog("unpublish")}>Unpublish</Button>
                : <Button type="button" busy={busy === "publish"} disabled={locked} onClick={() => save(true)}>{dirty || !id ? "Save & publish" : "Publish"}</Button>}
            </div>
          </div>
        </div>
      )}

      {dialog === "delete" && <DeleteDialog book={book} onClose={() => setDialog(null)} onDone={() => { leaving.current = true; navigate("/admin/books", { replace: true }); }} />}
      {dialog === "history" && <HistoryDialog book={book} onClose={() => setDialog(null)} />}
      {dialog === "unpublish" && <ConfirmDialog title="Unpublish this book?" text="It leaves the store and becomes a draft." confirmLabel="Unpublish" onConfirm={() => act("unpublish")} onClose={() => setDialog(null)} />}
      {dialog === "stock" && (
        <StockDialog
          book={book} current={Number(form.formats.physical.stock)} onClose={() => setDialog(null)}
          onDone={async (stock) => {
            // Stock is saved on its own; other unsaved typing stays.
            const apply = (f) => setIn(f, ["formats", "physical", "stock"], String(stock));
            setForm(apply);
            setInitial(apply);
            const fresh = (await adminApi.book(id)).book;
            setBook((b) => ({ ...b, formats: { ...b.formats, physical: fresh.formats.physical } }));
          }}
        />
      )}
      {blocker.state === "blocked" && (
        <Modal title="Leave without saving?" onClose={() => blocker.reset()}>
          <p className="text-muted">{uploading > 0 ? "An upload is still running and will be cancelled." : "Your unsaved changes will be lost."}</p>
          <div className="mt-5 flex gap-3">
            <Button type="button" variant="outline" block onClick={() => blocker.reset()}>Stay</Button>
            <Button type="button" block onClick={() => blocker.proceed()}>Leave</Button>
          </div>
        </Modal>
      )}
    </UploadTracker.Provider>
  );
}

/* A different book (or "new") is a fresh editor. */
export default function BookEditorPage() {
  const { id } = useParams();
  return <Editor key={id || "new"} id={id} />;
}
