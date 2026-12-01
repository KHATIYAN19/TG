/* Choosing a bundle's books: each one shown with its cover and details, then put in order. */
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowSquareOut, ArrowUp, Check, Plus, Trash } from "@phosphor-icons/react";

import { ageText } from "../../lib/ages.js";
import { rupees } from "../../lib/money.js";
import { humanize } from "../../lib/text.js";
import { adminApi } from "../lib/api.js";
import Button from "../ui/Button.jsx";
import { Badge, Empty, SearchInput, TableSkeleton, Thumb } from "../ui/index.jsx";
import { ErrorNote } from "./dialogs.jsx";
import { StatusPill, StockPill } from "./Badges.jsx";

export const KIND_NAME = { physical: "printed", digital: "printable" };

/* Why a book can't go in this kind of set at all. A draft can: it only has to be published before the set is. */
export const cannotJoin = (book, kind) => {
  if (kind === "physical") return book.physical ? "" : "No printed copy is sold";
  if (!book.digital) return "No printable copy is sold";
  return book.digital.fileCount ? "" : "Its printable files are not uploaded";
};

const SHOWN = 20;

function Details({ book, kind, warn }) {
  const data = book[kind];
  const about = [book.authors?.join(", "), ageText(book), book.bookType && `${humanize(book.bookType)} book`, book.languages?.join(", "), book.pageCount && `${book.pageCount} pages`].filter(Boolean);
  return (
    <span className="min-w-0 flex-1 basis-40">
      <span className="block break-words text-[15px] font-semibold leading-snug">
        {book.title}
        <a href={`/admin/books/${book.id}`} target="_blank" rel="noreferrer" aria-label={`Open ${book.title} in a new tab`} className="ml-1.5 inline-block align-middle text-muted hover:text-primary"><ArrowSquareOut size={14} aria-hidden="true" /></a>
      </span>
      {about.length > 0 && <span className="block break-words text-[13px] text-muted">{about.join(" · ")}</span>}
      <span className="mt-1 flex flex-wrap items-center gap-1.5 text-[13px]">
        {data && <strong className="num">{data.isFree ? "Free" : rupees(data.pricePaise)}</strong>}
        {data?.mrpPaise > data?.pricePaise && <s className="num text-muted">{rupees(data.mrpPaise)}</s>}
        {kind === "physical" && data && <StockPill state={data.stockState} count={data.stock} />}
        {kind === "digital" && data && <Badge tone={data.fileCount ? "blue" : "red"}>{data.fileCount} file{data.fileCount === 1 ? "" : "s"}</Badge>}
        {book.status !== "published" && <StatusPill status={book.deletedAt ? "trash" : book.status} />}
        {book.soldIndividually === false && <Badge tone="purple">Only in bundles</Badge>}
        {warn && <Badge tone="red">{warn}</Badge>}
      </span>
    </span>
  );
}

/* The books in the set, in the order shoppers see them. */
export function ChosenBooks({ books, kind, onChange }) {
  const move = (from, to) => onChange((list) => {
    const next = [...list];
    next.splice(to, 0, ...next.splice(from, 1));
    return next;
  });
  const blocked = books.filter((b) => cannotJoin(b, kind));
  const icon = "grid h-9 w-9 place-items-center rounded-lg border border-field-line bg-surface hover:bg-surface-2 disabled:opacity-40";

  if (!books.length) return <p className="rounded-lg border border-dashed border-field-line p-4 text-center text-muted">No books yet. Add at least two from the list below.</p>;
  return (
    <div className="space-y-2">
      {blocked.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-danger-soft p-3 text-[13px] font-semibold text-danger">
          <span>{blocked.length} chosen book{blocked.length === 1 ? "" : "s"} can't be in a {KIND_NAME[kind]} set.</span>
          <Button type="button" size="sm" variant="dangerOutline" onClick={() => onChange((list) => list.filter((b) => !cannotJoin(b, kind)))}>Remove {blocked.length === 1 ? "it" : "them"}</Button>
        </div>
      )}
      <ol className="space-y-2">
        {books.map((book, i) => (
          <li key={book.id} className="flex flex-wrap items-start gap-3 rounded-lg border border-line p-3 sm:flex-nowrap">
            <span className="num w-5 shrink-0 pt-1 text-center text-[13px] font-bold text-muted">{i + 1}</span>
            <Thumb cover={book.cover} size="xl" />
            <Details book={book} kind={kind} warn={cannotJoin(book, kind) || (book.status !== "published" ? "Publish this book first" : "")} />
            <span className="ml-auto flex shrink-0 gap-1.5">
              <button type="button" className={icon} aria-label={`Move ${book.title} up`} disabled={i === 0} onClick={() => move(i, i - 1)}><ArrowUp size={16} aria-hidden="true" /></button>
              <button type="button" className={icon} aria-label={`Move ${book.title} down`} disabled={i === books.length - 1} onClick={() => move(i, i + 1)}><ArrowDown size={16} aria-hidden="true" /></button>
              <button type="button" className={`${icon} text-danger`} aria-label={`Remove ${book.title}`} onClick={() => onChange((list) => list.filter((b) => b.id !== book.id))}><Trash size={16} aria-hidden="true" /></button>
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/* The catalogue, searchable. "Ready only" hides what couldn't be published in this kind of set yet. */
export function BookPicker({ chosen, kind, max, onAdd, onRemove }) {
  const [search, setSearch] = useState("");
  const [typed, setTyped] = useState("");
  const [readyOnly, setReadyOnly] = useState(true);
  const [state, setState] = useState({ books: null, page: 1, pages: 1, total: 0, loading: true, error: null });
  const request = useRef(0);

  useEffect(() => {
    const timer = setTimeout(() => setSearch(typed.trim()), 350);
    return () => clearTimeout(timer);
  }, [typed]);

  const load = useCallback((page) => {
    const mine = ++request.current;
    setState((s) => ({ ...s, loading: true, error: null }));
    adminApi.books({ search, page, limit: SHOWN, sort: "title", ...(readyOnly ? { status: "published", format: kind } : {}) }).then(
      (r) => mine === request.current && setState((s) => ({ books: page > 1 ? [...(s.books || []), ...r.books] : r.books, page, pages: r.pages, total: r.total, loading: false, error: null })),
      (error) => mine === request.current && setState((s) => ({ ...s, loading: false, error }))
    );
  }, [search, readyOnly, kind]);
  useEffect(() => { load(1); }, [load]);

  const has = new Set(chosen.map((b) => b.id));
  const full = chosen.length >= max;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        {/* Enter must not send the whole form. */}
        <SearchInput label="Search books to add" placeholder="Search title, author, ISBN or SKU" value={typed} onChange={setTyped} onKeyDown={(e) => e.key === "Enter" && e.preventDefault()} className="min-w-56 flex-1" />
        <label className="flex items-center gap-2 font-medium"><input type="checkbox" checked={readyOnly} onChange={(e) => setReadyOnly(e.target.checked)} /> Ready to sell as {KIND_NAME[kind]} only</label>
      </div>
      {state.error && <ErrorNote error={state.error} />}
      {full && <p className="text-[13px] font-semibold text-danger">A bundle holds at most {max} books.</p>}
      <div className="max-h-[34rem] overflow-y-auto rounded-lg border border-line">
        {!state.books && !state.error && <TableSkeleton rows={4} />}
        {state.books?.length === 0 && !state.loading && <Empty title="No books found" text={readyOnly ? `Only published books with a ${KIND_NAME[kind]} copy are shown. Untick the box to see all.` : "Try another search."} />}
        <ul className={`divide-y divide-line ${state.loading ? "opacity-60" : ""}`}>
          {state.books?.map((book) => {
            const reason = cannotJoin(book, kind);
            const added = has.has(book.id);
            return (
              <li key={book.id} className={`flex flex-wrap items-start gap-3 p-3 sm:flex-nowrap ${added ? "bg-sky-soft" : ""}`}>
                <Thumb cover={book.cover} size="xl" />
                <Details book={book} kind={kind} warn={reason} />
                {added
                  ? <Button type="button" size="sm" variant="outline" className="ml-auto shrink-0" aria-label={`Remove ${book.title} from the bundle`} onClick={() => onRemove(book.id)}><Check size={14} weight="bold" aria-hidden="true" /> Added</Button>
                  : <Button type="button" size="sm" className="ml-auto shrink-0" aria-label={`Add ${book.title} to the bundle`} disabled={Boolean(reason) || full} onClick={() => onAdd(book)}><Plus size={14} weight="bold" aria-hidden="true" /> Add</Button>}
              </li>
            );
          })}
        </ul>
        {state.books && state.page < state.pages && (
          <div className="border-t border-line p-3 text-center">
            <Button type="button" size="sm" variant="outline" busy={state.loading} onClick={() => load(state.page + 1)}>Show more ({state.total - state.books.length} left)</Button>
          </div>
        )}
      </div>
    </div>
  );
}
