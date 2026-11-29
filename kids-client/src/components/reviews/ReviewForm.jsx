import { useId, useState } from "react";
import { Star } from "@phosphor-icons/react";

import { useSubmit } from "../../hooks/useSubmit.js";
import Alert from "../ui/Alert.jsx";
import Button from "../ui/Button.jsx";

const WORDS = ["", "Poor", "Fair", "Good", "Very good", "Excellent"];

/* Five big stars to tap, and an optional comment. `onSave({ rating, comment })` sends it. */
export default function ReviewForm({ onSave }) {
  const id = useId();
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const { busy, errors, failure, run } = useSubmit();

  const submit = (event) => {
    event.preventDefault();
    run(() => onSave({ rating, comment: comment.trim() }), rating ? {} : { rating: "Choose a star rating" });
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-3">
      <fieldset>
        <legend className="text-sm font-bold">Your rating {rating > 0 && <span className="text-muted">· {WORDS[rating]}</span>}</legend>
        <div className="mt-1 flex gap-1">
          {[1, 2, 3, 4, 5].map((n) => (
            <label key={n} className="cursor-pointer rounded-lg focus-within:ring-2 focus-within:ring-primary">
              <input type="radio" name={`${id}-rating`} value={n} checked={rating === n} onChange={() => setRating(n)} className="sr-only" aria-invalid={errors.rating ? "true" : undefined} />
              <span className="grid h-12 w-12 place-items-center">
                <Star size={36} weight={n <= rating ? "fill" : "regular"} className={n <= rating ? "text-sun" : "text-field-line"} aria-hidden="true" />
              </span>
              <span className="sr-only">{n} star{n > 1 ? "s" : ""}</span>
            </label>
          ))}
        </div>
        {errors.rating && <p role="alert" className="text-sm font-bold text-danger">{errors.rating}</p>}
      </fieldset>
      <div>
        <label htmlFor={id} className="mb-1.5 flex justify-between text-sm font-bold">
          <span>Comment <span className="font-semibold text-muted">(optional)</span></span>
          <span className="font-semibold text-muted" aria-hidden="true">{comment.length}/1000</span>
        </label>
        <textarea id={id} rows={3} maxLength={1000} className="field h-auto py-3" placeholder="What did your child enjoy?" value={comment} onChange={(e) => setComment(e.target.value)} />
        <p className="mt-1 text-xs text-muted">Shown publicly with your first name and last initial. Please don't include your child's details.</p>
      </div>
      {failure && <Alert retryAfter={failure.retryAfter}>{failure.message}</Alert>}
      <p className="text-center text-xs font-bold">Please check it: a review can't be changed after posting.</p>
      <Button variant="cta" block busy={busy}>Post review</Button>
    </form>
  );
}
