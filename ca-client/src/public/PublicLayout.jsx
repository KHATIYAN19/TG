/* The student side: browse, book, and manage bookings. */
import { useEffect } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";

import { useAuth } from "../auth/AuthProvider.jsx";
import { homeFor } from "../auth/guards.jsx";
import { PRODUCT } from "../config/product.js";
import { useMeta } from "../config/MetaProvider.jsx";
import Logo from "../components/ui/Logo.jsx";
import { ToastProvider } from "../admin/ui/Toast.jsx";

const navClass = ({ isActive }) =>
  `inline-flex min-h-10 items-center whitespace-nowrap rounded-[10px] px-3 text-sm font-bold ${isActive ? "bg-soft text-primary" : "text-body hover:bg-surface-2"}`;

export default function PublicLayout() {
  const { status, user } = useAuth();
  const { pathname } = useLocation();
  const { productName } = useMeta();
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);

  const home = status === "authed" ? homeFor(user) : null;
  const account = !home ? { to: "/login", label: "Log in" }
    : { to: home, label: home === "/admin" ? "Dashboard" : home === "/host" ? "My slots" : "Profile" };

  return (
    <ToastProvider>
      <div className="flex min-h-screen flex-col">
        <header className="sticky top-0 z-30 border-b border-line bg-surface">
          <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-x-3 px-3 py-2 sm:px-6 md:h-16 md:py-0">
            <Link to="/" className="min-w-0"><Logo /></Link>
            <nav aria-label="Main" className="order-3 flex w-full gap-1 overflow-x-auto pt-2 md:order-none md:ml-auto md:w-auto md:pt-0">
              <NavLink to="/" end className={navClass}>Home</NavLink>
              <NavLink to="/sessions" className={navClass}>Open slots</NavLink>
              <NavLink to="/my-bookings" className={navClass}>My bookings</NavLink>
              <NavLink to={account.to} className={navClass}>{account.label}</NavLink>
            </nav>
          </div>
        </header>
        <main className="safe-area mx-auto w-full max-w-6xl flex-1 pt-5 sm:pt-8">
          <Outlet />
        </main>
        <footer className="border-t border-line px-4 py-5 text-center text-xs text-muted">
          {productName} · Questions? Write to <a className="link" href={`mailto:${PRODUCT.supportEmail}`}>{PRODUCT.supportEmail}</a> ·{" "}
          <a className="link" href={PRODUCT.termsUrl} target="_blank" rel="noreferrer">Terms</a> ·{" "}
          <a className="link" href={PRODUCT.privacyUrl} target="_blank" rel="noreferrer">Privacy</a>
        </footer>
      </div>
    </ToastProvider>
  );
}
