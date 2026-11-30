import { useEffect } from "react";
import { Link } from "react-router-dom";
import { CheckCircle } from "@phosphor-icons/react";

import { PRODUCT } from "../../config/product.js";
import Logo from "./Logo.jsx";
import { useNoIndex } from "../../seo/useSeo.js";

const POINTS = ["Follow every parcel in one place", "Cancel, return or replace items online", "Rate the books and toys you buy", "No child details needed"];

/* Phones: just the form. Wide screens: why an account helps, beside it. */
export default function AuthLayout({ title, subtitle, children, footer }) {
  useNoIndex();
  useEffect(() => { document.title = `${title} | ${PRODUCT.name}`; }, [title]);

  return (
    <div className="safe-bottom grid min-h-dvh lg:grid-cols-[1fr_1.15fr]">
      <aside className="relative hidden flex-col justify-between overflow-hidden bg-footer p-12 text-on-cta lg:flex">
        <Logo onDark />
        <div>
          <p className="font-display text-4xl font-bold leading-tight">Play, read and grow <span className="text-sun">together.</span></p>
          <ul className="mt-8 space-y-4">
            {POINTS.map((p) => <li key={p} className="flex items-center gap-3 text-lg font-bold"><CheckCircle size={26} weight="fill" className="text-sun" aria-hidden="true" /> {p}</li>)}
          </ul>
        </div>
        <p className="relative z-10 text-sm text-on-cta/70">Accounts are for parents and guardians aged 18 or older.</p>
        <span aria-hidden="true" className="absolute -right-24 -top-24 h-72 w-72 rounded-full bg-primary/50" />
        <span aria-hidden="true" className="absolute -bottom-24 -right-10 h-44 w-44 rounded-full bg-cta/60" />
      </aside>
      <div className="flex flex-col bg-gradient-to-b from-grape-soft/60 to-bg">
        <header className="flex h-16 items-center justify-between px-4 sm:px-8">
          <span className="lg:invisible"><Logo /></span>
          <Link to="/" className="link text-sm">Back to shop</Link>
        </header>
        <main className="flex flex-1 flex-col items-center justify-center px-4 pb-10 pt-2">
          <div className="w-full max-w-md">
            <div className="card p-6 sm:p-9">
              <h1 className="text-center text-3xl font-bold">{title}</h1>
              {subtitle && <p className="mt-1.5 break-words text-center text-muted">{subtitle}</p>}
              <div className="mt-6">{children}</div>
            </div>
            {footer && <p className="mt-5 text-center">{footer}</p>}
          </div>
        </main>
      </div>
    </div>
  );
}
