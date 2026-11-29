import { useCallback, useState } from "react";

/*
  A pending "enter your code" step. Kept in sessionStorage because on phones people switch to their
  email app, and the browser may reload this page when they come back. It holds no password or code.
*/
const read = (key) => {
  try {
    const value = JSON.parse(sessionStorage.getItem(key));
    return value && new Date(value.expiresAt) > new Date() ? value : null;
  } catch {
    return null;
  }
};

export const saveChallenge = (name, data) => {
  const value = {
    challengeId: data.challengeId,
    expiresAt: data.expiresAt,
    email: data.email,
    name: data.name,
    resendAt: Date.now() + (data.resendAfter || 0) * 1000,
  };
  try { sessionStorage.setItem(`kids.${name}`, JSON.stringify(value)); } catch { /* storage blocked */ }
  return value;
};

export const useChallenge = (name) => {
  const [challenge, setState] = useState(() => read(`kids.${name}`));

  const start = useCallback((data) => setState(saveChallenge(name, data)), [name]);
  const clear = useCallback(() => {
    try { sessionStorage.removeItem(`kids.${name}`); } catch { /* storage blocked */ }
    setState(null);
  }, [name]);

  return [challenge, start, clear];
};
