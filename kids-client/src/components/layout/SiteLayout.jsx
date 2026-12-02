import { useEffect } from "react";
import { Outlet, useLocation } from "react-router-dom";

import { forgetReturn } from "../../auth/returnTo.js";
import { useCartSync } from "../../hooks/useCartSync.js";
import MobileGate from "../auth/MobileGate.jsx";
import BottomNav from "./BottomNav.jsx";
import Footer from "./Footer.jsx";
import Header from "./Header.jsx";
import { useNoIndex } from "../../seo/useSeo.js";

/* Pages about one visitor, or with no content of their own: kept out of search (also in vercel.json). */
const PRIVATE = /^\/(cart|checkout|payment|search|library|profile)(\/|$)/;

export default function SiteLayout() {
  const { pathname } = useLocation();
  // Back in the shop: an earlier "come back here after login" no longer applies.
  useEffect(forgetReturn, [pathname]);
  useNoIndex(PRIVATE.test(pathname));
  useCartSync(pathname);
  // Checkout keeps only its own pay button at the bottom of a phone screen.
  const paying = ["/checkout", "/cart/checkout"].includes(pathname);
  return (
    <div className="flex min-h-dvh flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-3 focus:z-50 focus:rounded-full focus:bg-sun focus:px-4 focus:py-2 focus:font-bold focus:text-on-accent">
        Skip to content
      </a>
      <MobileGate />
      <Header />
      <main id="main" className="flex-1 pb-16">
        <Outlet />
      </main>
      <Footer paying={paying} />
      {!paying && <BottomNav />}
    </div>
  );
}
