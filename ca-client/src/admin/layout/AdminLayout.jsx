/* Phones and tablets: top bar + slide-in menu. From 1024px: a fixed sidebar. */
import { Suspense, useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import { CalendarCheck, ClockCounterClockwise, CurrencyInr, IdentificationCard, List, Receipt, SignOut, SlidersHorizontal, SquaresFour, UsersThree, X } from "@phosphor-icons/react";

import { useAuth } from "../../auth/AuthProvider.jsx";
import { useMeta } from "../../config/MetaProvider.jsx";
import Logo from "../../components/ui/Logo.jsx";
import Spinner from "../../components/ui/Spinner.jsx";
import { usePermissions } from "../usePermissions.js";
import { ToastProvider, useToast } from "../ui/Toast.jsx";

const useNav = () => {
  const can = usePermissions();
  return [
    { to: "/admin", label: "Overview", Icon: SquaresFour, end: true, show: true },
    { to: "/admin/users", label: "Users", Icon: UsersThree, show: can.read },
    { to: "/admin/sessions", label: "Sessions", Icon: CalendarCheck, show: can.sessions },
    { to: "/admin/bookings", label: "Bookings", Icon: Receipt, show: can.bookings },
    { to: "/admin/settings", label: "Session rules", Icon: SlidersHorizontal, show: can.sessions },
    { to: "/admin/booking-settings", label: "Booking & refund rules", Icon: CurrencyInr, show: can.bookings },
    { to: "/admin/guide-record", label: "My CA record", Icon: IdentificationCard, show: can.sessions },
    { to: "/admin/activity", label: "Activity log", Icon: ClockCounterClockwise, show: can.audit },
  ].filter((item) => item.show);
};

function Menu({ items }) {
  const { user, logout } = useAuth();
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  const onLogout = async () => {
    setBusy(true);
    try {
      await logout();
    } catch (error) {
      toast(error.message, "error");
      setBusy(false);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-4">
      <nav aria-label="Dashboard" className="grid gap-1 overflow-y-auto">
        {items.map(({ to, label, Icon, end }) => (
          <NavLink key={to} to={to} end={end}
            className={({ isActive }) => `flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-bold transition ${isActive ? "bg-soft text-primary" : "text-body hover:bg-surface-2"}`}>
            <Icon size={19} weight="duotone" aria-hidden="true" />{label}
          </NavLink>
        ))}
      </nav>
      <div className="mt-auto grid gap-2 border-t border-line pt-3">
        <Link to="/profile" className="min-w-0 rounded-lg px-3 py-1 hover:bg-surface-2">
          <p className="truncate text-sm font-bold text-ink">{user.name}</p>
          <p className="truncate text-xs text-muted">{user.email}</p>
        </Link>
        <button type="button" onClick={onLogout} disabled={busy} className="flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-bold text-body hover:bg-surface-2">
          <SignOut size={19} weight="duotone" aria-hidden="true" />Log out
        </button>
      </div>
    </div>
  );
}

function Shell({ nav, home, title }) {
  const adminItems = useNav();
  const items = nav || adminItems;
  const { pathname, search } = useLocation();
  const { productName } = useMeta();
  const [open, setOpen] = useState(false);

  useEffect(() => { setOpen(false); }, [pathname, search]);
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);
  useEffect(() => { document.title = `${title} | ${productName}`; }, [productName, title]);
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = ""; };
  }, [open]);

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[248px_minmax(0,1fr)]">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-surface focus:px-4 focus:py-2">Skip to content</a>

      <aside className="sticky top-0 hidden h-screen flex-col gap-5 border-r border-line bg-surface p-4 lg:flex">
        <div className="flex items-center justify-between gap-2"><Link to={home}><Logo /></Link></div>
        <div className="min-h-0 flex-1"><Menu items={items} /></div>
      </aside>

      <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-2 border-b border-line bg-surface px-3 sm:px-5 lg:hidden">
        <button type="button" onClick={() => setOpen(true)} aria-label="Open menu" aria-expanded={open} className="grid h-[42px] w-[42px] shrink-0 place-items-center rounded-xl border-[1.5px] border-field-line text-ink">
          <List size={20} aria-hidden="true" />
        </button>
        <Link to={home} className="min-w-0"><Logo /></Link>
      </header>

      {open && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <button type="button" aria-label="Close menu" tabIndex={-1} className="absolute inset-0 bg-black-veil" onClick={() => setOpen(false)} />
          <div className="absolute inset-y-0 left-0 flex w-[min(300px,85vw)] flex-col gap-3 bg-surface p-4 shadow-card">
            <button type="button" autoFocus onClick={() => setOpen(false)} aria-label="Close menu" className="grid h-10 w-10 place-items-center self-end rounded-lg text-muted hover:bg-surface-2">
              <X size={20} aria-hidden="true" />
            </button>
            <div className="min-h-0 flex-1"><Menu items={items} /></div>
          </div>
        </div>
      )}

      <main id="main" className="safe-area min-w-0 pt-5 lg:!px-8 lg:pt-8">
        <div className="mx-auto w-full max-w-[1280px] pb-10"><Suspense fallback={<Spinner />}><Outlet /></Suspense></div>
      </main>
    </div>
  );
}

export default function AdminLayout({ nav, home = "/admin", title = "Admin" }) {
  return (
    <ToastProvider>
      <Shell nav={nav} home={home} title={title} />
    </ToastProvider>
  );
}
