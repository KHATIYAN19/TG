import { useCallback, useRef, useState } from "react";

/* Busy state, field errors and the form message for one form. */
export const useSubmit = () => {
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState({});
  const [failure, setFailure] = useState(null);
  const running = useRef(false); // blocks double taps before React re-renders

  const run = useCallback(async (task, clientErrors = {}) => {
    if (running.current) return;
    setFailure(null);
    setErrors(clientErrors);
    if (Object.keys(clientErrors).length) {
      // Move focus to the first field that needs fixing.
      requestAnimationFrame(() => document.querySelector('[aria-invalid="true"]')?.focus());
      return;
    }

    running.current = true;
    setBusy(true);
    try {
      await task();
    } catch (error) {
      const fields = Object.fromEntries((error.issues || []).filter((i) => i.path).map((i) => [i.path, i.message]));
      setErrors(fields);
      setFailure(error);
    } finally {
      running.current = false;
      setBusy(false);
    }
  }, []);

  const reset = useCallback(() => { setErrors({}); setFailure(null); }, []);

  /* An error goes away as soon as its field is edited. */
  const clearError = useCallback((...fields) => setErrors((e) => Object.fromEntries(Object.entries(e).filter(([k]) => !fields.includes(k)))), []);

  return { busy, errors, failure, run, reset, clearError };
};
