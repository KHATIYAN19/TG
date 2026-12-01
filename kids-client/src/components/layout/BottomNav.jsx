import { Link, useLocation } from "react-router-dom";
import { Books, House, Package, PuzzlePiece, UserCircle } from "@phosphor-icons/react";

import { useAuth } from "../../auth/AuthContext.jsx";
import { prefetchOn } from "./prefetch.js";

/* Thumb-friendly navigation for phones. The cart stays at the top, beside search. */
export default function BottomNav() {
  const { status } = useAuth();
  const { pathname } = useLocation();
  const items = [
    { to: "/", label: "Home", Icon: House, active: pathname === "/" },
    { to: "/shop", label: "Toys", Icon: PuzzlePiece, active: pathname.startsWith("/shop") },
    { to: "/books", label: "Books", Icon: Books, active: pathname.startsWith("/books") || pathname.startsWith("/bundles") },
    { to: "/library", label: "Orders", Icon: Package, active: pathname.startsWith("/library") },
    { to: status === "authed" ? "/profile" : "/login", state: status === "authed" ? undefined : { from: "/profile" }, label: "Account", Icon: UserCircle, active: pathname === "/profile" },
  ];
  return (
    <nav aria-label="Main" className="safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface md:hidden">
      <ul className="grid grid-cols-5">
        {items.map(({ to, state, label, Icon, active }) => (
          <li key={label}>
            <Link to={to} state={state} {...prefetchOn(to)} aria-current={active ? "page" : undefined} className={`flex h-16 flex-col items-center justify-center gap-0.5 text-[0.72rem] font-extrabold ${active ? "text-primary" : "text-muted"}`}>
              <span className={`grid h-8 w-12 place-items-center rounded-full ${active ? "bg-grape-soft" : ""}`}><Icon size={22} weight={active ? "fill" : "duotone"} aria-hidden="true" /></span>
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
