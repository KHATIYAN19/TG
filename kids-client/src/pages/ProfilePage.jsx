import { useEffect } from "react";
import { Link } from "react-router-dom";
import { CaretRight, ChatCircleDots, Lifebuoy, Question, ShoppingBag, SquaresFour } from "@phosphor-icons/react";

import { useAuth } from "../auth/AuthContext.jsx";
import AccountDetails from "../components/profile/AccountDetails.jsx";
import Panel from "../components/profile/Panel.jsx";
import Security from "../components/profile/Security.jsx";
import { PRODUCT } from "../config/product.js";

const initials = (name) => name.trim().split(/\s+/).slice(0, 2).map((w) => [...w][0]).join("").toUpperCase();

const HELP = [
  ["/cart", ShoppingBag, "My cart"],
  ["/faq", Question, "Help and FAQs"],
  ["/contact", ChatCircleDots, "Contact us"],
];

/* The account page: who is signed in, and keeping the account safe. */
export default function ProfilePage() {
  const { user } = useAuth();
  useEffect(() => { document.title = `My account | ${PRODUCT.name}`; }, []);

  return (
    <div className="mx-auto w-full max-w-5xl px-3 py-4 sm:px-6">
      <header className="flex items-center gap-3 rounded-3xl bg-primary p-4 text-on-primary shadow-soft sm:p-5">
        <span aria-hidden="true" className="grid h-14 w-14 shrink-0 place-items-center rounded-full bg-sun font-display text-xl font-bold text-on-accent">{initials(user.name)}</span>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-xl font-bold leading-tight sm:text-2xl">{user.name}</h1>
          <p className="truncate text-sm text-on-primary/85">{user.email}</p>
        </div>
        {user.role === "admin" && (
          <Link to="/admin/dashboard" className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full bg-surface px-3.5 font-display text-sm font-semibold text-primary">
            <SquaresFour size={18} weight="duotone" aria-hidden="true" /> <span className="max-[380px]:sr-only">Store admin</span>
          </Link>
        )}
      </header>

      {/* One column on a phone; two on wider screens. */}
      <div className="mt-4 grid items-start gap-4 lg:grid-cols-2">
        <div className="min-w-0 space-y-4">
          <AccountDetails user={user} />
        </div>
        <div className="min-w-0 space-y-4">
          <Security user={user} />
          <Panel title="Help and more" Icon={Lifebuoy}>
            <ul className="divide-y divide-line">
              {HELP.map(([to, Icon, label]) => (
                <li key={to}>
                  <Link to={to} className="flex min-h-12 items-center gap-3 font-bold hover:text-primary">
                    <Icon size={20} weight="duotone" className="shrink-0 text-primary" aria-hidden="true" />
                    <span className="min-w-0 flex-1">{label}</span>
                    <CaretRight size={14} weight="bold" className="shrink-0 text-muted" aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          </Panel>
        </div>
      </div>
    </div>
  );
}
