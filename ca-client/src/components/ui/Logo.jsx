import { useMeta } from "../../config/MetaProvider.jsx";

/*
  The main site's brand style: second part in teal, last word as a yellow tag.
  Works for any product name: "Target Trek CA" -> Target | Trek | [CA]
*/
const split = (name) => {
  const words = name.trim().split(/\s+/);
  const tag = words.length > 2 ? words.pop() : "";
  const first = words.shift();
  return { first, rest: words.join(" "), tag };
};

export default function Logo({ onPanel = false }) {
  const { productName } = useMeta();
  const { first, rest, tag } = split(productName);
  return (
    <span className="inline-flex min-w-0 items-center gap-2.5" aria-label={productName} role="img">
      <img src="/brand/target-trek-logo.jpg" alt="" width="38" height="38" className="h-[38px] w-[38px] shrink-0 rounded-[10px] border border-line bg-surface object-cover" />
      <span className="flex min-w-0 flex-col leading-none" aria-hidden="true">
        <span className={`font-display text-lg font-bold tracking-[-0.04em] xs:text-[21px] ${onPanel ? "text-panel-ink" : "text-ink"}`}>
          {first} {rest && <b className={onPanel ? "" : "text-primary"}>{rest}</b>}
        </span>
        {tag && (
          <span className="mt-1 self-end rounded-[3px] bg-mark px-1.5 py-px text-[9px] font-extrabold uppercase tracking-[0.18em] text-mark-ink">{tag}</span>
        )}
      </span>
    </span>
  );
}
