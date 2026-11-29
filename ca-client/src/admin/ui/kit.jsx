/* Small building blocks used by every admin screen. */
import { Link } from "react-router-dom";
import { ArrowLeft, ArrowsClockwise, CaretLeft, CaretRight, MagnifyingGlass, Tray } from "@phosphor-icons/react";

import { humanize } from "../../lib/format.js";
import { useDebouncedInput } from "../../hooks/useListParams.js";
import { FailureAlert } from "../../components/ui/Alert.jsx";
import Spinner from "../../components/ui/Spinner.jsx";

const BUTTON = {
  primary: "bg-primary text-on-primary hover:bg-primary-hover",
  outline: "border-[1.5px] border-field-line bg-surface text-ink hover:border-primary hover:text-primary",
  danger: "border-[1.5px] border-danger-line bg-danger-soft text-danger hover:border-danger",
  ghost: "text-primary hover:bg-soft",
};
export const buttonClass = (variant = "outline", size = "md") =>
  `inline-flex items-center justify-center gap-1.5 rounded-[10px] font-bold transition active:translate-y-px disabled:cursor-not-allowed disabled:opacity-50 ${
    size === "sm" ? "min-h-9 px-3 text-[13px]" : "min-h-11 px-4 text-sm"
  } ${BUTTON[variant]}`;

export function Btn({ variant, size, icon: Icon, className = "", children, ...props }) {
  return (
    <button type="button" className={`${buttonClass(variant, size)} ${className}`} {...props}>
      {Icon && <Icon size={16} weight="bold" aria-hidden="true" />}
      {children}
    </button>
  );
}

export function LinkBtn({ variant, size, icon: Icon, className = "", children, ...props }) {
  return (
    <Link className={`${buttonClass(variant, size)} ${className}`} {...props}>
      {Icon && <Icon size={16} weight="bold" aria-hidden="true" />}
      {children}
    </Link>
  );
}

const TONES = {
  success: "bg-success-soft text-success",
  warn: "bg-warn-soft text-warn",
  danger: "bg-danger-soft text-danger",
  primary: "bg-soft text-primary",
  neutral: "bg-surface-2 text-muted",
};
const STATE_TONES = {
  active: "success", published: "success", verified: "success",
  suspended: "warn", pending_review: "warn", expired: "warn",
  blocked: "danger", rejected: "danger", removed: "danger", deleted: "danger", cancelled: "danger",
  admin: "primary", partner: "primary", completed: "primary",
};
export function Badge({ value, label, tone }) {
  return (
    <span className={`inline-flex max-w-full items-center rounded-md px-2 py-0.5 text-left text-xs font-bold leading-snug ${TONES[tone || STATE_TONES[value] || "neutral"]}`}>
      {label || humanize(value)}
    </span>
  );
}

export function PageHeader({ title, subtitle, back, children }) {
  return (
    <div className="grid gap-2">
      {back && (
        <Link to={back.to} className="inline-flex min-h-8 items-center gap-1.5 justify-self-start text-sm font-bold text-primary">
          <ArrowLeft size={14} weight="bold" aria-hidden="true" />{back.label}
        </Link>
      )}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="break-words text-2xl font-extrabold tracking-[-0.01em] sm:text-[28px]">{title}</h1>
          {subtitle && <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted">{subtitle}</div>}
        </div>
        {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
      </div>
    </div>
  );
}

export function Section({ title, actions, children, className = "" }) {
  return (
    <section className={`min-w-0 rounded-2xl border border-line bg-surface p-4 sm:p-5 ${className}`}>
      {(title || actions) && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          {title && <h2 className="text-base font-extrabold">{title}</h2>}
          {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

/* Label / value pairs. */
export function Details({ items }) {
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
      {items.filter(Boolean).map(([label, value, wide]) => (
        <div key={label} className={`min-w-0 ${wide ? "sm:col-span-2" : ""}`}>
          <dt className="text-xs font-bold uppercase tracking-wide text-muted">{label}</dt>
          <dd className="mt-0.5 whitespace-pre-line break-words text-sm text-ink">{value === 0 ? 0 : value || "—"}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Empty({ title = "Nothing here yet", children }) {
  return (
    <div className="grid justify-items-center gap-2 px-4 py-10 text-center">
      <Tray size={30} className="text-muted" aria-hidden="true" />
      <p className="font-bold text-ink">{title}</p>
      {children && <div className="max-w-md text-sm text-muted">{children}</div>}
    </div>
  );
}

export function ErrorBox({ error, onRetry }) {
  return (
    <div className="grid gap-3">
      <FailureAlert failure={error} />
      {onRetry && <Btn size="sm" icon={ArrowsClockwise} onClick={onRetry} className="justify-self-start">Try again</Btn>}
    </div>
  );
}

/* Whole-screen loading and error states. `children` is a function so it only runs with data. */
export function Loaded({ query, children }) {
  if (query.data) return <>{query.error && <ErrorBox error={query.error} onRetry={query.reload} />}{children(query.data)}</>;
  if (query.error) return <ErrorBox error={query.error} onRetry={query.reload} />;
  return <Spinner />;
}

export function SearchBox({ value, onChange, placeholder }) {
  const [text, setText] = useDebouncedInput(value, onChange);
  return (
    <div className="relative min-w-0">
      <MagnifyingGlass size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden="true" />
      <input type="search" className="field !pl-9" aria-label={placeholder} placeholder={placeholder} maxLength={120} value={text} onChange={(e) => setText(e.target.value)} />
    </div>
  );
}

/* options: [[value, label]] */
export function Select({ label, value, onChange, options, any }) {
  return (
    <select aria-label={label} className="field !px-2.5" value={value} onChange={(e) => onChange(e.target.value)}>
      {any !== undefined && <option value="">{any}</option>}
      {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
    </select>
  );
}

export function Pagination({ page, pages, total, onPage, noun = "results" }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-muted">
      <span>{total.toLocaleString("en-IN")} {noun}</span>
      <div className="flex items-center gap-2">
        <Btn size="sm" icon={CaretLeft} disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</Btn>
        <span className="whitespace-nowrap">Page {page} of {pages}</span>
        <Btn size="sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next<CaretRight size={14} weight="bold" aria-hidden="true" /></Btn>
      </div>
    </div>
  );
}

/*
  A table on wide screens, a stack of cards on small ones, from the same column list.
  columns: [{ key, header, cell(row), primary? }]. `selection` adds checkboxes.
*/
export function DataTable({ columns, rows, rowKey = (r) => r.id, selection, actions, caption }) {
  const [first, ...rest] = columns;
  const allSelected = selection && rows.filter(selection.can).every((r) => selection.ids.has(rowKey(r)));
  const check = (row) => selection && (
    <input
      type="checkbox" className="h-[18px] w-[18px] shrink-0 cursor-pointer accent-primary disabled:cursor-not-allowed disabled:opacity-40"
      aria-label={`Select ${selection.label(row)}`} disabled={!selection.can(row)}
      checked={selection.ids.has(rowKey(row))} onChange={() => selection.toggle(rowKey(row))}
    />
  );
  const checkAll = selection && (
    <input
      type="checkbox" className="h-[18px] w-[18px] cursor-pointer accent-primary" aria-label="Select all on this page"
      checked={Boolean(allSelected && rows.some(selection.can))}
      onChange={() => selection.setAll(allSelected ? [] : rows.filter(selection.can).map(rowKey))}
    />
  );

  return (
    <>
      <div className="hidden overflow-x-auto xl:block">
        <table className="w-full border-collapse text-left text-sm">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr className="border-b border-line text-xs uppercase tracking-wide text-muted">
              {selection && <th scope="col" className="w-8 px-2 py-2.5">{checkAll}</th>}
              {columns.map((c) => <th key={c.key} scope="col" className="px-2 py-2.5 font-bold">{c.header}</th>)}
              {actions && <th scope="col" className="px-2 py-2.5 text-right font-bold">Actions</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={rowKey(row)} className="border-b border-line align-middle last:border-0 hover:bg-surface-2/60">
                {selection && <td className="px-2 py-3">{check(row)}</td>}
                {columns.map((c) => <td key={c.key} className="px-2 py-3">{c.cell(row)}</td>)}
                {actions && <td className="px-2 py-3"><div className="flex justify-end gap-1.5">{actions(row)}</div></td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="grid gap-3 xl:hidden">
        {selection && <label className="flex items-center gap-2.5 text-sm font-bold text-muted">{checkAll} Select all on this page</label>}
        <ul className="grid gap-3 md:grid-cols-2">
          {rows.map((row) => (
            <li key={rowKey(row)} className="grid min-w-0 content-start gap-3 rounded-xl border border-line p-3.5">
              <div className="flex items-start gap-3">
                {check(row)}
                <div className="min-w-0 flex-1">{first.cell(row)}</div>
              </div>
              <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
                {rest.map((c) => (
                  <div key={c.key} className="min-w-0">
                    <dt className="text-[11px] font-bold uppercase tracking-wide text-muted">{c.header}</dt>
                    <dd className="mt-0.5 break-words">{c.cell(row)}</dd>
                  </div>
                ))}
              </dl>
              {actions && <div className="flex flex-wrap gap-2 border-t border-line pt-3">{actions(row)}</div>}
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}
