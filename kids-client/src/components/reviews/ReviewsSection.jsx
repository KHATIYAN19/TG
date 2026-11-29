import { useCallback, useEffect, useState } from "react";
import { SealCheck, Star } from "@phosphor-icons/react";

import { checkoutApi, reviewsApi } from "../../api/checkout.js";
import { storeApi } from "../../api/store.js";
import { useAuth } from "../../auth/AuthContext.jsx";
import { orderWithBook } from "../../lib/orderKeys.js";
import Stars, { ratingCount } from "../store/Stars.jsx";
import ItemReview from "./ItemReview.jsx";

const day = (d) => new Date(d).toLocaleDateString("en-IN", { dateStyle: "medium" });

/*
  Whether this visitor bought the book, and how to save their review: through their account,
  or (without one) through an order made on this device. Nothing is returned for non-buyers.
*/
function useMyReview(slug, kind) {
  const { status } = useAuth();
  const [mine, setMine] = useState(null);

  useEffect(() => {
    if (status === "loading") return undefined;
    let current = true;
    setMine(null);

    const fromAccount = async () => {
      if (status !== "authed") return null;
      const r = await reviewsApi.mine(slug, kind);
      return r.canReview || r.review ? { review: r.review, save: (fields) => reviewsApi.save({ slug, kind, ...fields }) } : null;
    };
    // This device remembers digital books only. Products are rated from the order itself.
    const fromDevice = async () => {
      const order = kind === "book" ? orderWithBook(slug) : null;
      if (!order) return null;
      const { state, order: view } = await checkoutApi.verify(order.orderId, order.key);
      const item = state === "paid" && view.items.find((i) => i.bookSlug === slug);
      return item && (item.canReview || item.review) ? { review: item.review, save: (fields) => checkoutApi.review(order.orderId, order.key, { slug, ...fields }) } : null;
    };

    fromAccount().catch(() => null).then((found) => found || fromDevice()).then((found) => current && setMine(found), () => {});
    return () => { current = false; };
  }, [status, slug, kind]);

  return mine;
}

function Summary({ rating }) {
  return (
    <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-3 rounded-3xl bg-sun-soft p-5 text-center sm:p-6">
      <p className="flex items-center gap-1.5 text-5xl font-extrabold">
        {rating.average.toFixed(1)} <Star size={38} weight="fill" className="text-cta" aria-label="out of 5 stars" />
      </p>
      <div>
        <Stars value={rating.average} size={26} />
        <p className="font-bold">{ratingCount(rating.count)}</p>
      </div>
      {rating.verified > 0 && (
        <p className="inline-flex items-center gap-1.5 rounded-full bg-surface px-3 py-1.5 text-sm font-extrabold text-success">
          <SealCheck size={20} weight="fill" aria-hidden="true" /> {rating.verified.toLocaleString("en-IN")} verified {rating.verified === 1 ? "buyer" : "buyers"}
        </p>
      )}
    </div>
  );
}

const Review = ({ review }) => (
  <li className="card p-4">
    <p className="flex flex-wrap items-center gap-2">
      <span className="inline-flex items-center gap-1 rounded-lg bg-cta px-2 py-1 text-sm font-extrabold leading-none text-on-cta">{review.rating} <Star size={14} weight="fill" aria-label="stars" /></span>
      <strong className="text-sm">{review.name}</strong>
      <span className="ml-auto text-xs text-muted">{day(review.date)}</span>
    </p>
    {review.comment && <p className="mt-2 whitespace-pre-line break-words [overflow-wrap:anywhere]">{review.comment}</p>}
    {review.editedByStore && <p className="mt-1 text-xs italic text-muted">Edited by the store</p>}
    {review.verified && <p className="mt-2 flex items-center gap-1 text-sm font-extrabold text-success"><SealCheck size={18} weight="fill" aria-hidden="true" /> Verified purchase</p>}
  </li>
);

/*
  Rating totals when there are ratings, written reviews when the admin switched them on,
  and a review box for buyers. With none of these, the section isn't there at all.
*/
export default function ReviewsSection({ slug, kind = "book", rating, showReviews, reviewsShown, onRating }) {
  // The book already carries its saved totals. The reviews are asked for only if this page lists them.
  const [data, setData] = useState({ rating, showReviews, reviewsShown, reviews: [] });
  const mine = useMyReview(slug, kind);

  const load = useCallback(
    () => storeApi.reviews(slug, kind).then((r) => { setData(r); onRating?.(r.rating); }, () => {}),
    [slug, kind, onRating]
  );
  useEffect(() => { if (showReviews) load(); }, [showReviews, load]);

  /* The answer to a new review already holds the new totals, so nothing is asked for again. */
  const posted = ({ review, rating: totals }) => {
    setData((d) => ({
      ...d,
      rating: totals || d.rating,
      reviews: d.showReviews ? [review, ...d.reviews].slice(0, d.reviewsShown) : d.reviews,
    }));
    if (totals) onRating?.(totals);
    return review;
  };

  const rated = data.rating?.count > 0;
  // A "Rate it" link ends in #reviews, but the section only exists once loaded.
  const ready = Boolean(mine);
  useEffect(() => {
    if (ready && window.location.hash === "#reviews") document.getElementById("reviews")?.scrollIntoView();
  }, [ready]);
  if (!rated && !mine) return null;

  return (
    <section id="reviews" className="mx-auto mt-14 max-w-3xl scroll-mt-24 space-y-4">
      <h2 className="text-center text-2xl font-extrabold sm:text-3xl">{rated ? "Ratings and reviews" : `Rate your ${kind}`}</h2>
      {rated && <Summary rating={data.rating} />}
      {mine && (
        <div className="card space-y-3 p-4">
          <p className="flex items-center gap-1.5 font-extrabold text-success"><SealCheck size={22} weight="fill" aria-hidden="true" /> You bought this {kind}</p>
          <ItemReview kind={kind} review={mine.review} onSave={async (fields) => posted(await mine.save(fields))} />
        </div>
      )}
      {data.showReviews && data.reviews.length > 0 && <ul className="space-y-3">{data.reviews.map((r) => <Review key={r.id} review={r} />)}</ul>}
    </section>
  );
}
