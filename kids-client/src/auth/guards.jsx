import { Navigate, Outlet, useLocation } from "react-router-dom";

import Button from "../components/ui/Button.jsx";
import Spinner from "../components/ui/Spinner.jsx";
import { useAuth } from "./AuthContext.jsx";

/* Only paths inside this site, so a crafted link can't send people elsewhere after login. */
const safePath = (path) => (typeof path === "string" && /^\/(?![/\\])/.test(path) ? path : "/profile");

export function RequireAuth() {
  const { status } = useAuth();
  const { pathname, search } = useLocation();
  if (status === "loading") return <Spinner full label="Loading your account" />;
  return status === "authed" ? <Outlet /> : <Navigate to="/login" replace state={{ from: pathname + search }} />;
}

/* Admin screens. This only decides what to show: the server checks the admin role on every request. */
export function RequireAdmin() {
  const { status, user } = useAuth();
  const { pathname, search } = useLocation();
  if (status === "loading") return <Spinner full label="Loading your account" />;
  if (status !== "authed") return <Navigate to="/login" replace state={{ from: pathname + search }} />;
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
  if (status === "loading") return <Spinner full label="Loading" />;
  return status === "authed" ? <Navigate to={safePath(state?.from)} replace /> : <Outlet />;
}
