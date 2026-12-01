import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CaretDown, Check, MagnifyingGlass, X } from "@phosphor-icons/react";

/*
  The store's dropdown: a button that looks like a field and a list in the store's own style. The list is
  a real dialog, so it is never clipped by a card or runs off the screen: it slides up from the bottom on
  a phone and sits in the middle on bigger screens. Long lists get a search box.

  options = [{ value, label, icon?, note?, search? }]. `display` replaces what the closed button shows.
*/
export default function Dropdown({ id, title, value, onChange, options, placeholder = "Choose", display, disabled, invalid, describedBy, className = "" }) {
  const [open, setOpen] = useState(false);
  const chosen = options.find((o) => o.value === value);
  const shown = display ?? chosen?.label;

  return (
    <>
      <button
        type="button" id={id} disabled={disabled} onClick={() => setOpen(true)}
        aria-haspopup="dialog" aria-expanded={open} aria-label={`${title}: ${chosen?.label || "not chosen"}`}
        aria-invalid={invalid ? "true" : undefined} aria-describedby={describedBy}
        className={`field flex items-center justify-between gap-2 !px-3.5 text-left disabled:cursor-not-allowed disabled:opacity-55 ${className}`}
      >
        <span className={`min-w-0 truncate ${shown === undefined ? "text-muted/70" : ""}`}>{shown ?? placeholder}</span>
        <CaretDown size={16} weight="bold" className="shrink-0 text-primary" aria-hidden="true" />
      </button>
      {open && createPortal(
        <List title={title} value={value} options={options} onClose={() => setOpen(false)} onPick={(next) => { setOpen(false); onChange(next); }} />,
        document.body
      )}
    </>
  );
}

const SEARCH_FROM = 9; // shorter lists are quicker to read than to search

function List({ title, value, options, onPick, onClose }) {
  const dialog = useRef(null);
  const list = useRef(null);
  const [query, setQuery] = useState("");
  const heading = useId();
  const searchable = options.length >= SEARCH_FROM;
  const words = query.trim().toLowerCase();
  const found = words ? options.filter((o) => `${o.search || o.label} ${o.note || ""}`.toLowerCase().includes(words)) : options;

  useEffect(() => {
    const node = dialog.current;
    node.showModal();
    // The chosen row gets the focus, not the search box, so a phone's keyboard doesn't cover the list.
    const current = list.current.querySelector('[aria-current="true"]') || list.current.querySelector("button");
    current?.focus({ preventScroll: true });
    current?.scrollIntoView({ block: "center" });
    return () => node.close();
  }, []);

  const arrows = (event) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const rows = [...list.current.querySelectorAll("button")];
    const at = rows.indexOf(document.activeElement);
    rows[Math.max(0, Math.min(rows.length - 1, at + (event.key === "ArrowDown" ? 1 : -1)))]?.focus();
  };

  // Events stop here: a dropdown inside another dialog must not close that one too.
  return (
    <dialog
      ref={dialog} aria-labelledby={heading} onKeyDown={arrows}
      onCancel={(e) => { e.preventDefault(); e.stopPropagation(); onClose(); }}
      onClose={(e) => e.stopPropagation()}
      onClick={(e) => { e.stopPropagation(); if (e.target === dialog.current) onClose(); }}
      className={`sheet !m-auto w-[calc(100%-2rem)] max-w-sm flex-col overflow-hidden rounded-3xl border-0 bg-surface p-0 text-ink shadow-soft backdrop:bg-[rgb(40_24_48/0.55)] open:flex max-sm:!mb-0 max-sm:w-full max-sm:!max-w-full max-sm:rounded-b-none ${searchable ? "h-[min(34rem,75dvh)]" : "max-h-[75dvh]"}`}
    >
      <div className="shrink-0 border-b border-line px-4 pb-3 pt-3">
        <div className="flex items-center justify-between gap-3">
          <h2 id={heading} className="text-lg font-semibold">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="grid h-10 w-10 shrink-0 place-items-center rounded-full hover:bg-surface-2"><X size={20} weight="bold" aria-hidden="true" /></button>
        </div>
        {searchable && (
          <div className="relative mt-2">
            <MagnifyingGlass size={18} weight="bold" className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" aria-hidden="true" />
            <input
              type="search" aria-label={`Search: ${title}`} placeholder="Search" autoComplete="off" enterKeyHint="done" value={query}
              onChange={(e) => setQuery(e.target.value)} className="field !h-11 !pl-10"
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (words && found.length) onPick(found[0].value); } }}
            />
          </div>
        )}
      </div>
      <ul ref={list} className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2 [padding-bottom:max(0.5rem,env(safe-area-inset-bottom))]">
        {found.map((o) => {
          const on = o.value === value;
          return (
            <li key={o.value}>
              <button type="button" aria-current={on ? "true" : undefined} onClick={() => onPick(o.value)}
                className={`flex min-h-12 w-full items-center gap-3 rounded-2xl px-3 py-2 text-left ${on ? "bg-grape-soft font-extrabold" : "font-semibold hover:bg-surface-2"}`}>
                {o.icon && <span aria-hidden="true" className="text-xl leading-none">{o.icon}</span>}
                <span className="min-w-0 flex-1 break-words">{o.label}</span>
                {o.note && <span className="shrink-0 text-sm text-muted">{o.note}</span>}
                <Check size={18} weight="bold" className={`shrink-0 text-primary ${on ? "" : "invisible"}`} aria-hidden="true" />
              </button>
            </li>
          );
        })}
        {!found.length && <li className="px-3 py-6 text-center text-sm text-muted">Nothing matches “{query.trim()}”.</li>}
      </ul>
    </dialog>
  );
}
