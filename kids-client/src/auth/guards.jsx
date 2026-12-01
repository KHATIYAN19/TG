import { Navigate, Outlet, useLocation } from "react-router-dom";

import { recallReturn, rememberReturn, safePath, useHere } from "./returnTo.js";

import Button from "../components/ui/Button.jsx";
import Spinner from "../components/ui/Spinner.jsx";
import { useAuth } from "./AuthContext.jsx";

export function RequireAuth() {
  const { status } = useAuth();
  const here = useHere();
  if (status === "loading") return <Spinner full label="Loading your account" />;
  return status === "authed" ? <Outlet /> : <Navigate to="/login" replace state={here} />;
}

/* Admin screens. This only decides what to show: the server checks the admin role on every request. */
export function RequireAdmin() {
  const { status, user } = useAuth();
  const here = useHere();
  if (status === "loading") return <Spinner full label="Loading your account" />;
  if (status !== "authed") return <Navigate to="/login" replace state={here} />;
  if (user.role !== "admin") {
    return (
      <main className="container-page py-20 text-center">
        <h1 className="text-2xl font-bold">Admins only</h1>
        <p className="mt-1 text-muted">Your account can't open this page.</p>
        <Button to="/" className="mt-6">Go home</Button>
      </main>
    );
  }
  return <Outlet />;
}

/* Login and sign-up. Signing in on these pages redirects from here: to the page they wanted, else the profile. */
export function GuestOnly() {
  const { status } = useAuth();
  const { state } = useLocation();
  // Kept as well, for the steps that lose it on the way (forgot password, "Go to log in").
  const asked = safePath(state?.from);
  if (asked) rememberReturn(asked);
  if (status === "loading") return <Spinner full label="Loading" />;
  return status === "authed" ? <Navigate to={asked || recallReturn() || "/profile"} replace /> : <Outlet />;
}
