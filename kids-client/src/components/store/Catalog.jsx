/*
  The books page and the toys page are the same page with different filters:
  a short header, filters in a side panel (a drawer on phones), a one-line toolbar and the grid.
*/
import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { MagnifyingGlass, SlidersHorizontal, X } from "@phosphor-icons/react";

import Alert from "../ui/Alert.jsx";
import Button from "../ui/Button.jsx";
import Modal from "../ui/Modal.jsx";
import PageHero, { EmptyState } from "../ui/PageHero.jsx";
import { TileSkeletons } from "./Tile.jsx";

/* The filters live in the address, so a filtered page can be shared and Back works. */
export function useCatalog(fetcher) {
  const [params, setParams] = useSearchParams();
  const key = params.toString();
  const value = useCallback((name) => params.get(name) || "", [params]);
  const [result, setResult] = useState(null);
  const [state, setState] = useState({ loading: true, error: null });
  const request = useRef(0);

  const apply = useCallback((changes) => {
    setParams((current) => {
      const next = new URLSearchParams(current);
      if (!("page" in changes)) next.delete("page");
      for (const [k, v] of Object.entries(changes)) v ? next.set(k, v) : next.delete(k);
      return next;
    }, { replace: !("page" in changes) });
  }, [setParams]);

  const load = useCallback(() => {
    const mine = ++request.current;
    setState({ loading: true, error: null });
    fetcher(Object.fromEntries(new URLSearchParams(key))).then(
      (r) => { if (mine === request.current) { setResult(r); setState({ loading: false, error: null }); } },
      (error) => { if (mine === request.current) setState({ loading: false, error }); }
    );
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { load(); }, [load]);
  const page = value("page");
  useEffect(() => { window.scrollTo(0, 0); }, [page]);

  return { value, apply, load, result, ...state, clear: () => setParams({}, { replace: true }) };
}

function SearchField({ catalog, placeholder }) {
  const current = catalog.value("search");
  const [text, setText] = useState(current);
  useEffect(() => setText(current), [current]);
  // Search as you type, without a request for every letter.
  useEffect(() => {
    if (text.trim() === current) return undefined;
    const timer = setTimeout(() => catalog.apply({ search: text.trim() }), 500);
    return () => clearTimeout(timer);
  }, [text]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <form role="search" className="relative w-full md:w-80" onSubmit={(e) => { e.preventDefault(); catalog.apply({ search: text.trim() }); document.activeElement?.blur(); }}>
      <MagnifyingGlass size={18} weight="bold" className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-primary" aria-hidden="true" />
      <input type="search" enterKeyHint="search" aria-label={placeholder} placeholder={placeholder} maxLength={80} value={text} onChange={(e) => setText(e.target.value)} className="field !rounded-full pl-11" />
    </form>
  );
}

/* groups = [{ name, title, options: [[value, label]] }] */
function Filters({ groups, catalog }) {
  return (
    <div className="space-y-6">
      {groups.filter((g) => g.options.length > 0).map(({ name, title, options }) => (
        <fieldset key={name}>
          <legend className="mb-2 font-display text-base font-semibold">{title}</legend>
          <ul className="flex flex-wrap gap-2 lg:flex-col lg:gap-1">
            {options.map(([v, label]) => {
              const on = catalog.value(name) === v;
              return (
                <li key={v}>
                  <button type="button" aria-pressed={on} onClick={() => catalog.apply({ [name]: on ? "" : v })}
                    className={`flex min-h-10 w-full items-center justify-between gap-2 rounded-full border px-4 text-left text-sm font-bold transition lg:rounded-xl lg:border-0 lg:px-3 ${on ? "border-primary bg-primary text-on-primary" : "border-line bg-surface hover:bg-grape-soft lg:bg-transparent"}`}>
                    {label}{on && <X size={14} weight="bold" aria-hidden="true" />}
                  </button>
                </li>
              );
            })}
          </ul>
        </fieldset>
      ))}
    </div>
  );
}

export default function Catalog({ title, text, tone, Icon, noun, placeholder, catalog, groups, sorts, items, renderItem, labelFor, before }) {
  const [sheet, setSheet] = useState(false);
  const { result, loading, error } = catalog;
  const active = [...groups.map((g) => g.name), "search"].filter((k) => catalog.value(k)).map((name) => {
    const v = catalog.value(name);
    return { name, label: name === "search" ? `“${v}”` : labelFor?.(name, v) || groups.find((g) => g.name === name)?.options.find(([x]) => x === v)?.[1] || v };
  });
  const count = result?.total ?? 0;

  return (
    <>
      <PageHero title={title} text={text} tone={tone} Icon={Icon} crumbs={[[title]]}>
        <SearchField catalog={catalog} placeholder={placeholder} />
      </PageHero>
      <div className="container-page py-6">
        {before}
        <div className="grid items-start gap-6 lg:grid-cols-[14rem_minmax(0,1fr)]">
          <aside aria-label="Filters" className="card sticky top-24 hidden max-h-[calc(100dvh-7rem)] overflow-y-auto p-4 lg:block">
            <Filters groups={groups} catalog={catalog} />
          </aside>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-3">
              <p role="status" className="min-w-0 flex-1 whitespace-nowrap font-display text-lg font-semibold">{loading ? "Looking…" : error ? "" : `${count} ${noun}${count === 1 ? "" : "s"}`}</p>
              <Button type="button" variant="outline" size="sm" className="lg:!hidden" onClick={() => setSheet(true)}>
                <SlidersHorizontal size={18} weight="bold" aria-hidden="true" /> Filters{active.length > 0 && ` (${active.length})`}
              </Button>
              <label>
                <span className="sr-only">Sort by</span>
                <select value={catalog.value("sort") || "recommended"} onChange={(e) => catalog.apply({ sort: e.target.value === "recommended" ? "" : e.target.value })} className="field !h-10 !w-40 !rounded-full text-sm font-bold sm:!w-52">
                  {sorts.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
                </select>
              </label>
            </div>

            {active.length > 0 && (
              <ul aria-label="Active filters" className="mt-3 flex flex-wrap items-center gap-2">
                {active.map(({ name, label }) => (
                  <li key={name}>
                    <button type="button" onClick={() => catalog.apply({ [name]: "" })} aria-label={`Remove filter ${label}`} className="flex min-h-9 items-center gap-1.5 rounded-full bg-grape-soft px-3 text-sm font-bold">
                      {label} <X size={14} weight="bold" aria-hidden="true" />
                    </button>
                  </li>
                ))}
                <li><button type="button" className="link text-sm" onClick={catalog.clear}>Clear all</button></li>
              </ul>
            )}

            {error && (
              <div className="mt-4 max-w-md space-y-2">
                <Alert retryAfter={error.retryAfter}>{error.message}</Alert>
                <Button type="button" variant="outline" size="sm" onClick={catalog.load}>Try again</Button>
              </div>
            )}

            <ul className={`mt-4 grid grid-cols-2 gap-3 sm:gap-5 md:grid-cols-3 2xl:grid-cols-4 ${loading ? "opacity-60" : ""}`} aria-busy={loading}>
              {loading && !result ? <TileSkeletons count={6} /> : items.map(renderItem)}
            </ul>

            {!loading && !error && items.length === 0 && (
              <div className="mt-2">
                <EmptyState Icon={Icon} title={active.length ? "Nothing matches" : "More is on the way"} text={active.length ? "Try fewer filters or a different word." : "Please check back soon."}>
                  {active.length > 0 && <Button type="button" onClick={catalog.clear}>Show everything</Button>}
                </EmptyState>
              </div>
            )}

            {result?.pages > 1 && !error && (
              <nav aria-label="Pages" className="mt-10 flex items-center justify-center gap-3">
                <Button type="button" variant="outline" size="sm" disabled={result.page <= 1} onClick={() => catalog.apply({ page: result.page > 2 ? String(result.page - 1) : "" })}>Previous</Button>
                <span className="text-sm font-bold">Page {result.page} of {result.pages}</span>
                <Button type="button" variant="outline" size="sm" disabled={result.page >= result.pages} onClick={() => catalog.apply({ page: String(result.page + 1) })}>Next</Button>
              </nav>
            )}
          </div>
        </div>
      </div>

      {sheet && (
        <Modal title="Filters" onClose={() => setSheet(false)}>
          <Filters groups={groups} catalog={catalog} />
          <div className="mt-6 flex gap-3">
            <Button type="button" variant="outline" block onClick={() => catalog.apply(Object.fromEntries(groups.map((g) => [g.name, ""])))}>Reset</Button>
            <Button type="button" block onClick={() => setSheet(false)}>Show {noun}s</Button>
          </div>
        </Modal>
      )}
    </>
  );
}
