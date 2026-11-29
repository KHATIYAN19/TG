/* A filtered, paged list: reloads when the query changes and ignores older answers. */
import { useCallback, useEffect, useRef, useState } from "react";

export function useList(fetcher, initial) {
  const [query, setQuery] = useState(initial);
  const [search, setSearch] = useState(initial.search || "");
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState(null);
  const request = useRef(0);

  const load = useCallback(() => {
    const mine = ++request.current;
    setLoading(true);
    return fetcher(query).then(
      (r) => {
        if (mine !== request.current) return;
        setData(r); setFailure(null); setLoading(false);
        // The last page emptied (after a delete): step back.
        if (r.pages > 0 && query.page > r.pages) setQuery((q) => ({ ...q, page: r.pages }));
      },
      (e) => { if (mine === request.current) { setFailure(e); setLoading(false); } }
    );
  }, [fetcher, query]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (search.trim() === (query.search || "")) return undefined;
    const timer = setTimeout(() => setQuery((q) => ({ ...q, search: search.trim(), page: 1 })), 350);
    return () => clearTimeout(timer);
  }, [search, query.search]);

  const filter = useCallback((changes) => setQuery((q) => ({ ...q, ...changes, page: 1 })), []);
  const setPage = useCallback((page) => setQuery((q) => ({ ...q, page })), []);
  return { query, search, setSearch, data, setData, loading, failure, setFailure, load, filter, setPage };
}
