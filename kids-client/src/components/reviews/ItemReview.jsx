import { useState } from "react";
import { SealCheck, Star } from "@phosphor-icons/react";

import Stars from "../store/Stars.jsx";
import Button from "../ui/Button.jsx";
import ReviewForm from "./ReviewForm.jsx";

/*
  The review box next to a bought book. A review is written once: after posting, the buyer sees it
  but can't change it. onSave({ rating, comment }) must return the saved review.
*/
export default function ItemReview({ review, onSave, kind = "book", name }) {
  const [saved, setSaved] = useState(review);
  const [open, setOpen] = useState(false);

  if (saved) {
    return (
      <div role="status" className="rounded-2xl bg-mint-soft px-3 py-2.5">
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="flex items-center gap-1 text-sm font-extrabold text-success"><SealCheck size={18} weight="fill" aria-hidden="true" /> Your review</span>
          <Stars value={saved.rating} size={18} />
        </p>
        {saved.comment && <p className="mt-1 whitespace-pre-line break-words text-sm [overflow-wrap:anywhere]">{saved.comment}</p>}
      </div>
    );
  }
  if (open) {
    return (
      <div className="rounded-2xl border-2 border-sun p-3">
        <ReviewForm onSave={async (fields) => setSaved(await onSave(fields))} />
        <Button type="button" variant="outline" block className="mt-2" onClick={() => setOpen(false)}>Not now</Button>
      </div>
    );
  }
  return (
    <Button type="button" block onClick={() => setOpen(true)}>
      <Star size={22} weight="fill" aria-hidden="true" /> Rate and review {name || `this ${kind}`}
    </Button>
  );
}
