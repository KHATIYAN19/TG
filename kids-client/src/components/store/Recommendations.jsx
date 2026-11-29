import { useEffect, useState } from "react";

import { storeApi } from "../../api/store.js";
import { SectionHeading } from "../ui/PageHero.jsx";
import BookTile from "./BookTile.jsx";

/* A few books to look at next. Shows nothing when there is nothing to suggest. */
export default function Recommendations({ like = "", title = "You may also like", className = "mt-12" }) {
  const [books, setBooks] = useState([]);

  useEffect(() => {
    let current = true;
    storeApi.recommendations(like).then((r) => current && setBooks(r.books), () => {});
    return () => { current = false; };
  }, [like]);

  if (!books.length) return null;
  return (
    <section className={className} aria-label={title}>
      <SectionHeading eyebrow="More to read" title={title} />
      <ul className="tile-grid">{books.map((b) => <BookTile key={b.slug} book={b} />)}</ul>
    </section>
  );
}
