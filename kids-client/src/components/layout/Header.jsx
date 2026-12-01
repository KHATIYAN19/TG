/*
  One calm bar: logo, a few places to shop, a search box, the cart and one account menu.
  On phones: logo, search and cart on top; the rest is in the bottom bar.
*/
import { useEffect, useRef, useState } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { CaretDown, MagnifyingGlass, Package, ShoppingBag, SignOut, SquaresFour, UserCircle, X } from "@phosphor-icons/react";

import { useAuth } from "../../auth/AuthContext.jsx";
import { useHere } from "../../auth/returnTo.js";
import { useCartCount } from "../../lib/cart.js";
import Button from "../ui/Button.jsx";
import Logo from "./Logo.jsx";
import { prefetchOn } from "./prefetch.js";

export const NAV = [
  { to: "/", label: "Home", end: true },
  { to: "/shop", label: "Toys & games" },
  { to: "/books", label: "Books" },
];

function SearchBox({ autoFocus, onDone }) {
  const navigate = useNavigate();
  const [text, setText] = useState("");
  return (
    <form role="search" className="relative w-full" onSubmit={(e) => {
      e.preventDefault();
      if (!text.trim()) return;
      navigate(`/search?q=${encodeURIComponent(text.trim())}`);
      setText("");
      document.activeElement?.blur();
      onDone?.();
    }}>
      <MagnifyingGlass size={18} weight="bold" className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-primary" aria-hidden="true" />
      {/* eslint-disable-next-line jsx-a11y/no-autofocus */}
      <input type="search" enterKeyHint="search" aria-label="Search the shop" placeholder="Search toys, cards and books" maxLength={80} value={text} onChange={(e) => setText(e.target.value)} autoFocus={autoFocus}
        className="h-11 w-full rounded-full border border-line bg-bg pl-11 pr-4 text-base placeholder:text-muted/80 focus:border-primary focus:bg-surface focus:outline-none focus:ring-2 focus:ring-primary/20" />
    </form>
  );
}

function AccountMenu() {
  const { status, user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  const { pathname } = useLocation();
  const here = useHere();
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return undefined;
    const away = (e) => { if (!box.current?.contains(e.target)) setOpen(false); };
    const esc = (e) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", esc); };
  }, [open]);

  if (status !== "authed") {
    return status === "guest" ? <Button to="/login" state={here} variant="outline" size="sm" className="!hidden md:!inline-flex"><UserCircle size={20} weight="duotone" aria-hidden="true" /> Sign in</Button> : null;
  }
  const item = "flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left font-bold hover:bg-grape-soft";
  return (
    <div ref={box} className="relative hidden md:block">
      <button type="button" aria-expanded={open} aria-haspopup="true" onClick={() => setOpen((o) => !o)} className="flex h-11 items-center gap-2 rounded-full border border-line bg-surface pl-1.5 pr-3 font-bold hover:border-primary">
        <span className="grid h-8 w-8 place-items-center rounded-full bg-sun font-display font-bold uppercase" aria-hidden="true">{user.name.charAt(0)}</span>
        <span className="max-w-24 truncate">{user.name.split(" ")[0]}</span>
        <CaretDown size={14} weight="bold" aria-hidden="true" />
      </button>
      {open && (
        <div className="pop absolute right-0 top-[3.25rem] z-40 w-60 rounded-2xl border border-line bg-surface p-2 shadow-soft">
          <p className="truncate px-3 pb-2 pt-1 text-sm text-muted">{user.email}</p>
          <Link to="/library" className={item}><Package size={20} weight="duotone" aria-hidden="true" /> My orders</Link>
          <Link to="/profile" className={item}><UserCircle size={20} weight="duotone" aria-hidden="true" /> My account</Link>
          {user.role === "admin" && <Link to="/admin/dashboard" className={item}><SquaresFour size={20} weight="duotone" aria-hidden="true" /> Store admin</Link>}
          <button type="button" className={`${item} text-danger`} onClick={() => logout().catch(() => {})}><SignOut size={20} weight="duotone" aria-hidden="true" /> Log out</button>
        </div>
      )}
    </div>
  );
}

export default function Header() {
  const inCart = useCartCount();
  const { pathname } = useLocation();
  const [searching, setSearching] = useState(false);
  useEffect(() => setSearching(false), [pathname]);

  return (
    <header className="sticky top-0 z-30 border-b border-line bg-header/95 backdrop-blur">
      <div className="container-page flex h-[4.5rem] items-center gap-3 lg:gap-6">
        <Logo />
        <nav aria-label="Shop" className="hidden md:block">
          <ul className="flex items-center gap-1">
            {NAV.map(({ to, label, end }) => (
              <li key={to} className={to === "/" ? "hidden xl:block" : ""}>
                <NavLink to={to} end={end} {...prefetchOn(to)} className={({ isActive }) => `flex h-11 items-center whitespace-nowrap rounded-full px-3.5 font-display text-[1.02rem] font-semibold transition ${isActive ? "bg-grape-soft text-primary" : "text-ink hover:bg-surface-2"}`}>{label}</NavLink>
              </li>
            ))}
          </ul>
        </nav>
        <div className="ml-auto hidden min-w-0 max-w-sm flex-1 lg:block"><SearchBox /></div>
        <div className="ml-auto flex items-center gap-2 lg:ml-0">
          <button type="button" aria-label={searching ? "Close search" : "Search"} aria-expanded={searching} onClick={() => setSearching((s) => !s)} className="grid h-11 w-11 place-items-center rounded-full border border-line bg-surface lg:hidden">
            {searching ? <X size={20} weight="bold" aria-hidden="true" /> : <MagnifyingGlass size={20} weight="bold" aria-hidden="true" />}
          </button>
          <Link to="/cart" aria-label={`Cart, ${inCart} item${inCart === 1 ? "" : "s"}`} className="relative flex h-11 items-center gap-2 rounded-full bg-cta px-3.5 font-display font-semibold text-on-cta hover:bg-cta-hover sm:px-4">
            <ShoppingBag size={22} weight="fill" aria-hidden="true" />
            <span className="hidden sm:inline">Cart</span>
            {inCart > 0 && <span aria-hidden="true" className="absolute -right-1 -top-1 grid h-6 min-w-6 place-items-center rounded-full border-2 border-surface bg-sun px-1 text-xs font-extrabold text-on-accent">{inCart > 99 ? "99+" : inCart}</span>}
          </Link>
          <AccountMenu />
        </div>
      </div>
      {searching && <div className="container-page pop pb-3 lg:hidden"><SearchBox autoFocus onDone={() => setSearching(false)} /></div>}
    </header>
  );
}
