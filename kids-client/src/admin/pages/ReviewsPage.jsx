/* Reviews by product: choose a book on the left, see its score and every review on the right. */
import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowLeft, ChatsCircle, SealCheck, Star } from "@phosphor-icons/react";

import Stars from "../../components/store/Stars.jsx";
import { PRODUCT } from "../../config/product.js";
import { useSubmit } from "../../hooks/useSubmit.js";
import { ErrorNote } from "../components/dialogs.jsx";
import { Select, TextArea } from "../components/fields.jsx";
import { adminApi } from "../lib/api.js";
import Button from "../ui/Button.jsx";
import Modal from "../ui/Modal.jsx";
import { Avatar, Badge, date, Empty, PageHeader, Pagination, SearchInput, Spinner, Thumb } from "../ui/index.jsx";

const SORTS = {
  most: ["Most reviewed", (a, b) => b.count - a.count],
  best: ["Highest rated", (a, b) => b.average - a.average || b.count - a.count],
  worst: ["Lowest rated", (a, b) => (a.count ? a.average : 9) - (b.count ? b.average : 9)],
  title: ["Title A–Z", (a, b) => a.title.localeCompare(b.title)],
};

function ProductList({ books, selected, onSelect }) {
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState("most");
  const shown = books.filter((b) => b.title.toLowerCase().includes(search.trim().toLowerCase())).sort(SORTS[sort][1]);
  return (
    <section aria-label="Products" className="card overflow-hidden">
      <div className="space-y-2 border-b border-line p-3">
        <SearchInput label="Find a product" value={search} onChange={setSearch} />
        <Select hideLabel label="Sort products" value={sort} onChange={setSort} options={Object.entries(SORTS).map(([id, [text]]) => [id, text])} />
      </div>
      <ul className="max-h-[70dvh] divide-y divide-line overflow-y-auto">
        <li>
          <button type="button" aria-pressed={!selected} onClick={() => onSelect("")} className={`flex w-full items-center gap-3 px-3 py-2.5 text-left ${!selected ? "bg-sky-soft" : "hover:bg-surface-2"}`}>
            <span className="grid h-12 w-9 shrink-0 place-items-center rounded bg-surface-2"><ChatsCircle size={18} aria-hidden="true" /></span>
            <span className="font-bold">All reviews</span>
          </button>
        </li>
        {shown.map((b) => (
          <li key={b.bookId}>
            <button type="button" aria-pressed={selected === b.bookId} onClick={() => onSelect(b.bookId)} className={`flex w-full items-center gap-3 px-3 py-2.5 text-left ${selected === b.bookId ? "bg-sky-soft" : "hover:bg-surface-2"}`}>
              <Thumb cover={b.cover} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{b.title}</span>
                <span className="flex items-center gap-1 text-[13px] text-muted">
                  <Star size={13} weight="fill" className="text-sun" aria-hidden="true" /> {b.count ? b.average.toFixed(1) : "—"} · {b.count} review{b.count === 1 ? "" : "s"}{b.hidden ? ` · ${b.hidden} hidden` : ""}
                </span>
              </span>
            </button>
          </li>
        ))}
        {books.length === 0 && <li className="px-3 py-6 text-center text-muted">No product has a review yet.</li>}
      </ul>
    </section>
  );
}

/* The score and how the stars are spread. A bar filters the list to that many stars. */
function Scorecard({ id, version, rating, onRating }) {
  const [data, setData] = useState(null);
  const [failure, setFailure] = useState(null);
  useEffect(() => { let current = true; adminApi.bookReviewSummary(id).then((r) => { if (current) { setData(r); setFailure(null); } }, (e) => current && setFailure(e)); return () => { current = false; }; }, [id, version]);

  if (failure) return <ErrorNote error={failure} />;
  if (!data || data.book.bookId !== id) return <div className="card"><Spinner label="Loading the product" /></div>;
  const { book, stars } = data;
  const top = Math.max(1, ...stars.map((s) => s.count));

  return (
    <section aria-label="Rating summary" className="card p-5">
      <div className="flex gap-4">
        <Thumb cover={book.cover} size="xl" />
        <div className="min-w-0">
          <h2 className="break-words text-lg font-bold">{book.title}</h2>
          <Link to={`/admin/${book.kind === "product" ? "products" : "books"}/${book.bookId}`} className="link text-[13px]">Open {book.kind || "book"}</Link>
        </div>
      </div>
      <div className="mt-4 grid gap-4 sm:grid-cols-[10rem_minmax(0,1fr)]">
        <div className="flex flex-col items-center justify-center gap-1 rounded-xl bg-surface-2 p-4 text-center">
          <p className="num text-5xl font-bold leading-none">{book.count ? book.average.toFixed(1) : "—"}</p>
          <Stars value={book.average} size={18} />
          <p className="text-[13px] text-muted">{book.count} review{book.count === 1 ? "" : "s"}</p>
        </div>
        <ul aria-label="Reviews by stars" className="space-y-1">
          {stars.map((s) => (
            <li key={s.stars}>
              <button type="button" aria-pressed={rating === String(s.stars)} onClick={() => onRating(rating === String(s.stars) ? "" : String(s.stars))} className={`flex w-full items-center gap-2 rounded px-1 py-0.5 ${rating === String(s.stars) ? "bg-sky-soft" : "hover:bg-surface-2"}`}>
                <span className="flex w-9 items-center gap-0.5 font-semibold">{s.stars} <Star size={12} weight="fill" className="text-sun" aria-label="stars" /></span>
                <span className="h-3 flex-1 overflow-hidden rounded-full bg-surface-2"><span className="block h-full rounded-full bg-sun" style={{ width: `${(s.count / top) * 100}%` }} /></span>
                <span className="w-24 text-right text-[13px] tabular-nums text-muted">{s.count} ({book.count ? Math.round((s.count / book.count) * 100) : 0}%)</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
      <p className="mt-3 border-t border-line pt-3 text-[13px] text-muted">{book.verified} from verified buyers · {book.written} with a comment · {book.hidden} hidden (not counted)</p>
    </section>
  );
}

function EditReview({ review, onDone, onClose }) {
  const [comment, setComment] = useState(review.comment);
  const [rating, setRating] = useState(review.rating);
  const { busy, errors, failure, run } = useSubmit();
  const changed = review.originalComment !== null || review.originalRating !== null;

  const submit = (e) => {
    e.preventDefault();
    run(async () => {
      await adminApi.updateReview(review.id, { comment: comment.trim(), ...(rating !== review.rating ? { rating } : {}) });
      onDone();
      onClose();
    });
  };

  return (
    <Modal title="Edit review" onClose={onClose}>
      <form noValidate className="space-y-3" onSubmit={submit}>
        <fieldset disabled={!review.starsEditable}>
          <legend className="font-semibold">Stars: {rating} of 5</legend>
          <div className="mt-1 flex gap-1">
            {[1, 2, 3, 4, 5].map((n) => (
              <label key={n} className={`rounded focus-within:ring-2 focus-within:ring-primary ${review.starsEditable ? "cursor-pointer" : "opacity-60"}`}>
                <input type="radio" name="rating" value={n} checked={rating === n} onChange={() => setRating(n)} className="sr-only" />
                <span className="grid h-10 w-10 place-items-center"><Star size={28} weight={n <= rating ? "fill" : "regular"} className={n <= rating ? "text-sun" : "text-field-line"} aria-hidden="true" /></span>
                <span className="sr-only">{n} star{n > 1 ? "s" : ""}</span>
              </label>
            ))}
          </div>
          <p className="mt-1 text-[13px] text-muted">{review.starsEditable ? "Test purchase: you can change the stars." : "Real purchase: the stars stay as the buyer gave them."}</p>
        </fieldset>
        <TextArea label="Comment" rows={5} max={1000} value={comment} onChange={setComment} error={errors.comment} />
        <p className="text-[13px] text-muted">A changed review shows “Edited by the store” in the shop.</p>
        {changed && (
          <p className="rounded-lg bg-sun-soft p-3">
            <strong>Buyer gave:</strong> {review.originalRating ?? review.rating} stars, {review.originalComment || "no comment"}
            <button type="button" className="link ml-2" onClick={() => { setComment(review.originalComment ?? review.comment); if (review.starsEditable) setRating(review.originalRating ?? review.rating); }}>Restore</button>
          </p>
        )}
        {failure && <ErrorNote error={failure} />}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>Close</Button>
          <Button busy={busy}>Save review</Button>
        </div>
      </form>
    </Modal>
  );
}

export default function ReviewsPage() {
  const [params, setParams] = useSearchParams();
  const bookId = params.get("book") || "";
  const [filters, setFilters] = useState({ search: "", rating: "", show: "", page: 1 });
  const [books, setBooks] = useState(null);
  const [data, setData] = useState(null);
  const [failure, setFailure] = useState(null);
  const [editing, setEditing] = useState(null);
  const [version, setVersion] = useState(0); // bumps after a change, so figures are asked for again

  useEffect(() => { document.title = `Reviews | ${PRODUCT.name} admin`; }, []);
  useEffect(() => { adminApi.bookRatings().then((r) => setBooks(r.books), setFailure); }, [version]);
  const load = useCallback(() => adminApi.reviews({ ...filters, bookId }), [filters, bookId]);
  useEffect(() => {
    let current = true;
    const timer = setTimeout(() => load().then((r) => { if (current) { setData(r); setFailure(null); } }, (e) => current && setFailure(e)), 250);
    return () => { current = false; clearTimeout(timer); };
  }, [load, version]);

  const select = (id) => { setParams(id ? { book: id } : {}); setFilters({ search: "", rating: "", show: "", page: 1 }); setData(null); };
  const filter = (changes) => setFilters((f) => ({ ...f, ...changes, page: 1 }));
  const refresh = () => setVersion((v) => v + 1);
  const hide = async (review) => {
    try { await adminApi.updateReview(review.id, { hidden: !review.hidden }); refresh(); } catch (error) { setFailure(error); }
  };

  return (
    <div className="space-y-5">
      <PageHeader title="Reviews" text="What buyers said, product by product. Hiding a review takes it out of the product's score." />
      {failure && <ErrorNote error={failure} />}

      <div className="grid items-start gap-4 lg:grid-cols-[19rem_minmax(0,1fr)]">
        {/* On phones the list gives way to the chosen product. */}
        <div className={`lg:sticky lg:top-20 ${bookId ? "hidden lg:block" : ""}`}>
          {books ? <ProductList books={books} selected={bookId} onSelect={select} /> : !failure && <div className="card"><Spinner label="Loading products" /></div>}
        </div>

        <div className="min-w-0 space-y-4">
          {bookId && <Button type="button" variant="outline" size="sm" className="lg:!hidden" onClick={() => select("")}><ArrowLeft size={14} aria-hidden="true" /> All products</Button>}
          {bookId && <Scorecard id={bookId} version={version} rating={filters.rating} onRating={(rating) => filter({ rating })} />}

          <section aria-label="Reviews" className="card overflow-hidden">
            <div className="grid gap-2 border-b border-line p-3 sm:grid-cols-4">
              <SearchInput className="sm:col-span-2" label="Search name, email or comment" value={filters.search} onChange={(search) => filter({ search })} />
              <Select hideLabel label="Stars" value={filters.rating} onChange={(rating) => filter({ rating })} options={[["", "Any stars"], ...["5", "4", "3", "2", "1"].map((n) => [n, `${n} stars`])]} />
              <Select hideLabel label="Visibility" value={filters.show} onChange={(show) => filter({ show })} options={[["", "Shown and hidden"], ["visible", "Shown"], ["hidden", "Hidden"]]} />
            </div>
            {!data && !failure && <Spinner label="Loading reviews" />}
            <ul className="divide-y divide-line">
              {data?.reviews.map((r) => (
                <li key={r.id} className={`flex gap-4 px-5 py-5 ${r.hidden ? "bg-surface-2" : ""}`}>
                  <Avatar name={r.name} />
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-1"><strong>{r.name}</strong><Stars value={r.rating} size={15} /><span className="ml-auto text-xs text-muted">{date(r.date)}</span></p>
                    <p className="break-all text-[13px] text-muted">{r.email}</p>
                    {!bookId && <button type="button" className="link text-left" onClick={() => select(r.bookId)}>{r.book}</button>}
                    <p className={`whitespace-pre-line break-words [overflow-wrap:anywhere] ${r.comment ? "" : "italic text-muted"}`}>{r.comment || "No written comment"}</p>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {r.verified && <Badge plain tone="green"><SealCheck size={12} weight="fill" aria-hidden="true" /> Verified purchase</Badge>}
                      {r.editedByStore && <Badge tone="amber">Edited</Badge>}
                      {r.starsEditable && <Badge tone="purple">Test purchase</Badge>}
                      {r.hidden && <Badge tone="red">Hidden</Badge>}
                      <span className="ml-auto flex gap-1.5">
                        <Button type="button" size="sm" variant="outline" onClick={() => setEditing(r)}>Edit</Button>
                        <Button type="button" size="sm" variant={r.hidden ? "primary" : "dangerOutline"} onClick={() => hide(r)}>{r.hidden ? "Show again" : "Hide"}</Button>
                      </span>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
            {data?.reviews.length === 0 && <Empty icon={ChatsCircle} title="No reviews found" text="Try other filters." />}
            <Pagination page={data?.page} pages={data?.pages} total={data?.total} onPage={(page) => setFilters((f) => ({ ...f, page }))} />
          </section>
        </div>
      </div>
      {editing && <EditReview review={editing} onDone={refresh} onClose={() => setEditing(null)} />}
    </div>
  );
}
