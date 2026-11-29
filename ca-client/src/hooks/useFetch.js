/*
  Load data for a screen. `key` describes what is being loaded: when it changes, it loads again.
  Late answers from an older key are ignored, and old data stays visible while reloading.
*/
import { useCallback, useEffect, useRef, useState } from "react";

export const useFetch = (load, key, { skip = false } = {}) => {
  const [state, setState] = useState({ data: null, error: null, loading: !skip, key: null });
  const [version, setVersion] = useState(0);
  const loader = useRef(load);
  loader.current = load;

  useEffect(() => {
    if (skip) {
      setState({ data: null, error: null, loading: false, key });
      return undefined;
    }
    let active = true;
    setState((s) => ({ ...s, loading: true, error: null }));
    loader.current()
      .then((data) => active && setState({ data, error: null, loading: false, key }))
      .catch((error) => active && setState((s) => ({ data: s.key === key ? s.data : null, error, loading: false, key })));
    return () => { active = false; };
  }, [key, version, skip]);

  const reload = useCallback(() => setVersion((v) => v + 1), []);
  return { data: state.data, error: state.error, loading: state.loading, reload };
};
