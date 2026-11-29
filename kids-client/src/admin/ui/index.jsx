/* The shared parts of the admin. Specification: kids-client/ADMIN_DESIGN.md. */
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, BookOpen, CaretLeft, CaretRight, CheckCircle, DotsThree, MagnifyingGlass, Tray, X } from "@phosphor-icons/react";

import Button from "./Button.jsx";

export const date = (d) => (d ? new Date(d).toLocaleDateString("en-IN", { dateStyle: "medium" }) : "—");
export const dateTime = (d) => (d ? new Date(d).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "—");

/* ---------- headings and boxes ---------- */

export function PageHeader({ title, text, back, backLabel, actions, badges }) {
  return (
    <header>
      {back && <Link to={back} className="mb-2 inline-flex items-center gap-1.5 text-[13px] font-semibold text-muted hover:text-primary"><ArrowLeft size={14} weight="bold" aria-hidden="true" /> {backLabel}</Link>}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <h1 className="min-w-0 break-words text-2xl font-bold leading-8">{title}</h1>
            {badges && <div className="flex flex-wrap items-center gap-1.5">{badges}</div>}
          </div>
          {text && <p className="mt-0.5 text-muted">{text}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </header>
  );
}

export const IconTile = ({ Icon, tone = "accent", size = "md" }) => (
  <span data-tone={tone} aria-hidden="true" className={`grid shrink-0 place-items-center rounded-lg ${size === "lg" ? "h-11 w-11" : "h-9 w-9"}`}>
    <Icon size={size === "lg" ? 22 : 18} weight="duotone" />
  </span>
);

export function Panel({ title, text, actions, children, flush, className = "", icon: Icon }) {
  return (
    <section className={`card overflow-hidden ${className}`}>
      {(title || actions) && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-4">
          <div className="flex min-w-0 items-center gap-3">
            {Icon && <IconTile Icon={Icon} />}
            <div className="min-w-0">
              <h2 className="text-[15px] font-semibold">{title}</h2>
              {text && <p className="text-[13px] text-muted">{text}</p>}
            </div>
          </div>
          {actions}
        </div>
      )}
      <div className={flush ? "pt-4" : "p-5 pt-4"}>{children}</div>
    </section>
  );
}

/* ---------- status, people, products ---------- */

export const Badge = ({ tone = "gray", plain, children }) => <span className="badge" data-tone={tone} data-plain={plain || undefined}>{children}</span>;

const AVATAR = ["accent", "green", "amber", "blue", "purple"];
const initials = (name) => String(name || "?").trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
export const Avatar = ({ name, size = "md" }) => {
  const tone = AVATAR[[...String(name || "")].reduce((t, c) => t + c.charCodeAt(0), 0) % AVATAR.length];
  const box = { sm: "h-7 w-7 text-[11px]", md: "h-9 w-9 text-xs", lg: "h-16 w-16 text-xl" }[size];
  return <span data-tone={tone} aria-hidden="true" className={`grid shrink-0 place-items-center rounded-full font-bold ${box}`}>{initials(name)}</span>;
};

export const Thumb = ({ cover, size = "md" }) => {
  const box = { sm: "h-10 w-8", md: "h-12 w-10", lg: "h-16 w-[3.25rem]", xl: "h-28 w-[5.5rem]" }[size];
  return (
    <span className={`grid shrink-0 place-items-center overflow-hidden rounded-md border border-line bg-surface-2 ${box}`}>
      {cover?.url
        ? <img src={cover.variants?.[0]?.url || cover.url} alt="" loading="lazy" className="h-full w-full object-cover" />
        : <BookOpen size={18} weight="duotone" className="text-muted" aria-hidden="true" />}
    </span>
  );
};

/* ---------- lists ---------- */

/* Makes a whole table row open its record, without stealing clicks from controls inside it. */
export const useRowLink = () => {
  const navigate = useNavigate();
  return (to) => ({
    "data-link": true,
    onClick: (e) => {
      if (e.target.closest("a,button,input,select,label,[role=switch]") || window.getSelection()?.toString()) return;
      if (e.metaKey || e.ctrlKey) window.open(to, "_blank", "noopener");
      else navigate(to);
    },
  });
};

export function Tabs({ label, value, onChange, items }) {
  return (
    <div role="group" aria-label={label} className="flex gap-1 overflow-x-auto border-b border-line px-3 pt-1">
      {items.map(([id, text, count]) => (
        <button
          key={id} type="button" aria-pressed={value === id} onClick={() => onChange(id)}
          className={`-mb-px flex h-11 shrink-0 items-center gap-2 border-b-2 px-2.5 font-semibold transition-colors ${value === id ? "border-primary text-primary" : "border-transparent text-muted hover:text-ink"}`}
        >
          {text}
          {count !== undefined && <span data-tone={value === id ? "accent" : "gray"} className="rounded-full px-2 text-xs leading-5">{count}</span>}
        </button>
      ))}
    </div>
  );
}

export const SearchInput = ({ label, placeholder = label, value, onChange, className = "", ...props }) => (
  <div className={`relative ${className}`}>
    <MagnifyingGlass size={16} weight="bold" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden="true" />
    <input type="search" aria-label={label} placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} className="field !pl-9" {...props} />
  </div>
);

/* How many filters are on, and one way to clear them all. */
export const ClearFilters = ({ count, onClear }) =>
  count > 0 ? <Button type="button" variant="ghost" onClick={onClear}><X size={14} weight="bold" aria-hidden="true" /> Clear ({count})</Button> : null;

/* Appears only while rows are selected, and stays in reach at the bottom. */
export const SelectionBar = ({ count, onClear, children }) =>
  count > 0 ? (
    <div className="toast fixed inset-x-3 bottom-4 z-30 mx-auto flex max-w-xl flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface px-4 py-3 lg:left-[15.5rem]">
      <strong>{count} selected</strong>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" size="sm" onClick={onClear}>Clear selection</Button>
        {children}
      </div>
    </div>
  ) : null;

export const Empty = ({ title, text, children, icon: Icon = Tray }) => (
  <div className="px-4 py-14 text-center">
    <span data-tone="accent" className="mx-auto grid h-14 w-14 place-items-center rounded-full"><Icon size={26} weight="duotone" aria-hidden="true" /></span>
    <p className="mt-3 text-[15px] font-semibold">{title}</p>
    {text && <p className="mx-auto mt-1 max-w-sm text-muted">{text}</p>}
    {children && <div className="mt-4">{children}</div>}
  </div>
);

export function Pagination({ page, pages, total, onPage }) {
  if (!(pages > 1)) return null;
  return (
    <nav aria-label="Pages" className="flex items-center justify-between gap-3 border-t border-line px-5 py-3">
      <span className="num text-muted">Page {page} of {pages}{total !== undefined ? ` · ${total.toLocaleString("en-IN")} results` : ""}</span>
      <div className="flex gap-2">
        <Button type="button" variant="outline" size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)}><CaretLeft size={14} weight="bold" aria-hidden="true" /> Previous</Button>
        <Button type="button" variant="outline" size="sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next <CaretRight size={14} weight="bold" aria-hidden="true" /></Button>
      </div>
    </nav>
  );
}

/* ---------- figures and facts ---------- */

export const Stat = ({ label, value, hint, tone = "", icon: Icon, iconTone, children }) => (
  <div className="card flex flex-col gap-3 p-5">
    <div className="flex items-center gap-3">
      {Icon && <IconTile Icon={Icon} tone={iconTone} />}
      <p className="font-medium text-muted">{label}</p>
    </div>
    <div>
      <p className={`num break-words text-[1.75rem] font-bold leading-9 ${tone}`}>{value}</p>
      {hint && <div className="mt-0.5 text-[13px] text-muted">{hint}</div>}
    </div>
    {children}
  </div>
);

export const Facts = ({ rows }) => (
  <dl className="space-y-2.5">
    {rows.filter(([, v]) => v !== null && v !== undefined && v !== "" && v !== false).map(([label, v]) => (
      <div key={label} className="flex items-start justify-between gap-4">
        <dt className="shrink-0 text-muted">{label}</dt>
        <dd className="min-w-0 break-words text-right font-medium">{v}</dd>
      </div>
    ))}
  </dl>
);

/* ---------- menus and feedback ---------- */

/* A "more actions" menu. Fixed to the screen, so a scrolling table can't cut it off. */
export function Menu({ label, children, text }) {
  const ref = useRef(null);
  const [at, setAt] = useState(null);
  useEffect(() => {
    if (!at) return undefined;
    const outside = (e) => { if (!ref.current?.contains(e.target)) setAt(null); };
    const gone = () => setAt(null);
    const key = (e) => e.key === "Escape" && setAt(null);
    document.addEventListener("click", outside);
    document.addEventListener("keydown", key);
    window.addEventListener("scroll", gone, true);
    window.addEventListener("resize", gone);
    return () => { document.removeEventListener("click", outside); document.removeEventListener("keydown", key); window.removeEventListener("scroll", gone, true); window.removeEventListener("resize", gone); };
  }, [at]);
  const toggle = (e) => {
    const box = e.currentTarget.getBoundingClientRect();
    const below = window.innerHeight - box.bottom > 260;
    setAt(at ? null : { right: Math.max(8, window.innerWidth - box.right), ...(below ? { top: box.bottom + 6 } : { bottom: window.innerHeight - box.top + 6 }) });
  };
  return (
    <div ref={ref} className="inline-block">
      <button type="button" aria-label={label} aria-expanded={Boolean(at)} onClick={toggle}
        className={`inline-flex h-[2.125rem] items-center justify-center gap-1.5 rounded-lg border border-field-line bg-surface font-semibold shadow-sm hover:bg-surface-2 ${text ? "px-3 text-[13px]" : "w-[2.125rem]"}`}>
        {text}<DotsThree size={18} weight="bold" aria-hidden="true" />
      </button>
      {at && <div style={at} className="toast fixed z-40 w-56 rounded-xl border border-line bg-surface p-1.5 text-left" onClick={() => setAt(null)}>{children}</div>}
    </div>
  );
}

export const MenuItem = ({ Icon, children, danger, to, ...props }) => {
  const classes = `flex min-h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left font-medium ${danger ? "text-danger hover:bg-danger-soft" : "hover:bg-surface-2"}`;
  const inner = <><Icon size={16} aria-hidden="true" /> {children}</>;
  return to ? <Link to={to} className={classes}>{inner}</Link> : <button type="button" className={classes} {...props}>{inner}</button>;
};
export const MenuDivider = () => <hr className="my-1 border-line" />;

/* A short "done" message in the corner. It leaves by itself and doesn't move the page. */
export function Toast({ message, onClose }) {
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!message) return undefined;
    const timer = setTimeout(() => close.current(), 5000);
    return () => clearTimeout(timer);
  }, [message]);
  return (
    <div role="status" aria-live="polite" className="pointer-events-none fixed bottom-20 right-4 z-50 max-w-[calc(100%-2rem)]">
      {message && (
        <div className="toast pointer-events-auto flex items-center gap-3 rounded-xl border border-line bg-surface py-3 pl-4 pr-2">
          <CheckCircle size={22} weight="fill" className="shrink-0 text-success" aria-hidden="true" />
          <span className="min-w-0 font-semibold">{message}</span>
          <button type="button" aria-label="Dismiss message" onClick={onClose} className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-muted hover:bg-surface-2"><X size={14} weight="bold" aria-hidden="true" /></button>
        </div>
      )}
    </div>
  );
}

/* ---------- loading ---------- */

export const Skeleton = ({ className = "h-4 w-full" }) => <span className={`skeleton ${className}`} aria-hidden="true" />;

export const TableSkeleton = ({ rows = 6 }) => (
  <div role="status" className="divide-y divide-line">
    <span className="sr-only">Loading</span>
    {Array.from({ length: rows }, (_, i) => (
      <div key={i} className="flex items-center gap-4 px-5 py-4">
        <Skeleton className="h-12 w-10" />
        <div className="flex-1 space-y-2"><Skeleton className="h-3.5 w-1/3" /><Skeleton className="h-3 w-1/5" /></div>
        <Skeleton className="hidden h-6 w-20 !rounded-full sm:block" />
        <Skeleton className="h-4 w-16" />
      </div>
    ))}
  </div>
);

/* A whole page that is still on its way. */
export const Spinner = ({ full, label = "Loading" }) =>
  full ? (
    <div role="status" className="space-y-5">
      <span className="sr-only">{label}</span>
      <Skeleton className="h-8 w-56" />
      <div className="grid gap-4 sm:grid-cols-3"><Skeleton className="h-28 !rounded-xl" /><Skeleton className="h-28 !rounded-xl" /><Skeleton className="h-28 !rounded-xl" /></div>
      <div className="card"><TableSkeleton rows={5} /></div>
    </div>
  ) : (
    <div role="status" className="space-y-3 p-5"><span className="sr-only">{label}</span><Skeleton /><Skeleton className="h-4 w-2/3" /><Skeleton className="h-4 w-1/2" /></div>
  );
