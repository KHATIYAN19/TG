import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { CheckCircle, EnvelopeSimple, FileText, Printer } from "@phosphor-icons/react";

import { storeApi } from "../../api/store.js";
import PageHero from "../../components/ui/PageHero.jsx";
import { BUSINESS, POLICY_UPDATED } from "../../config/legal.js";
import { PRODUCT, SUPPORT_EMAIL } from "../../config/product.js";
import { rupees } from "../../lib/money.js";
import { POLICIES, policyPath } from "./content.js";

/* The support address inside a sentence becomes a link. */
const Words = ({ children }) =>
  children.split(SUPPORT_EMAIL).flatMap((part, i) => (i ? [<a key={i} className="link break-all" href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>, part] : [part]));

/* Today's cart delivery charge, straight from the store's settings. Left out if it can't be loaded. */
function DeliveryToday() {
  const [delivery, setDelivery] = useState(null);
  useEffect(() => { storeApi.shop().then((r) => setDelivery(r.delivery), () => {}); }, []);
  if (!delivery) return null;
  const { chargePaise, freeAbovePaise } = delivery;
  return (
    <section aria-label="Current delivery charges" className="rounded-blob border-2 border-sun bg-sun-soft p-5">
      <h2 className="text-lg font-bold">Cart delivery charges today</h2>
      <dl className="mt-2 grid gap-3 sm:grid-cols-2">
        <div><dt className="text-sm text-muted">Delivery charge per order</dt><dd className="text-2xl font-bold">{chargePaise ? rupees(chargePaise) : "Free"}</dd></div>
        {chargePaise > 0 && <div><dt className="text-sm text-muted">Free delivery</dt><dd className="text-2xl font-bold">{freeAbovePaise ? `From ${rupees(freeAbovePaise)}` : "Only on free-shipping items"}</dd></div>}
      </dl>
    </section>
  );
}

function Section({ section, number }) {
  const { id, title, text = [], points, after = [], table } = section;
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-28 border-t border-line pt-6 first:border-0 first:pt-0">
      <h2 id={`${id}-title`} className="text-xl font-bold"><span className="mr-2 text-primary">{number}.</span>{title}</h2>
      <div className="mt-2 space-y-3 leading-7">
        {text.map((t) => <p key={t}><Words>{t}</Words></p>)}
        {points && <ul className="list-disc space-y-2 pl-5 marker:text-primary">{points.map((t) => <li key={t}><Words>{t}</Words></li>)}</ul>}
        {table && (
          <div className="overflow-hidden rounded-2xl border border-line">
            <table className="w-full text-left text-sm leading-6">
              <thead className="bg-grape-soft"><tr>{table.head.map((h) => <th key={h} className="w-1/2 p-3 font-bold">{h}</th>)}</tr></thead>
              <tbody>{table.rows.map((row) => <tr key={row[0]} className="border-t border-line align-top">{row.map((cell) => <td key={cell} className="p-3">{cell}</td>)}</tr>)}</tbody>
            </table>
          </div>
        )}
        {after.map((t) => <p key={t}><Words>{t}</Words></p>)}
      </div>
    </section>
  );
}

/* Only what has really been filled in is shown. */
function BusinessDetails() {
  const rows = [
    ["Business name", BUSINESS.legalName], ["Address", BUSINESS.address], ["GSTIN", BUSINESS.gstin],
    ["Customer care phone", BUSINESS.phone], ["Grievance Officer", BUSINESS.grievanceOfficer], ["Email", SUPPORT_EMAIL], ["Website", PRODUCT.domain],
  ].filter(([, value]) => value);
  return (
    <section aria-label="Our details" className="rounded-2xl border border-line bg-surface-2 p-4">
      <h2 className="text-lg font-bold">Our details</h2>
      <dl className="mt-2 space-y-2">
        {rows.map(([label, value]) => <div key={label} className="grid gap-x-4 sm:grid-cols-[12rem_1fr]"><dt className="text-muted">{label}</dt><dd className="break-words font-bold">{value}</dd></div>)}
      </dl>
    </section>
  );
}

export default function PolicyPage({ slug }) {
  const policy = POLICIES.find((p) => p.slug === slug);
  const { hash } = useLocation();

  useEffect(() => {
    document.title = `${policy.title} | ${PRODUCT.name}`;
    const tag = document.querySelector('meta[name="description"]');
    const before = tag?.getAttribute("content");
    tag?.setAttribute("content", policy.summary);
    return () => tag?.setAttribute("content", before);
  }, [policy]);
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView();
    else window.scrollTo(0, 0);
  }, [slug, hash]);

  return (
    <>
      <PageHero title={policy.title} text={policy.summary} Icon={FileText} crumbs={[[policy.title]]} />
      <div className="container-page grid items-start gap-6 py-6 lg:grid-cols-[15rem_minmax(0,1fr)]">
        <nav aria-label="Policies" className="min-w-0 print:hidden lg:sticky lg:top-24">
          <ul className="flex flex-wrap gap-2 lg:flex-col lg:gap-1">
            {POLICIES.map((p) => (
              <li key={p.slug}>
                <Link to={policyPath(p.slug)} aria-current={p.slug === slug ? "page" : undefined}
                  className={`flex min-h-11 items-center rounded-full px-4 py-2 text-sm font-bold lg:rounded-xl ${p.slug === slug ? "bg-primary text-on-primary" : "border border-line bg-surface hover:bg-grape-soft lg:border-0 lg:bg-transparent"}`}>{p.title}</Link>
              </li>
            ))}
          </ul>
        </nav>

        <article className="min-w-0 max-w-3xl space-y-5">
          <p className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted">
            <span>Last updated: {POLICY_UPDATED}</span>
            <button type="button" onClick={() => window.print()} className="link inline-flex min-h-11 items-center gap-1.5 print:hidden"><Printer size={18} aria-hidden="true" /> Print or save</button>
          </p>
          <section aria-label="In short" className="rounded-blob bg-mint-soft p-5">
            <h2 className="text-lg font-bold">In short</h2>
            <ul className="mt-2 space-y-2">
              {policy.highlights.map((h) => <li key={h} className="flex gap-2 font-bold"><CheckCircle size={22} weight="fill" className="shrink-0 text-success" aria-hidden="true" /><span className="min-w-0"><Words>{h}</Words></span></li>)}
            </ul>
          </section>
          {policy.live === "delivery" && <DeliveryToday />}
          {policy.business && <BusinessDetails />}

          <div className="card space-y-6 p-5 sm:p-8">
            <nav aria-label="On this page" className="print:hidden">
              <p className="text-sm font-bold text-muted">On this page</p>
              <ol className="mt-1 grid gap-x-6 sm:grid-cols-2">
                {policy.sections.map((s, i) => <li key={s.id}><Link to={{ hash: s.id }} className="link inline-block py-1 text-sm">{i + 1}. {s.title}</Link></li>)}
              </ol>
            </nav>
            {policy.sections.map((s, i) => <Section key={s.id} section={s} number={i + 1} />)}
          </div>

          <aside className="flex flex-wrap items-center justify-between gap-3 rounded-blob border-2 border-sun bg-sun-soft p-5 print:hidden">
            <div className="min-w-0"><p className="text-lg font-bold">Still need help?</p><p className="text-sm text-muted">Include your order ID so we can help faster.</p></div>
            <a href={`mailto:${SUPPORT_EMAIL}`} className="inline-flex min-h-12 max-w-full items-center gap-2 break-all rounded-full bg-primary px-5 font-bold text-on-primary"><EnvelopeSimple size={20} weight="fill" className="shrink-0" aria-hidden="true" /> {SUPPORT_EMAIL}</a>
          </aside>
        </article>
      </div>
    </>
  );
}
