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

  useEffect(() => {
    setSessionLostHandler(clear);
    // Restore the session from the refresh cookie after a page load.
    const settle = (next) => setState((current) => (current.status === "loading" ? next : current));
    refreshSession()
      .then((data) => settle({ status: "authed", user: data.user }))
      .catch(() => settle({ status: "guest", user: null }));
  }, [clear]);

  const logout = useCallback(async () => {
    await api("/auth/logout"); // throws if it failed: don't pretend to be signed out
    clear();
  }, [clear]);

  const value = useMemo(() => ({ ...state, signIn, logout }), [state, signIn, logout]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
