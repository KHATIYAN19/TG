import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Archive, ArrowCounterClockwise, Books, CheckCircle, ClockCounterClockwise, Copy, NotePencil, Package, PencilSimple, Plus, Star, Trash, Warning } from "@phosphor-icons/react";

import { PRODUCT } from "../../config/product.js";
import { useCatalogMeta } from "../AdminLayout.jsx";
import { StatusPill, StockPill } from "../components/Badges.jsx";
import { ConfirmDialog, DeleteDialog, ErrorNote, HistoryDialog, StockDialog } from "../components/dialogs.jsx";
import { humanize, Select } from "../components/fields.jsx";
import { adminApi } from "../lib/api.js";
import { rupees } from "../../lib/money.js";
import Button from "../ui/Button.jsx";
import { ClearFilters, Empty, IconTile, Menu, MenuDivider, MenuItem, PageHeader, Pagination, SearchInput, SelectionBar, TableSkeleton, Thumb, Toast, useRowLink } from "../ui/index.jsx";

const FILTERS = ["search", "status", "format", "bookType", "sort", "page", "trash", "lowStock", "featured"];
const BULK = { publish: "Publish", unpublish: "Unpublish", archive: "Archive", feature: "Feature", unfeature: "Unfeature", trash: "Move to trash" };

function Stats({ summary, filters, apply }) {
  if (!summary) return null;
  const { books, stock } = summary;
  const tiles = [
    ["Published", books.published, { status: "published" }, CheckCircle, "green"],
    ["Drafts", books.draft, { status: "draft" }, NotePencil, "amber"],
    ["Archived", books.archived, { status: "archived" }, Archive, "purple"],
    ["Low or sold out", stock.lowStock + stock.outOfStock, { lowStock: "true" }, Warning, "red"],
    ["Trash", books.trash, { trash: "true" }, Trash, "gray"],
  ];
  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
      {tiles.map(([label, count, filter, Icon, tone]) => {
        const active = Object.entries(filter).every(([k, v]) => filters[k] === v);
        return (
          <li key={label}>
            <button type="button" aria-pressed={active} onClick={() => apply(active ? {} : filter, true)} className={`card flex w-full items-center gap-3 p-4 text-left transition-colors hover:!border-primary ${active ? "!border-primary ring-2 ring-primary/20" : ""}`}>
              <IconTile Icon={Icon} tone={count ? tone : "gray"} size="lg" />
              <span><span className="num block text-2xl font-bold leading-7">{count}</span><span className="block text-[13px] text-muted">{label}</span></span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/* One switch per format, as a labelled chip: filled when it is on sale. */
const FormatChip = ({ label, on, disabled, onChange }) => (
  <button type="button" role="switch" aria-checked={on} aria-label={`Sell ${label.toLowerCase()} copy`} disabled={disabled} onClick={() => onChange(!on)} data-tone={on ? "accent" : "gray"}
    className="inline-flex h-7 items-center gap-2 rounded-full pl-1.5 pr-3 text-xs font-semibold disabled:opacity-50">
    <span aria-hidden="true" className={`relative h-4 w-7 rounded-full ${on ? "bg-primary" : "bg-field-line"}`}><span className={`absolute top-0.5 h-3 w-3 rounded-full bg-surface transition-all ${on ? "left-3.5" : "left-0.5"}`} /></span>
    {label}
  </button>
);

const Price = ({ label, f, free }) => (
  <span className="block whitespace-nowrap">
    <span className="text-muted">{label} </span>
    <strong className="tabular-nums">{free ? "Free" : f.pricePaise ? rupees(f.pricePaise) : "No price"}</strong>
    {!free && f.mrpPaise > f.pricePaise && <s className="ml-1 text-xs text-muted">{rupees(f.mrpPaise)}</s>}
  </span>
);

function BookRow({ book, selected, onSelect, onAction, working, row }) {
  const trashed = Boolean(book.deletedAt);
  const ages = book.ageMin !== null && book.ageMax !== null ? `Ages ${book.ageMin}–${book.ageMax}` : null;

  return (
    <tr data-selected={selected} {...(trashed ? {} : row(`/admin/books/${book.id}`))}>
      <td data-label="Select"><input type="checkbox" checked={selected} onChange={onSelect} aria-label={`Select ${book.title}`} /></td>
      <td data-label="Product">
        <span className="flex items-center gap-4 text-left">
          <Thumb cover={book.cover} size="lg" />
          <span className="min-w-0">
            {trashed ? <strong className="block break-words text-[15px]">{book.title}</strong> : <Link to={`/admin/books/${book.id}`} className="block break-words text-[15px] font-semibold hover:text-primary">{book.title}</Link>}
            <span className="block text-[13px] text-muted">{book.authors.join(", ") || "No author yet"}</span>
            <span className="block text-xs text-muted">{[humanize(book.bookType), ages, `${book.unitsSold} sold`].filter(Boolean).join(" · ")}</span>
          </span>
        </span>
      </td>
      <td data-label="Status"><StatusPill status={trashed ? "trash" : book.status} /></td>
      <td data-label="Price"><span>{book.physical && <Price label="Printed" f={book.physical} />}{book.digital && <Price label="Digital" f={book.digital} free={book.digital.isFree} />}{!book.physical && !book.digital && <span className="text-muted">Not on sale</span>}</span></td>
      <td data-label="Stock">{book.physical ? <StockPill state={book.physical.stockState} count={book.physical.stock} /> : <span className="text-muted">—</span>}</td>
      <td data-label="On sale">
        {trashed ? <span className="text-muted">—</span> : (
          <span className="flex flex-col items-start gap-1.5">
            <FormatChip label="Printed" on={Boolean(book.physical)} disabled={working} onChange={(on) => onAction("format", book, { format: "physical", on })} />
            <FormatChip label="Digital" on={Boolean(book.digital)} disabled={working} onChange={(on) => onAction("format", book, { format: "digital", on })} />
          </span>
        )}
      </td>
      <td data-label="Actions">
        <span className="flex items-center justify-end gap-2">
          {trashed ? (
            <>
              <Button type="button" size="sm" busy={working} onClick={() => onAction("restore", book)}><ArrowCounterClockwise size={14} aria-hidden="true" /> Restore</Button>
              <Button type="button" size="sm" variant="dangerOutline" onClick={() => onAction("delete", book)}><Trash size={14} aria-hidden="true" /> Delete</Button>
            </>
          ) : (
            <>
              <button type="button" disabled={working} aria-pressed={book.isFeatured} aria-label={book.isFeatured ? "Remove from featured" : "Mark as featured"} title="Featured" onClick={() => onAction(book.isFeatured ? "unfeature" : "feature", book)} className="grid h-8 w-8 place-items-center rounded-lg hover:bg-surface-2">
                <Star size={18} weight={book.isFeatured ? "fill" : "regular"} className={book.isFeatured ? "text-sun" : "text-muted"} aria-hidden="true" />
              </button>
              <Button type="button" size="sm" variant="outline" busy={working} onClick={() => onAction(book.status === "published" ? "askUnpublish" : "publish", book)}>
                {book.status === "published" ? "Unpublish" : "Publish"}
              </Button>
              <Menu label={`More actions for ${book.title}`}>
                <MenuItem Icon={PencilSimple} to={`/admin/books/${book.id}`}>Edit</MenuItem>
                {book.physical && <MenuItem Icon={Package} onClick={() => onAction("stock", book)}>Update stock</MenuItem>}
                <MenuItem Icon={Copy} onClick={() => onAction("duplicate", book)}>Duplicate</MenuItem>
                <MenuItem Icon={ClockCounterClockwise} onClick={() => onAction("history", book)}>History</MenuItem>
                {book.status !== "archived" && <MenuItem Icon={Archive} onClick={() => onAction("askArchive", book)}>Archive</MenuItem>}
                <MenuDivider />
                <MenuItem Icon={Trash} danger onClick={() => onAction("askTrash", book)}>Move to trash</MenuItem>
              </Menu>
            </>
          )}
        </span>
      </td>
    </tr>
  );
}

export default function BooksPage() {
  const meta = useCatalogMeta();
  const [params, setParams] = useSearchParams();
  const filters = Object.fromEntries(FILTERS.map((k) => [k, params.get(k) || ""]));
  const key = params.toString();

  const [result, setResult] = useState(null);
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [notice, setNotice] = useState("");
  const [failure, setFailure] = useState(null);
  const [selected, setSelected] = useState([]);
  const [working, setWorking] = useState("");
  const [dialog, setDialog] = useState(null);
  const [search, setSearch] = useState(filters.search);
  const [bulk, setBulk] = useState("publish");
  const request = useRef(0);
  const row = useRowLink();

  /* replaceAll: start from an empty filter set (the stat tiles). Any new filter goes back to page 1. */
  const apply = useCallback((changes, replaceAll = false) => {
    setParams((current) => {
      const next = new URLSearchParams(replaceAll ? "" : current);
      if (!("page" in changes)) next.delete("page");
      for (const [k, v] of Object.entries(changes)) v ? next.set(k, v) : next.delete(k);
      return next;
    }, { replace: true });
    if (replaceAll) setSearch("");
  }, [setParams]);

  const load = useCallback(async () => {
    const mine = ++request.current;
    setLoading(true);
    try {
      const query = Object.fromEntries(new URLSearchParams(key));
      const [list, numbers] = await Promise.all([adminApi.books({ limit: 12, ...query }), adminApi.summary()]);
      if (mine !== request.current) return; // an older, slower answer
      setResult(list);
      setSummary(numbers);
      setLoadError(null);
      setSelected((ids) => ids.filter((id) => list.books.some((b) => b.id === id)));
      if (list.page > Math.max(1, list.pages)) apply({ page: String(Math.max(1, list.pages)) });
    } catch (error) {
      if (mine === request.current) setLoadError(error);
    } finally {
      if (mine === request.current) setLoading(false);
    }
  }, [key, apply]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { setSelected([]); }, [key]);
  useEffect(() => { document.title = `Books | ${PRODUCT.name} admin`; }, []);

  // Search as you type, without a request on every key.
  useEffect(() => {
    if (search.trim() === filters.search) return undefined;
    const timer = setTimeout(() => apply({ search: search.trim() }), 400);
    return () => clearTimeout(timer);
  }, [search, filters.search, apply]);

  const done = async (message) => { setNotice(message); await load(); };

  const perform = async (id, work) => {
    setWorking(id);
    setNotice("");
    setFailure(null);
    try { await work(); }
    catch (error) { setFailure(error); window.scrollTo({ top: 0, behavior: "smooth" }); }
    finally { setWorking(""); }
  };

  const onAction = (action, book, extra) => {
    if (["stock", "history", "delete", "askArchive", "askTrash", "askUnpublish"].includes(action)) return setDialog({ type: action, book });
    return perform(book.id, async () => {
      if (action === "format") {
        const r = await adminApi.setFormat(book.id, extra.format, extra.on);
        await done(`${book.title}: ${r.message}`);
      } else if (action === "feature" || action === "unfeature") {
        const r = await adminApi.bulkBooks([book.id], action);
        if (r.failed) throw new Error(r.results[0].message);
        await load();
      } else {
        const r = await adminApi.bookAction(book.id, action);
        await done(r.message);
      }
    });
  };

  const runBulk = () => {
    const go = () => perform("bulk", async () => {
      const r = await adminApi.bulkBooks(selected, bulk);
      const failed = r.results.filter((x) => !x.ok);
      setSelected([]);
      await done(r.done ? `${r.done} book${r.done > 1 ? "s" : ""} updated.` : "");
      if (failed.length) {
        setFailure({
          message: `${failed.length} could not be updated:`,
          issues: failed.map((f) => ({ path: f.id, message: `${result.books.find((b) => b.id === f.id)?.title || "A book"}: ${f.message}${f.issues ? ` (${f.issues.map((i) => i.message).join("; ")})` : ""}` })),
        });
      }
    });
    if (["trash", "archive", "unpublish"].includes(bulk)) setDialog({ type: "bulk", go });
    else go();
  };

  const books = result?.books || [];
  const filtering = FILTERS.some((k) => k !== "page" && k !== "sort" && filters[k]);
  const allSelected = books.length > 0 && selected.length === books.length;
  const confirm = (title, text, confirmLabel, work) => (
    <ConfirmDialog title={title} text={text} confirmLabel={confirmLabel} onConfirm={work} onClose={() => setDialog(null)} />
  );

  return (
    <div className="space-y-5">
      <PageHeader title={filters.trash ? "Products in trash" : "Products"} text="Your books, their prices, stock and what is on sale."
        actions={<Button to="/admin/books/new"><Plus size={16} weight="bold" aria-hidden="true" /> Add product</Button>} />

      <Stats summary={summary} filters={filters} apply={apply} />

      <Toast message={notice} onClose={() => setNotice("")} />
      {failure && <ErrorNote error={failure} />}
      {loadError && (
        <div className="space-y-2">
          <ErrorNote error={loadError} />
          <Button type="button" variant="outline" size="sm" onClick={load}>Try again</Button>
        </div>
      )}

      <section className="card overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 p-4">
          <SearchInput className="min-w-60 flex-1" label="Search products" placeholder="Title, author, ISBN or SKU" value={search} onChange={setSearch} />
          <Select className="w-full sm:w-36" hideLabel label="Status" value={filters.status} onChange={(v) => apply({ status: v })} options={[["", "Any status"], ...meta.statuses.map((s) => [s, humanize(s)])]} />
          <Select className="w-full sm:w-36" hideLabel label="Format" value={filters.format} onChange={(v) => apply({ format: v })} options={[["", "Any format"], ["physical", "Has printed"], ["digital", "Has digital"], ["both", "Has both"]]} />
          <Select className="w-full sm:w-36" hideLabel label="Type" value={filters.bookType} onChange={(v) => apply({ bookType: v })} options={[["", "Any type"], ...meta.bookTypes.map((t) => [t, humanize(t)])]} />
          <Select className="w-full sm:w-40" hideLabel label="Sort by" value={filters.sort || "position"} onChange={(v) => apply({ sort: v === "position" ? "" : v })} options={[["position", "Shop order"], ["newest", "Newest"], ["oldest", "Oldest"], ["updated", "Recently edited"], ["title", "Title A–Z"]]} />
          <ClearFilters count={FILTERS.filter((k) => k !== "page" && k !== "sort" && filters[k]).length} onClear={() => apply({}, true)} />
        </div>

        {loading && !result && <div className="border-t border-line"><TableSkeleton /></div>}
        {books.length > 0 && (
          <div className={`overflow-x-auto border-t border-line ${loading ? "opacity-60" : ""}`} aria-busy={loading}>
            <table className="table">
              <thead>
                <tr>
                  <th className="w-8"><input type="checkbox" aria-label="Select all on this page" checked={allSelected} onChange={() => setSelected(allSelected ? [] : books.map((b) => b.id))} /></th>
                  <th>Product</th><th>Status</th><th>Price</th><th>Stock</th><th>On sale</th><th className="!text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {books.map((book) => (
                  <BookRow key={book.id} row={row} book={book} working={working === book.id} onAction={onAction} selected={selected.includes(book.id)}
                    onSelect={() => setSelected((ids) => (ids.includes(book.id) ? ids.filter((i) => i !== book.id) : [...ids, book.id]))} />
                ))}
              </tbody>
            </table>
          </div>
        )}
        {!loading && !loadError && books.length === 0 && (
          <div className="border-t border-line">
            <Empty icon={Books} title={filtering ? "No products match" : "No products yet"} text={filtering ? "Try different words or clear the filters." : "Add your first book to get started."}>
              {!filtering && <Button to="/admin/books/new">Add product</Button>}
            </Empty>
          </div>
        )}
        <Pagination page={result?.page} pages={result?.pages} total={result?.total} onPage={(page) => apply({ page: String(page) })} />
      </section>

      <SelectionBar count={selected.length} onClear={() => setSelected([])}>
        {filters.trash
          ? <Button type="button" size="sm" busy={working === "bulk"} onClick={() => perform("bulk", async () => { const r = await adminApi.bulkBooks(selected, "restore"); setSelected([]); await done(`${r.done} restored.`); })}>Restore selected</Button>
          : (
            <>
              <Select hideLabel label="Action for selected products" className="w-40" value={bulk} onChange={setBulk} options={Object.entries(BULK)} />
              <Button type="button" size="sm" busy={working === "bulk"} onClick={runBulk}>Apply</Button>
            </>
          )}
      </SelectionBar>

      {dialog?.type === "stock" && <StockDialog book={dialog.book} current={dialog.book.physical.stock} onClose={() => setDialog(null)} onDone={() => done("Stock updated.")} />}
      {dialog?.type === "history" && <HistoryDialog book={dialog.book} onClose={() => setDialog(null)} />}
      {dialog?.type === "delete" && <DeleteDialog book={dialog.book} onClose={() => setDialog(null)} onDone={() => done("Book deleted for good.")} />}
      {dialog?.type === "askUnpublish" && confirm("Unpublish this book?", `“${dialog.book.title}” leaves the store and becomes a draft.`, "Unpublish", async () => done((await adminApi.bookAction(dialog.book.id, "unpublish")).message))}
      {dialog?.type === "askArchive" && confirm("Archive this book?", `“${dialog.book.title}” is retired from the store but kept in your records.`, "Archive", async () => done((await adminApi.bookAction(dialog.book.id, "archive")).message))}
      {dialog?.type === "askTrash" && confirm("Move to trash?", `“${dialog.book.title}” can be restored later.`, "Move to trash", async () => done((await adminApi.trashBook(dialog.book.id)).message))}
      {dialog?.type === "bulk" && confirm(`${BULK[bulk]} ${selected.length} book${selected.length > 1 ? "s" : ""}?`, "Each book is checked on its own.", BULK[bulk], dialog.go)}
    </div>
  );
}
