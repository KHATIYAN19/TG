/* The frame every order card shares, parcel or download: status, what was bought, then its buttons. */
import { CaretDown, Receipt } from "@phosphor-icons/react";

import Button from "../ui/Button.jsx";

export const Card = ({ children }) => <article className="overflow-hidden rounded-2xl border border-line bg-surface shadow-card sm:rounded-3xl">{children}</article>;

/* `tone` and `dot` colour the strip, so the state of an order can be read at a glance. */
export function CardStatus({ Icon, tone, dot, label, title, text, heading: Heading = "h2" }) {
  return (
    <div className={`flex items-start gap-3 px-3 py-3 sm:px-5 sm:py-4 ${tone}`}>
      <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-full ${dot}`}><Icon size={22} weight="fill" aria-hidden="true" /></span>
      <div className="min-w-0 flex-1">
        <p className="text-[0.68rem] font-extrabold uppercase tracking-wider text-muted">{label}</p>
        <Heading className="break-words text-lg font-semibold leading-snug">{title}</Heading>
        {text && <p className="mt-0.5 text-sm leading-snug">{text}</p>}
      </div>
    </div>
  );
}

/* The main button of a card opens everything else; `extra` is the one other thing worth doing now. */
export function CardFoot({ open, onToggle, panel, extra }) {
  return (
    <div className="flex gap-2 [&>*]:min-w-0 [&>*]:flex-1">
      <Button type="button" variant="outline" size="sm" className="!min-h-11" aria-expanded={open} aria-controls={panel} onClick={onToggle}>
        <Receipt size={18} weight="duotone" aria-hidden="true" /> {open ? "Hide details" : "Details"}
        <CaretDown size={14} weight="bold" className={`transition-transform ${open ? "rotate-180" : ""}`} aria-hidden="true" />
      </Button>
      {!open && extra}
    </div>
  );
}
