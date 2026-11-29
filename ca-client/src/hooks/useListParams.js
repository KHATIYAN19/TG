/* Filters live in the address bar, so Back works and a filtered view can be shared or reloaded. */
import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";

export const useListParams = (defaults) => {
  const [search, setSearch] = useSearchParams();
  const params = Object.fromEntries(Object.entries(defaults).map(([k, v]) => [k, search.get(k) ?? v]));

  const set = useCallback((changes) => {
    setSearch((current) => {
      const next = new URLSearchParams(current);
      for (const [key, value] of Object.entries(changes)) {
        if (value === "" || value === null || value === undefined) next.delete(key);
        else next.set(key, String(value));
      }
      // Any new filter starts again at page 1.
      if (!("page" in changes)) next.delete("page");
      return next;
    }, { replace: true });
  }, [setSearch]);

  return [params, set];
};

/* The text box updates at once; the value is reported after the person pauses typing. */
export const useDebouncedInput = (value, onCommit, delay = 450) => {
  const [text, setText] = useState(value);
  useEffect(() => { setText(value); }, [value]);
  useEffect(() => {
    if (text === value) return undefined;
    const timer = setTimeout(() => onCommit(text), delay);
    return () => clearTimeout(timer);
  }, [text, value, onCommit, delay]);
  return [text, setText];
};
