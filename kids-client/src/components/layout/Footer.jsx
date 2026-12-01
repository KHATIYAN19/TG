/*
  The foot of every shop page: a deep plum panel with rounded top corners that lifts off the page.
  A strip for help first, then the brand beside the ways around the shop, then the policies.
*/
import { Link } from "react-router-dom";
import { ArrowRight, ChatCircleDots, EnvelopeSimple, Lifebuoy } from "@phosphor-icons/react";

import { useAuth } from "../../auth/AuthContext.jsx";
import { useHere } from "../../auth/returnTo.js";
import { PRODUCT, SUPPORT_EMAIL } from "../../config/product.js";
import { AGES } from "../../pages/home/content.js";
import { POLICIES, policyPath } from "../../pages/legal/content.js";
import Logo from "./Logo.jsx";

const SHOP = [["Toys & games", "/shop"], ["Books", "/books"], ["Printable books", "/books?format=digital"], ["Book bundles", "/books?format=bundles"]];

/* [label, address, router state] */
const accountLinks = (signedIn, here) => [
  ["My orders", "/library"],
  ["Cart", "/cart"],
  ...(signedIn ? [["My account", "/profile"]] : [["Sign in", "/login", here], ["Create account", "/signup", here]]),
];

/* `wide` takes a whole row on phones, with its links two abreast. */
function Column({ title, links, wide }) {
  return (
    <nav aria-label={title} className={wide ? "col-span-2 md:col-span-1" : ""}>
      <h2 className="flex items-center gap-2 text-base font-semibold uppercase tracking-wide text-sun">
        <span aria-hidden="true" className="h-1.5 w-5 rounded-full bg-sun" />{title}
      </h2>
      <ul className={`mt-3 ${wide ? "grid grid-cols-2 gap-x-6 md:block" : ""}`}>
        {links.map(([label, to, state]) => (
          <li key={label}>
            <Link to={to} state={state} className="group inline-flex min-h-10 items-center gap-1.5 font-semibold text-on-cta/85 transition hover:text-on-cta">
              {label}
              <ArrowRight size={14} weight="bold" aria-hidden="true" className="-translate-x-1 text-sun opacity-0 transition group-hover:translate-x-0 group-hover:opacity-100 group-focus-visible:translate-x-0 group-focus-visible:opacity-100" />
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export default function Footer({ paying }) {
  const { status } = useAuth();
  const here = useHere();
  return (
    <footer className={`relative isolate overflow-hidden rounded-t-[2.5rem] bg-footer text-on-cta shadow-soft sm:rounded-t-[3.5rem] lg:rounded-t-[4.5rem] ${paying ? "pb-8" : "pb-24 md:pb-8"}`}>
      {/* Soft shapes behind the words. The ribbon along the top follows the rounded corners. */}
      <span aria-hidden="true" className="absolute inset-x-0 top-0 h-2 bg-gradient-to-r from-sun via-coral via-40% to-sky" />
      <span aria-hidden="true" className="absolute -left-24 top-24 -z-10 h-72 w-72 rounded-full bg-primary/40 blur-2xl" />
      <span aria-hidden="true" className="absolute -right-20 bottom-10 -z-10 h-64 w-64 rounded-full bg-cta/30 blur-2xl" />

      <div className="container-page pt-8 sm:pt-12">
        <section aria-label="Help" className="flex flex-col gap-4 rounded-3xl border border-on-cta/15 bg-on-cta/10 p-5 sm:rounded-[2rem] sm:p-7 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-4">
            <span aria-hidden="true" className="hidden h-14 w-14 shrink-0 place-items-center rounded-2xl bg-sun text-on-accent sm:grid"><Lifebuoy size={30} weight="duotone" /></span>
            <div>
              <h2 className="text-2xl font-bold leading-tight">Need a hand?</h2>
              <p className="mt-1 text-on-cta/85">Questions about an order, a download or what to pick: we're here to help.</p>
            </div>
          </div>
          <div className="flex flex-col gap-2.5 min-[420px]:flex-row">
            <Link to="/contact" className="inline-flex min-h-12 items-center justify-center gap-2 whitespace-nowrap rounded-full bg-sun px-6 font-display font-semibold text-on-accent transition hover:-translate-y-0.5">
              <ChatCircleDots size={20} weight="duotone" aria-hidden="true" /> Contact us
            </Link>
            <Link to="/faq" className="inline-flex min-h-12 items-center justify-center whitespace-nowrap rounded-full border border-on-cta/40 px-6 font-display font-semibold transition hover:bg-on-cta/10">Help & FAQs</Link>
          </div>
        </section>

        <div className="grid grid-cols-2 gap-x-6 gap-y-9 pt-10 md:grid-cols-[1.5fr_1fr_1fr_1fr] md:pt-14">
          <div className="col-span-2 md:col-span-1">
            <Logo onDark />
            <p className="mt-3 max-w-xs text-on-cta/85">{PRODUCT.tagline}. Storybooks, printable books, flash cards, games and toys.</p>
            <a href={`mailto:${SUPPORT_EMAIL}`} className="mt-4 inline-flex min-h-11 max-w-full items-center gap-2 rounded-full bg-on-cta/10 px-4 text-sm font-bold transition hover:bg-on-cta/20">
              <EnvelopeSimple size={18} weight="duotone" className="shrink-0 text-sun" aria-hidden="true" /> <span className="truncate">{SUPPORT_EMAIL}</span>
            </a>
          </div>
          <Column title="Shop" links={SHOP} />
          <Column title="By age" links={AGES.map(({ range, band }) => [`${range} years`, `/shop?ages=${band}`])} />
          <Column title="Your account" links={accountLinks(status === "authed", here)} wide />
        </div>

        <nav aria-label="Policies and help" className="mt-10 border-t border-on-cta/15 pt-5">
          <ul className="flex flex-wrap gap-2">
            {POLICIES.map((p) => (
              <li key={p.slug}>
                <Link to={policyPath(p.slug)} className="inline-flex min-h-10 items-center rounded-full border border-on-cta/20 px-4 text-sm font-bold text-on-cta/85 transition hover:border-sun hover:text-on-cta">{p.title}</Link>
              </li>
            ))}
          </ul>
        </nav>
        <div className="mt-6 flex flex-col gap-1 rounded-2xl bg-on-cta/5 px-4 py-3 text-sm text-on-cta/75 md:flex-row md:items-center md:justify-between md:rounded-full md:px-6">
          <p>© {new Date().getFullYear()} {PRODUCT.name} · {PRODUCT.domain}</p>
          <p>Accounts are for parents and guardians aged 18 or older.</p>
        </div>
      </div>
    </footer>
  );
}
