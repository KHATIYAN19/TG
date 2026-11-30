/*
  The look of a printable book everywhere: its cover as the top sheet of a small stack of paper,
  so a parent can tell it apart from a printed one at a glance.
*/
import { FilePdf, Printer } from "@phosphor-icons/react";

import SmartImage from "./SmartImage.jsx";

export const PrintableTag = ({ className = "" }) => (
  <span className={`inline-flex items-center gap-1 rounded-full bg-primary px-2.5 py-1 text-[0.7rem] font-extrabold uppercase leading-none tracking-wide text-on-primary ${className}`}>
    <Printer size={13} weight="fill" aria-hidden="true" /> Printable
  </span>
);

export default function PrintableArt({ image, eager, sizes = "220px", className = "" }) {
  return (
    <span aria-hidden="true" className={`relative mx-auto block aspect-[3/4] ${className}`}>
      <span className="absolute inset-0 translate-x-2 translate-y-1 rotate-6 rounded-xl bg-sun shadow-card" />
      <span className="absolute inset-0 -translate-x-1.5 -rotate-3 rounded-xl bg-mint shadow-card" />
      <span className="absolute inset-0 grid grid-cols-1 grid-rows-1 place-items-center overflow-hidden rounded-xl border-4 border-surface bg-surface shadow-soft transition duration-300 group-hover:-rotate-2">
        {image ? <SmartImage image={image} eager={eager} sizes={sizes} className="h-full w-full object-cover" /> : <FilePdf size={52} weight="duotone" className="text-primary" />}
      </span>
    </span>
  );
}
