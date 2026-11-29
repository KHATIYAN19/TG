/*
  A half-finished step ("enter your code", "complete your Google profile"). Kept in sessionStorage
  because on phones people switch to their email app and the browser may reload the page when they
  come back. It never holds a password or a code.
*/
import { useCallback, useState } from "react";

const PREFIX = "ca.step.";

const read = (key) => {
  try {
    const value = JSON.parse(sessionStorage.getItem(PREFIX + key));
    return value && new Date(value.expiresAt) > new Date() ? value : null;
  } catch {
    return null;
  }
};

const write = (key, value) => {
  try {
    if (value) sessionStorage.setItem(PREFIX + key, JSON.stringify(value));
    else sessionStorage.removeItem(PREFIX + key);
  } catch { /* storage blocked: the step still works until a reload */ }
};

/* Build the stored shape from an API answer. */
export const toChallenge = (data, email) => ({
  challengeId: data.challengeId,
  expiresAt: data.expiresAt,
  email: data.email || email,
  resendAt: Date.now() + (data.resendAfter || 0) * 1000,
});

export const saveStep = write;

export const useStoredStep = (key) => {
  const [value, setValue] = useState(() => read(key));
  const save = useCallback((next) => { write(key, next); setValue(next); }, [key]);
  return [value, save];
};
