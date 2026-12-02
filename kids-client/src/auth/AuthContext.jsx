import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

import { api, refreshSession, setAccessToken, setSessionLostHandler } from "../api/client.js";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [state, setState] = useState({ status: "loading", user: null });

  const clear = useCallback(() => {
    setAccessToken(null);
    setState({ status: "guest", user: null });
  }, []);

  /* data = any API answer that carries { token, user } */
  const signIn = useCallback((data) => {
    setAccessToken(data.token);
    setState({ status: "authed", user: data.user });
  }, []);

  /* The signed-in person's details changed (e.g. they added a mobile number). */
  const updateUser = useCallback((user) => setState((s) => (s.status === "authed" ? { ...s, user } : s)), []);

  useEffect(() => {
    setSessionLostHandler(clear);
    // Restore the session from the refresh cookie after a page load.
    refreshSession()
      .then((data) => setState((s) => (s.status === "loading" ? { status: "authed", user: data.user } : s)))
      .catch(() => setState((s) => (s.status === "loading" ? { status: "guest", user: null } : s)));
  }, [clear]);

  const logout = useCallback(async () => {
    await api("/auth/logout"); // throws if it failed: don't pretend to be signed out
    clear();
  }, [clear]);

  const value = useMemo(() => ({ ...state, signIn, updateUser, logout, clear }), [state, signIn, updateUser, logout, clear]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
