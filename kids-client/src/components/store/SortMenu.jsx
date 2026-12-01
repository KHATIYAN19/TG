/*
  "Sort by" in the shop's own style: a menu under the button, or on a phone a sheet from the bottom.
  options = [[value, label]]
*/
import { useEffect, useRef, useState } from "react";
import { ArrowsDownUp, CaretDown, Check } from "@phosphor-icons/react";

import Modal from "../ui/Modal.jsx";

const onPhone = () => window.matchMedia("(max-width: 639px)").matches;

function Choices({ options, value, onPick }) {
  const list = useRef(null);
  // Start on the current choice. A frame later, so it wins over the sheet's own first focus.
  useEffect(() => {
    const frame = requestAnimationFrame(() => list.current?.querySelector('[aria-checked="true"]')?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(frame);
  }, []);
  // Up and down arrows move between the choices.
  const step = (e) => {
    const move = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!move) return;
    e.preventDefault();
    const all = [...list.current.querySelectorAll("button")];
    all[(all.indexOf(document.activeElement) + move + all.length) % all.length].focus();
  };
  return (
    <ul ref={list} role="menu" aria-label="Sort by" onKeyDown={step} className="space-y-1">
      {options.map(([id, label]) => {
        const on = value === id;
        return (
          <li key={id} role="none">
            <button type="button" role="menuitemradio" aria-checked={on} onClick={() => onPick(id)}
              className={`flex min-h-12 w-full items-center justify-between gap-3 rounded-2xl px-4 text-left font-bold sm:min-h-11 sm:rounded-xl sm:px-3 sm:text-sm ${on ? "bg-grape-soft text-primary" : "hover:bg-surface-2"}`}>
              {label}
              {on && <Check size={18} weight="bold" className="shrink-0" aria-hidden="true" />}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export default function SortMenu({ options, value, onChange, className = "" }) {
  const [open, setOpen] = useState(null); // null, "menu" or "sheet"
  const box = useRef(null);
  const button = useRef(null);
  const current = options.find(([id]) => id === value) || options[0];

  // Focus goes back a frame later: while a sheet is still open, nothing behind it can take focus.
  const close = () => { setOpen(null); requestAnimationFrame(() => button.current?.focus({ preventScroll: true })); };
  const pick = (id) => { close(); if (id !== current[0]) onChange(id); };

  useEffect(() => {
    if (open !== "menu") return undefined;
    const outside = (e) => { if (!box.current.contains(e.target)) setOpen(null); };
    const escape = (e) => { if (e.key === "Escape") close(); };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", escape); };
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    // Tabbing out of the menu closes it.
    <div ref={box} className={`relative ${className}`} onBlur={(e) => { if (open === "menu" && e.relatedTarget && !box.current.contains(e.relatedTarget)) setOpen(null); }}>
      <button
        ref={button} type="button" aria-haspopup="menu" aria-expanded={Boolean(open)} aria-label={`Sort by: ${current[1]}`}
        onClick={() => setOpen((was) => (was ? null : onPhone() ? "sheet" : "menu"))}
        className={`flex h-11 w-full items-center justify-center gap-2 rounded-full border bg-surface px-4 text-sm font-bold transition hover:border-primary sm:w-auto ${open ? "border-primary" : "border-field-line"}`}
      >
        <ArrowsDownUp size={18} weight="bold" className="shrink-0 text-primary" aria-hidden="true" />
        <span className="truncate">{current[1]}</span>
        <CaretDown size={14} weight="bold" className={`shrink-0 text-muted transition-transform ${open ? "rotate-180" : ""}`} aria-hidden="true" />
      </button>
      {open === "menu" && (
        <div className="pop absolute right-0 top-[3.25rem] z-20 w-60 rounded-2xl border border-line bg-surface p-2 shadow-soft">
          <Choices options={options} value={current[0]} onPick={pick} />
        </div>
      )}
      {open === "sheet" && (
        <Modal sheet title="Sort by" onClose={close}>
          <Choices options={options} value={current[0]} onPick={pick} />
        </Modal>
      )}
    </div>
  );
}
