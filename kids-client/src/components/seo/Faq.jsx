/* Questions that open to their answer. Closed answers stay in the page, so they can be found and quoted. */
import { Link } from "react-router-dom";
import { CaretDown } from "@phosphor-icons/react";

export default function Faq({ items }) {
  return (
    <div className="space-y-3">
      {items.map(({ q, a, link }) => (
        <details key={q} className="card group p-0">
          <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 px-5 py-3 [&::-webkit-details-marker]:hidden">
            <h3 className="min-w-0 break-words font-display text-base font-semibold sm:text-lg">{q}</h3>
            <CaretDown size={18} weight="bold" className="shrink-0 text-primary transition group-open:rotate-180" aria-hidden="true" />
          </summary>
          <div className="space-y-2 px-5 pb-5">
            <p className="break-words leading-7">{a}</p>
            {link && <Link to={link[1]} className="link inline-block text-sm">{link[0]}</Link>}
          </div>
        </details>
      ))}
    </div>
  );
}
