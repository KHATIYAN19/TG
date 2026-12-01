/* Explains printable books in three steps, in the shop's brightest colours. */
import { ArrowRight, DownloadSimple, Printer, ShoppingBag } from "@phosphor-icons/react";

import Button from "../ui/Button.jsx";

const STEPS = [
  [ShoppingBag, "Pick and pay", "Buy one now, or add it to your cart"],
  [DownloadSimple, "Download at once", "No parcel and no delivery charge"],
  [Printer, "Print and enjoy", "At home or at a print shop"],
];

export default function PrintableBanner({ action, to, onAction, className = "mb-8" }) {
  return (
    <section aria-label="About printable books" className={`relative overflow-hidden rounded-[1.75rem] bg-gradient-to-br from-grape-soft via-sun-soft to-mint-soft p-4 sm:rounded-[2rem] sm:p-8 ${className}`}>
      <span aria-hidden="true" className="float absolute -right-8 -top-8 h-32 w-32 rounded-full bg-sun opacity-40" />
      <span aria-hidden="true" className="float-late absolute -bottom-10 right-24 h-24 w-24 rounded-full bg-coral opacity-30" />
      <div className="relative">
        <p className="inline-flex items-center gap-2 rounded-full bg-surface px-3 py-1.5 text-sm font-extrabold text-primary shadow-card"><Printer size={18} weight="duotone" aria-hidden="true" /> Printable books</p>
        <h2 className="mt-3 text-xl font-bold sm:text-3xl">Start the story in minutes</h2>
        <ol className="mt-4 grid gap-2 sm:gap-3 md:grid-cols-3">
          {STEPS.map(([Icon, title, text]) => (
            <li key={title} className="flex items-center gap-3 rounded-2xl bg-surface p-3 shadow-card md:flex-col md:items-start lg:flex-row lg:items-center">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-grape-soft text-primary"><Icon size={24} weight="duotone" aria-hidden="true" /></span>
              <span className="min-w-0"><strong className="block font-display font-semibold leading-tight">{title}</strong><span className="text-sm text-muted">{text}</span></span>
            </li>
          ))}
        </ol>
        {action && <Button {...(to ? { to } : { type: "button", onClick: onAction })} variant="primary" className="mt-4 w-full sm:mt-5 sm:w-auto">{action} <ArrowRight size={18} weight="bold" aria-hidden="true" /></Button>}
      </div>
    </section>
  );
}
