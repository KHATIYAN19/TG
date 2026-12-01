import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import {
  ArrowSquareOut, ArrowsClockwise, EnvelopeSimple, Books, ChartLineUp, Coins, Wallet, PuzzlePiece, CaretDown, ChatCircleText, CreditCard, Gear, List, MagnifyingGlass, Package, Receipt, SignOut, SquaresFour, Tag, Truck, Users, X,
} from "@phosphor-icons/react";

import { useAuth } from "../auth/AuthContext.jsx";
import Mark from "../components/brand/Mark.jsx";
import Wordmark from "../components/brand/Wordmark.jsx";
import { PRODUCT } from "../config/product.js";
import { useNoIndex } from "../seo/useSeo.js";
import { ErrorNote } from "./components/dialogs.jsx";
import { adminApi } from "./lib/api.js";
import Button from "./ui/Button.jsx";
import { Avatar, Spinner } from "./ui/index.jsx";
import "./ui/admin.css";

/* count: which "needs attention" figures show as a chip next to the link. */
const GROUPS = [
  [null, [{ to: "/admin/dashboard", label: "Dashboard", Icon: SquaresFour }]],
  ["Sales", [
    { to: "/admin/orders", label: "Orders", Icon: Receipt, count: ["toPack"], hint: "to pack" },
    { to: "/admin/fulfilment", label: "Fulfilment", Icon: Truck, count: ["parcelProblems"], hint: "orders with a parcel needing action" },
    { to: "/admin/returns", label: "Returns", Icon: ArrowsClockwise, count: ["returnsToReview"], hint: "waiting for your answer" },
    { to: "/admin/payments", label: "Payments", Icon: CreditCard, count: ["refundsDue"], hint: "refunds due" },
  ]],
  ["Finance", [
    { to: "/admin/finance", label: "Profit and balance", Icon: ChartLineUp, end: true },
    { to: "/admin/finance/entries", label: "Costs and income", Icon: Wallet },
    { to: "/admin/finance/orders", label: "Order profit", Icon: Coins },
  ]],
  ["Catalogue", [
    { to: "/admin/books", label: "Books", Icon: Books, count: ["outOfStock"], hint: "out of stock" },
    { to: "/admin/products", label: "Physical products", Icon: PuzzlePiece, count: ["productsOut"], hint: "out of stock" },
    { to: "/admin/bundles", label: "Bundles", Icon: Package },
    { to: "/admin/coupons", label: "Coupons", Icon: Tag },
  ]],
  ["Customers", [{ to: "/admin/users", label: "Users", Icon: Users }, { to: "/admin/reviews", label: "Reviews", Icon: ChatCircleText }]],
  ["System", [
    { to: "/admin/emails", label: "Emails", Icon: EnvelopeSimple, count: ["mailFailed"], hint: "emails that failed and need you" },
    { to: "/admin/settings", label: "Settings", Icon: Gear },
  ]],
];
const LINKS = GROUPS.flatMap(([group, links]) => links.map((link) => ({ ...link, group })));

const MetaContext = createContext(null);
export const useCatalogMeta = () => useContext(MetaContext);

const Brand = () => (
  <Link to="/admin/dashboard" aria-label={`${PRODUCT.name} admin dashboard`} className="flex items-center gap-3">
    <Mark className="h-9 w-9" />
    <span className="leading-tight">
      <Wordmark onDark title={PRODUCT.name} className="h-[1.35rem]" />
      <span className="block text-xs">Store admin</span>
    </span>
  </Link>
);

function Navigation({ counts }) {
  return (
    <>
      <nav aria-label="Admin sections" className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
        {GROUPS.map(([group, links]) => (
          <div key={group || "top"}>
            {group && <p className="px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] opacity-60">{group}</p>}
            <ul className="space-y-0.5">
              {links.map(({ to, label, Icon, count, hint, end }) => {
                const waiting = (count || []).reduce((t, key) => t + (counts?.[key] || 0), 0);
                return (
                  <li key={to}>
                    <NavLink to={to} end={end} className="nav-item" aria-label={label}>
                      <Icon size={19} weight="duotone" aria-hidden="true" /> {label}
                      {waiting > 0 && <span className="nav-count" title={`${waiting} ${hint}`}>{waiting > 99 ? "99+" : waiting}</span>}
                    </NavLink>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
      <div className="border-t border-on-primary/10 p-3">
        <Link to="/" className="nav-item"><ArrowSquareOut size={19} weight="duotone" aria-hidden="true" /> View store</Link>
      </div>
    </>
  );
}

/* Find an order from anywhere. "/" jumps to the box. */
function OrderSearch() {
  const [text, setText] = useState("");
  const input = useRef(null);
  const navigate = useNavigate();
  useEffect(() => {
    const key = (e) => {
      if (e.key !== "/" || e.target.closest("input,textarea,select,dialog,[contenteditable]")) return;
      e.preventDefault();
      input.current?.focus();
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, []);
  return (
    <form role="search" className="relative w-full max-w-sm" onSubmit={(e) => {
      e.preventDefault();
      if (!text.trim()) return;
      navigate(`/admin/orders?q=${encodeURIComponent(text.trim())}`);
      setText("");
      input.current.blur();
    }}>
      <MagnifyingGlass size={16} weight="bold" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden="true" />
      <input ref={input} type="search" aria-label="Find an order" placeholder="Find an order, buyer or payment…" value={text} onChange={(e) => setText(e.target.value)} className="field !bg-surface-2 !pl-9 !pr-9" />
      <kbd className="pointer-events-none absolute right-2.5 top-1/2 hidden -translate-y-1/2 rounded border border-line bg-surface px-1.5 text-[11px] text-muted sm:block" aria-hidden="true">/</kbd>
    </form>
  );
}

function Account() {
  const { user, logout } = useAuth();
  const [error, setError] = useState("");
  const ref = useRef(null);
  useEffect(() => {
    const close = (e) => { if (ref.current?.open && !ref.current.contains(e.target)) ref.current.open = false; };
    document.addEventListener("click", close);
    return () => document.removeEventListener("click", close);
  }, []);
  return (
    <details ref={ref} className="relative shrink-0">
      <summary aria-label="Your account" className="flex cursor-pointer list-none items-center gap-2 rounded-lg p-1 hover:bg-surface-2 [&::-webkit-details-marker]:hidden">
        <Avatar name={user?.name} />
        <span className="hidden max-w-36 truncate font-semibold md:block">{user?.name}</span>
        <CaretDown size={12} weight="bold" className="hidden text-muted md:block" aria-hidden="true" />
      </summary>
      <div className="toast absolute right-0 top-12 z-40 w-64 rounded-xl border border-line bg-surface p-1.5">
        <p className="border-b border-line px-2.5 pb-2 pt-1 font-semibold">{user?.name}<span className="block truncate text-[13px] font-normal text-muted">{user?.email}</span></p>
        <button type="button" className="mt-1 flex min-h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left font-medium hover:bg-surface-2" onClick={() => logout().catch((e) => setError(e.message))}>
          <SignOut size={16} aria-hidden="true" /> Log out
        </button>
        {error && <p role="alert" className="px-2.5 py-1 text-[13px] text-danger">{error}</p>}
      </div>
    </details>
  );
}

export default function AdminLayout() {
  useNoIndex();
  const [meta, setMeta] = useState(null);
  const [error, setError] = useState(null);
  const [open, setOpen] = useState(false);
  const [counts, setCounts] = useState(null);
  const { pathname } = useLocation();
  const load = useCallback(() => { setError(null); adminApi.meta().then(setMeta, setError); }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { setOpen(false); }, [pathname]);
  // Counts are refreshed on each page change; if that fails the chips are simply left as they were.
  useEffect(() => { adminApi.attention().then((r) => setCounts(r.attention), () => {}); }, [pathname]);
  // The longest match, so /admin/finance/orders isn't named after /admin/finance.
  const here = LINKS.filter((l) => pathname.startsWith(l.to)).sort((a, b) => b.to.length - a.to.length)[0];

  return (
    <div className="admin min-h-dvh">
      <aside className="sidebar fixed inset-y-0 left-0 z-30 hidden w-[15.5rem] flex-col lg:flex">
        <div className="flex h-16 shrink-0 items-center border-b border-on-primary/10 px-4"><Brand /></div>
        <Navigation counts={counts} />
      </aside>

      {open && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="sidebar flex w-72 max-w-[85%] flex-col">
            <div className="flex h-16 shrink-0 items-center justify-between border-b border-on-primary/10 px-4">
              <Brand />
              <button type="button" aria-label="Close menu" onClick={() => setOpen(false)} className="grid h-9 w-9 place-items-center rounded-lg"><X size={20} aria-hidden="true" /></button>
            </div>
            <Navigation counts={counts} />
          </div>
          <button type="button" aria-label="Close menu behind" className="flex-1 bg-[rgb(15_22_41/0.5)]" onClick={() => setOpen(false)} />
        </div>
      )}

      <div className="lg:pl-[15.5rem]">
        <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-line bg-surface px-4 sm:px-6">
          <button type="button" aria-label="Open menu" aria-expanded={open} onClick={() => setOpen(true)} className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-line lg:hidden">
            <List size={20} aria-hidden="true" />
          </button>
          <p className="mr-auto hidden min-w-0 truncate text-muted xl:block">{here?.group && <>{here.group} <span aria-hidden="true">/</span> </>}<strong className="text-ink">{here?.label}</strong></p>
          <div className="flex min-w-0 flex-1 justify-end xl:flex-none xl:basis-96"><OrderSearch /></div>
          <Account />
        </header>

        <main className="mx-auto max-w-[80rem] px-4 py-6 sm:px-6">
          {error ? (
            <div className="mx-auto max-w-md space-y-3 py-10">
              <ErrorNote error={error} />
              <Button type="button" block onClick={load}>Try again</Button>
            </div>
          ) : meta ? (
            <MetaContext.Provider value={meta}><Outlet /></MetaContext.Provider>
          ) : (
            <Spinner full label="Loading admin" />
          )}
        </main>
      </div>
    </div>
  );
}
