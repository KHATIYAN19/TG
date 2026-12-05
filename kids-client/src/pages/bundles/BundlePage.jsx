import { useCallback, useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { CheckCircle, Package } from "@phosphor-icons/react";

import { storeApi } from "../../api/store.js";
import { itemPolicies, PolicyGrid, printablePolicies } from "../../components/shop/Policies.jsx";
import BookTile from "../../components/store/BookTile.jsx";
import { BuyBundle } from "../../components/store/BundleAction.jsx";
import BuyBar from "../../components/store/BuyBar.jsx";
import Recommendations from "../../components/store/Recommendations.jsx";
import SmartImage from "../../components/store/SmartImage.jsx";
import Alert from "../../components/ui/Alert.jsx";
import Button from "../../components/ui/Button.jsx";
import { Crumbs, EmptyState, SectionHeading } from "../../components/ui/PageHero.jsx";
import Spinner from "../../components/ui/Spinner.jsx";
import { rupees } from "../../lib/money.js";
import { bundleSeo, notFoundSeo } from "../../seo/head.js";
import { useSeo } from "../../seo/useSeo.js";

import { trackViewContent } from "../../lib/metaPixel.js";

function Content({ bundle }) {
  useEffect(() => { trackViewContent({ id: bundle.slug, title: bundle.title, price: bundle.pricePaise / 100 }); }, [bundle.slug]); // eslint-disable-line react-hooks/exhaustive-deps
  const printable = bundle.format === "digital";
  const kind = printable ? "digital" : "physical";
  const own = bundle.books.filter((b) => b.soldAlone && b[kind]);
  const only = bundle.books.filter((b) => !own.includes(b));

  return (
    <>
      <Crumbs items={[["Books", "/books"], ["Bundles", "/books?format=bundles"], [bundle.title]]} />
      <div className="grid gap-6 lg:grid-cols-2 lg:gap-10">
        <div className="grid aspect-square grid-cols-1 grid-rows-1 place-items-center overflow-hidden rounded-[2rem] bg-sun-soft lg:sticky lg:top-24 lg:self-start">
          {bundle.cover
            ? <SmartImage image={bundle.cover} eager sizes="(max-width: 1024px) 100vw, 600px" className="h-full w-full object-contain p-4" />
            : <Package size={96} weight="duotone" className="text-primary" aria-hidden="true" />}
        </div>
        <div className="min-w-0 space-y-5">
          <header>
            <p className="flex flex-wrap gap-2 text-xs font-extrabold uppercase tracking-wide">
              <span className="rounded-full bg-primary px-3 py-1.5 text-on-primary">{bundle.bookCount} {printable ? "printable" : "printed"} books</span>
              {bundle.badge && <span className="rounded-full bg-sun px-3 py-1.5 text-on-accent">{bundle.badge}</span>}
            </p>
            <h1 className="mt-3 break-words text-3xl font-bold leading-tight sm:text-4xl">{bundle.title}</h1>
            {bundle.subtitle && <p className="mt-1 text-xl text-muted">{bundle.subtitle}</p>}
          </header>

          <section aria-label="Bundle price" className="card space-y-4 p-5 sm:p-6">
            <div>
              <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="font-display text-4xl font-bold">{rupees(bundle.pricePaise)}</span>
                {bundle.savingsPaise > 0 && <s className="text-xl text-muted">{rupees(bundle.separatePaise)}</s>}
                {bundle.discountPercent > 0 && <span className="rounded-full bg-sale px-3 py-1 text-sm font-extrabold text-on-cta">{bundle.discountPercent}% off</span>}
              </p>
              {bundle.savingsPaise > 0 && <p className="font-extrabold text-success">You save {rupees(bundle.savingsPaise)} compared with buying one by one</p>}
            </div>
            <ul className="space-y-2">
              {bundle.items.map((item, i) => (
                <li key={`${item.title}-${i}`} className="flex items-center gap-3 font-bold">
                  <span className="grid h-14 w-11 shrink-0 place-items-center overflow-hidden rounded-lg border border-line bg-surface-2">
                    {item.page || item.cover ? <img src={(item.page || item.cover).url} srcSet={(item.page || item.cover).srcset || undefined} sizes="44px" alt="" className="h-full w-full object-cover" /> : <CheckCircle size={22} weight="fill" className="text-cta" aria-hidden="true" />}
                  </span>
                  <span className="min-w-0 break-words">{item.title}</span>
                </li>
              ))}
            </ul>
            <BuyBundle bundle={bundle} size="lg" />
            <p className="text-center text-sm text-muted">{printable ? "No account needed. Download every book right after paying." : "The set is cancelled, returned or replaced as a whole."}</p>
          </section>

          <PolicyGrid label={printable ? "Downloading, cancelling and refunds" : "Delivery, cancellation and returns"} items={printable
            ? printablePolicies({ accessDays: bundle.accessDays, maxDownloads: bundle.maxDownloads, returnPolicy: null })
            : itemPolicies({
              cancellable: bundle.cancellable, feeRule: bundle.feeRule, returnPolicy: bundle.returnPolicy,
              deliveryText: bundle.freeShipping ? "Ships free when everything in your cart ships free." : "Delivery follows the cart's rule.",
            })} />
        </div>
      </div>

      {(bundle.description || bundle.highlights.length > 0) && (
        <section className="card mt-12 space-y-4 p-5 sm:p-8">
          <h2 className="text-2xl font-bold">About this bundle</h2>
          {bundle.description && <p className="max-w-3xl whitespace-pre-line break-words text-lg leading-8">{bundle.description}</p>}
          {bundle.highlights.length > 0 && <ul className="grid gap-3 sm:grid-cols-2">{bundle.highlights.map((h) => <li key={h} className="rounded-2xl bg-mint-soft p-4 font-bold">{h}</li>)}</ul>}
        </section>
      )}

      <section className="mt-14">
        <SectionHeading eyebrow="Inside" title="The books in this bundle" text="Each one also has its own price if you'd rather buy it alone." />
        {own.length > 0 && <ul className="tile-grid">{own.map((b) => <BookTile key={b.slug} book={b} format={kind} />)}</ul>}
        {only.length > 0 && <p className="mt-4 rounded-2xl bg-sun-soft p-4 font-bold">Only in this bundle: {only.map((b) => b.title).join(", ")}</p>}
      </section>

      <Recommendations like={bundle.books.map((b) => b.slug).join(",")} format={kind} className="mt-14" />

      {bundle.canBuy && (
        <BuyBar>
          <p className="min-w-0 leading-tight"><span className="block font-display text-2xl font-bold">{rupees(bundle.pricePaise)}</span><span className="text-xs text-muted">{bundle.bookCount} books</span></p>
          <div className="flex-1"><BuyBundle bundle={bundle} size="md" compact /></div>
        </BuyBar>
      )}
    </>
  );
}

export default function BundlePage() {
  const { slug } = useParams();
  const [state, setState] = useState({ loading: true });

  const load = useCallback(() => {
    let current = true;
    setState({ loading: true });
    storeApi.bundle(slug).then((r) => current && setState({ bundle: r.bundle }), (error) => current && setState({ error }));
    return () => { current = false; };
  }, [slug]);
  useEffect(() => load(), [load]);
  useSeo(state.bundle?.slug === slug.toLowerCase() ? bundleSeo(state.bundle) : state.error?.status === 404 ? notFoundSeo() : null);

  return (
    <div className="container-page py-5">
      {state.loading && <Spinner full label="Loading the bundle" />}
      {state.error?.status === 404 && (
        <div className="py-10"><EmptyState Icon={Package} title="This bundle isn't available" text="The offer may have ended."><Button to="/books">Browse books</Button></EmptyState></div>
      )}
      {state.error && state.error.status !== 404 && (
        <div className="mx-auto max-w-md space-y-3 py-10">
          <Alert retryAfter={state.error.retryAfter}>{state.error.message}</Alert>
          <Button type="button" block onClick={load}>Try again</Button>
        </div>
      )}
      {state.bundle && <Content key={state.bundle.slug} bundle={state.bundle} />}
    </div>
  );
}
