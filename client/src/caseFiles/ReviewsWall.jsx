import { useEffect, useRef, useState } from "react";
import { getReviews, peekReviews } from "./reviewsData";
import "./reviews.css";

const useWall = () => {
  const [wall, setWall] = useState(peekReviews);
  useEffect(() => {
    let live = true;
    getReviews().then((r) => live && setWall(r));
    return () => {
      live = false;
    };
  }, []);
  return wall;
};
export const useReviews = () => useWall().data;

const Stars = ({ n }) => (
  <span className="rw-stars" role="img" aria-label={`${n} out of 5 stars`}>
    {"★".repeat(n)}
    <i>{"★".repeat(5 - n)}</i>
  </span>
);

/* The button near the top of /cases. Nothing shows until there is at least one published review. */
export function ReviewsJump() {
  const reviews = useReviews();
  if (!reviews.length) return null;
  return (
    <a className="rw-jump" href="#reviews">
      <span aria-hidden="true">🕵️</span>
      <span>
        <b>The witnesses have talked.</b> Read the statements
      </span>
      <span aria-hidden="true">↓</span>
    </a>
  );
}

/* Index cards pinned to the evidence board. Hidden when there is nothing to show. */
export default function ReviewsWall() {
  const { data: reviews, more } = useWall();
  const ref = useRef(null);
  useEffect(() => {
    const cards = ref.current?.querySelectorAll(".rw-card");
    if (!cards?.length) return;
    if (!("IntersectionObserver" in window)) return cards.forEach((c) => c.classList.add("rw-in"));
    const io = new IntersectionObserver((entries) => entries.forEach((e) => e.isIntersecting && (e.target.classList.add("rw-in"), io.unobserve(e.target))), { threshold: 0.15 });
    cards.forEach((c) => io.observe(c));
    return () => io.disconnect();
  }, [reviews]);

  if (!reviews.length) return null;
  const cards = reviews;
  return (
    <section className="rw" id="reviews" aria-labelledby="rw-h" ref={ref}>
      <div className="cf-wrap">
        <p className="rw-stamp" aria-hidden="true">Witness statements</p>
        <h2 id="rw-h" className="rw-h">Everyone has an alibi. <em>These people gave a statement.</em></h2>
        <ul className="rw-board">
          {cards.map((r, i) => (
            <li key={r.id} className="rw-card" style={{ "--tilt": `${[-1.6, 1.2, -0.8, 1.8, -1.2, 0.9][i % 6]}deg`, "--delay": `${(i % 3) * 90}ms` }}>
              <span className="rw-pin" aria-hidden="true" />
              <p className="rw-no">Statement no. {String(i + 1).padStart(2, "0")}</p>
              <Stars n={r.stars} />
              <blockquote>“{r.comment}”</blockquote>
              <p className="rw-who">
                <span>Witness:</span> {r.name}
              </p>
            </li>
          ))}
        </ul>
        {more.show && (
          <div className="rw-more" role="note">
            <span className="rw-more-n" aria-hidden="true">+ MORE</span>
            <p className="rw-more-h">The evidence pile keeps growing.</p>
            <p className="rw-more-t">
              Many more detectives cracked a case and put a statement on record
              {more.fiveStar && (
                <>
                  , and plenty of them gave it <span className="rw-more-stars" aria-label="5 stars">★★★★★</span>
                </>
              )}
              . Case closed? Not until you try one.
            </p>
          </div>
        )}
      </div>
    </section>
  );
}
