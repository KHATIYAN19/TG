import { BookOpenText, Briefcase, Flag, Lock, Trophy } from "@phosphor-icons/react";

import { BRAND_PANEL } from "../../config/product.js";
import Logo from "../ui/Logo.jsx";

const ICONS = { start: Flag, study: BookOpenText, work: Briefcase, final: Trophy };

/* Wide screens only. Same gradient-and-circles panel as the main site's sign-in page. */
export default function BrandPanel() {
  return (
    <aside className="relative hidden overflow-hidden bg-panel-to bg-gradient-to-br from-panel-from to-panel-to text-panel-ink split:flex">
      <span aria-hidden="true" className="pointer-events-none absolute -left-36 -top-36 h-[380px] w-[380px] rounded-full bg-panel-ink/[0.07]" />
      <span aria-hidden="true" className="pointer-events-none absolute -bottom-56 -right-52 h-[520px] w-[520px] rounded-full bg-panel-ink/10" />
      {/* sticky: stays in view while a long form scrolls */}
      <div className="sticky top-0 z-10 mx-auto flex h-screen w-full max-w-[520px] flex-col justify-center gap-6 overflow-y-auto px-8 py-10 lg:px-11">
        <div><Logo onPanel /></div>
        <h2 className="text-[clamp(28px,3vw,38px)] font-extrabold leading-[1.15] tracking-[-0.01em] !text-panel-ink">{BRAND_PANEL.headline}</h2>
        <ol className="grid gap-[18px]">
          {BRAND_PANEL.stages.map(({ icon, title, text }) => {
            const Icon = ICONS[icon];
            return (
              <li key={title} className="flex items-start gap-3.5">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-panel-ink/[0.16]">
                  <Icon size={20} weight="duotone" aria-hidden="true" />
                </span>
                <span>
                  <b className="block text-[15px]">{title}</b>
                  <span className="mt-0.5 block text-sm leading-normal text-panel-muted">{text}</span>
                </span>
              </li>
            );
          })}
        </ol>
        <p className="flex items-center gap-2 text-[13px] text-panel-muted"><Lock size={14} weight="bold" aria-hidden="true" />{BRAND_PANEL.note}</p>
      </div>
    </aside>
  );
}
