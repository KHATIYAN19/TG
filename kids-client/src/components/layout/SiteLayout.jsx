import { Link, Outlet, useLocation } from "react-router-dom";

import { useAuth } from "../../auth/AuthContext.jsx";
import { PRODUCT } from "../../config/product.js";
import { useCartSync } from "../../hooks/useCartSync.js";
import { AGES } from "../../pages/home/content.js";
import BottomNav from "./BottomNav.jsx";
import Header from "./Header.jsx";
import Logo from "./Logo.jsx";
import { POLICIES, policyPath } from "../../pages/legal/content.js";
import { useNoIndex } from "../../seo/useSeo.js";

const COLUMNS = [
  { title: "Shop", links: [["Toys & games", "/shop"], ["Books", "/books"], ["Book bundles", "/books?format=bundles"], ["Help & FAQs", "/faq"]] },
  { title: "By age", links: AGES.map(({ range, band }) => [`${range} years`, `/shop?ages=${band}`]) },
];

/* Pages about one visitor, or with no content of their own: kept out of search (also in vercel.json). */
const PRIVATE = /^\/(cart|checkout|payment|search|library|profile)(\/|$)/;

const accountLinks = (signedIn) => ({
  title: "Your account",
  links: [["My orders", "/library"], ["Cart", "/cart"], ...(signedIn ? [["My account", "/profile"]] : [["Sign in", "/login"], ["Create account", "/signup"]])],
});

export default function SiteLayout() {
  const { pathname } = useLocation();
  const { status } = useAuth();
  useNoIndex(PRIVATE.test(pathname));
  useCartSync(pathname);
  // Checkout keeps only its own pay button at the bottom of a phone screen.
  const paying = ["/checkout", "/cart/checkout"].includes(pathname);
  return (
    <div className="flex min-h-dvh flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-3 focus:z-50 focus:rounded-full focus:bg-sun focus:px-4 focus:py-2 focus:font-bold focus:text-on-accent">
        Skip to content
      </a>
      <Header />
      <main id="main" className="flex-1 pb-16">
        <Outlet />
      </main>
      <footer className={`bg-footer text-on-cta ${paying ? "pb-8" : "pb-24 md:pb-8"}`}>
        <div className="container-page grid grid-cols-2 gap-x-6 gap-y-10 pt-12 md:grid-cols-[1.4fr_1fr_1fr_1fr]">
          <div className="col-span-2 md:col-span-1">
            <Logo onDark />
            <p className="mt-3 max-w-xs text-on-cta/85">{PRODUCT.tagline}. Storybooks, flash cards, games and toys.</p>
          </div>
          {[...COLUMNS, accountLinks(status === "authed")].map(({ title, links }) => (
            <nav key={title} aria-label={title}>
              <h2 className="text-lg font-semibold text-sun">{title}</h2>
              <ul className="mt-3 space-y-1">
                {links.map(([label, to]) => <li key={label}><Link to={to} className="inline-block py-1.5 text-on-cta/85 underline-offset-4 hover:text-on-cta hover:underline">{label}</Link></li>)}
              </ul>
            </nav>
          ))}
        </div>
        <div className="container-page mt-10">
          <nav aria-label="Policies and help" className="border-t border-on-cta/20 pt-4">
            <ul className="flex flex-wrap gap-x-5">
              {POLICIES.map((p) => <li key={p.slug}><Link to={policyPath(p.slug)} className="inline-block py-2 text-sm font-bold text-on-cta/85 underline-offset-4 hover:text-on-cta hover:underline">{p.title}</Link></li>)}
            </ul>
          </nav>
          <p className="border-t border-on-cta/20 pt-5 text-sm text-on-cta/75">© {new Date().getFullYear()} {PRODUCT.name} · {PRODUCT.domain}. Accounts are for parents and guardians aged 18 or older.</p>
        </div>
      </footer>
      {!paying && <BottomNav />}
    </div>
  );
}
