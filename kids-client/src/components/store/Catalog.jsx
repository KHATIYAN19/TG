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
import SortMenu from "./SortMenu.jsx";
import { TileSkeletons } from "./Tile.jsx";

/* The filters live in the address, so a filtered page can be shared and Back works. */
export function useCatalog(fetcher) {
  const [params, setParams] = useSearchParams();
  const key = params.toString();
  const value = useCallback((name) => params.get(name) || "", [params]);
  // A shelf seen a moment ago is on screen from the first frame, while it is checked again.
  const [result, setResult] = useState(() => fetcher.peek?.(Object.fromEntries(params)) || null);
  const [state, setState] = useState(() => ({ loading: !result, error: null }));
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
    const query = Object.fromEntries(new URLSearchParams(key));
    const known = fetcher.peek?.(query);
    if (known) setResult(known);
    setState({ loading: !known, error: null });
    fetcher(query).then(
      (r) => { if (mine === request.current) { setResult(r); setState({ loading: false, error: null }); } },
      (error) => { if (mine === request.current) setState({ loading: false, error }); }
    );
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { load(); }, [load]);

  // Clearing filters stays on the same shelf (`format`).
  const clear = () => setParams((current) => (current.get("format") ? { format: current.get("format") } : {}), { replace: true });

  return { value, apply, load, result, ...state, clear };
}

/* `large` = the hero's search: taller, with a button to press. */
export function SearchField({ catalog, placeholder, large }) {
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
    <form role="search" className={`relative w-full ${large ? "" : "md:w-80"}`} onSubmit={(e) => { e.preventDefault(); catalog.apply({ search: text.trim() }); document.activeElement?.blur(); }}>
      <MagnifyingGlass size={18} weight="bold" className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-primary" aria-hidden="true" />
      <input type="search" enterKeyHint="search" aria-label={placeholder} placeholder={placeholder} maxLength={80} value={text} onChange={(e) => setText(e.target.value)} className={`field !rounded-full pl-11 ${large ? "!h-14 !pr-16 shadow-card sm:!pr-32" : ""}`} />
      {large && (
        <button type="submit" aria-label="Search" className="absolute right-1.5 top-1.5 flex h-11 min-w-11 items-center justify-center gap-2 rounded-full bg-primary font-display font-semibold text-on-primary hover:bg-primary-hover sm:px-6">
          <MagnifyingGlass size={18} weight="bold" className="sm:hidden" aria-hidden="true" /><span className="hidden sm:inline">Search</span>
        </button>
      )}
    </form>
  );
}

/* groups = [{ name, title, options: [[value, label]] }] */
export function Filters({ groups, catalog }) {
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

/* `hero` replaces the plain page heading; `after` sits under the shelf, across the full width. */
export default function Catalog({ title, text, tone, Icon, noun, placeholder, catalog, groups, sorts, items, renderItem, labelFor, before, hero, after, countText, emptyTitle }) {
  const [sheet, setSheet] = useState(false);
  const { result, loading, error } = catalog;
  const active = [...groups.map((g) => g.name), "search"].filter((k) => catalog.value(k)).map((name) => {
    const v = catalog.value(name);
    return { name, label: name === "search" ? `“${v}”` : labelFor?.(name, v) || groups.find((g) => g.name === name)?.options.find(([x]) => x === v)?.[1] || v };
  });
  const count = result?.total ?? 0;

  return (
    <>
      {hero || (
        <PageHero title={title} text={text} tone={tone} Icon={Icon} crumbs={[[title]]}>
          <SearchField catalog={catalog} placeholder={placeholder} />
        </PageHero>
      )}
      <div className="container-page py-6">
        {before}
        <div className="grid items-start gap-6 lg:grid-cols-[14rem_minmax(0,1fr)]">
          <aside aria-label="Filters" className="card sticky top-24 hidden max-h-[calc(100dvh-7rem)] overflow-y-auto p-4 lg:block">
            <Filters groups={groups} catalog={catalog} />
          </aside>

          <div className="min-w-0">
            {/* On phones the count has its own line; sorting takes whatever the Filters button leaves on the next one. */}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <p role="status" className="w-full font-display text-lg font-semibold sm:w-auto sm:min-w-0 sm:flex-1">{loading ? "Looking…" : error ? "" : countText || `${count} ${noun}${count === 1 ? "" : "s"}`}</p>
              <Button type="button" variant="outline" size="sm" className="!h-11 !px-4 lg:!hidden" onClick={() => setSheet(true)}>
                <SlidersHorizontal size={18} weight="bold" aria-hidden="true" /> Filters{active.length > 0 && ` (${active.length})`}
              </Button>
              <SortMenu className="min-w-0 flex-1 sm:flex-none" options={sorts} value={catalog.value("sort") || "recommended"}
                onChange={(sort) => catalog.apply({ sort: sort === "recommended" ? "" : sort })} />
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

            <ul className={`tile-grid mt-4 ${loading ? "opacity-60" : ""}`} aria-busy={loading}>
              {loading && !result ? <TileSkeletons count={6} /> : items.map(renderItem)}
            </ul>

            {!loading && !error && items.length === 0 && (
              <div className="mt-2">
                <EmptyState Icon={Icon} title={active.length ? "Nothing matches" : emptyTitle || "More is on the way"} text={active.length ? "Try fewer filters or a different word." : "Please check back soon."}>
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
        {after}
      </div>

      {sheet && (
        <Modal sheet title="Filters" onClose={() => setSheet(false)}
          footer={(
            <div className="flex gap-3">
              <Button type="button" variant="outline" block onClick={() => catalog.apply(Object.fromEntries(groups.map((g) => [g.name, ""])))}>Reset</Button>
              <Button type="button" block onClick={() => setSheet(false)}>{loading || error ? `Show ${noun}s` : `Show ${count} ${noun}${count === 1 ? "" : "s"}`}</Button>
            </div>
          )}>
          <Filters groups={groups} catalog={catalog} />
        </Modal>
      )}
    </>
  );
}
