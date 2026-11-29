import { Navigate, Outlet, useLocation } from "react-router-dom";

import Spinner from "../components/ui/Spinner.jsx";
import { useAuth } from "./AuthProvider.jsx";

export const PROFILE_PATH = "/profile";
export const ADMIN_PATH = "/admin";

/* Admin areas need at least one of these. The API checks every request again. */
export const ADMIN_PERMISSIONS = ["users:read", "sessions:manage-any", "bookings:manage", "audit:read"];

export const hasAny = (user, permissions) => permissions.some((p) => user?.permissions?.includes(p));

/* Where a signed-in person starts. */
export const HOST_PERMISSION = "sessions:manage-own";
export const homeFor = (user) =>
  hasAny(user, ADMIN_PERMISSIONS) ? ADMIN_PATH : hasAny(user, [HOST_PERMISSION]) ? "/host" : PROFILE_PATH;

/* Only paths inside this site, so a crafted link can't send people elsewhere after login. */
const safePath = (path) => (typeof path === "string" && /^\/(?![/\\])/.test(path) && path !== PROFILE_PATH ? path : null);

export function RequireAuth() {
  const { status } = useAuth();
  const { pathname } = useLocation();
  if (status === "loading") return <Spinner full label="Loading your account" />;
  return status === "authed" ? <Outlet /> : <Navigate to="/login" replace state={{ from: pathname }} />;
}

/* Login, sign-up and reset. Signing in on any of them lands here: the wanted page, else their home. */
export function GuestOnly() {
  const { status, user } = useAuth();
  const { state } = useLocation();
  if (status === "loading") return <Spinner full label="Loading" />;
  return status === "authed" ? <Navigate to={safePath(state?.from) || homeFor(user)} replace /> : <Outlet />;
}

/* Use inside RequireAuth. Someone without the permission is sent to their own home. */
export function RequirePermission({ any }) {
  const { user } = useAuth();
  return hasAny(user, any) ? <Outlet /> : <Navigate to={homeFor(user)} replace />;
}
