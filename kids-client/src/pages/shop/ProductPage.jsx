import { useCallback, useEffect, useState } from "react";
import { trackViewContent } from "../../lib/metaPixel.js";
import { useParams } from "react-router-dom";
import { CheckCircle, Minus, Package, Plus, Warning, Info, PuzzlePiece, ListNumbers } from "@phosphor-icons/react";

import { ageText, storeApi } from "../../api/store.js";
import ReviewsSection from "../../components/reviews/ReviewsSection.jsx";
import AddToCart from "../../components/shop/AddToCart.jsx";
import ShopOffers from "../../components/shop/Offers.jsx";
import { CompactPolicies, itemPolicies } from "../../components/shop/Policies.jsx";
import ProductCard from "../../components/shop/ProductCard.jsx";
import BuyBar from "../../components/store/BuyBar.jsx";
import Price from "../../components/store/Price.jsx";
import { RatingLine } from "../../components/store/Stars.jsx";
import Alert from "../../components/ui/Alert.jsx";
import Button from "../../components/ui/Button.jsx";
import DetailTabs, { CheckList, FactSheet } from "../../components/ui/DetailTabs.jsx";
import { Crumbs, EmptyState, SectionHeading } from "../../components/ui/PageHero.jsx";
import Spinner from "../../components/ui/Spinner.jsx";
import { useInCart } from "../../lib/cart.js";
import { rupees } from "../../lib/money.js";
import { humanize } from "../../lib/text.js";
import { KINDS } from "../home/content.js";
import MediaGallery from "../books/MediaGallery.jsx";
import Faq from "../../components/seo/Faq.jsx";
import { productFaq } from "../../seo/faq.js";
import { notFoundSeo, productSeo } from "../../seo/head.js";
import { useSeo } from "../../seo/useSeo.js";

const STOCK = {
  in_stock: ["In stock", "bg-mint-soft text-success"],
  few_left: ["Only a few left", "bg-sun-soft"],
  backorder: ["Available on backorder", "bg-sky-soft"],
  out_of_stock: ["Sold out", "bg-danger-soft text-danger"],
};

function BuyPanel({ product }) {
  const [quantity, setQuantity] = useState(1);
  const inCart = useInCart("product", product.slug);
  const max = product.maxPerOrder;
  const step = "grid h-11 w-11 place-items-center rounded-full bg-grape-soft text-primary disabled:opacity-40";
  const [stockText, stockTone] = STOCK[product.availability];

  return (
    <section aria-label="Price" className="card space-y-4 p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Price value={product} large />
          <p className="mt-1 text-sm text-muted">Inclusive of all taxes{product.mrpPaise > product.pricePaise && <> · you save <strong className="text-success">{rupees(product.mrpPaise - product.pricePaise)}</strong></>}</p>
        </div>
        <p className={`rounded-full px-4 py-1.5 text-sm font-extrabold ${stockTone}`}>{stockText}</p>
      </div>
      {product.canBuy ? (
        <div className="flex flex-wrap items-start gap-3">
          {!inCart && max > 1 && (
            <div role="group" aria-label="Quantity" className="flex h-14 items-center gap-1 rounded-full border border-line px-2">
              <button type="button" className={step} aria-label="One less" disabled={quantity <= 1} onClick={() => setQuantity((q) => q - 1)}><Minus size={18} weight="bold" aria-hidden="true" /></button>
              <output aria-live="polite" className="w-8 text-center font-display text-xl font-bold">{quantity}</output>
              <button type="button" className={step} aria-label="One more" disabled={quantity >= max} onClick={() => setQuantity((q) => q + 1)}><Plus size={18} weight="bold" aria-hidden="true" /></button>
            </div>
          )}
          <div className="min-w-52 flex-1">
            <AddToCart kind="product" slug={product.slug} title={product.title} quantity={quantity} max={max} size="lg" showCartLink />
          </div>
        </div>
      ) : (
        <Button type="button" variant="outline" size="lg" block disabled>{product.availability === "out_of_stock" ? "Sold out" : "Ordering opens soon"}</Button>
      )}
    </section>
  );
}

/* The few things a parent looks for first, right under the price: what comes in the box, how it is played, age and safety. All from the product's own data. */
function Essentials({ product, age }) {
  const steps = (product.howToUse || "").split("\n").map((l) => l.replace(/^\s*\d+[.)]\s*/, "").trim()).filter(Boolean);
  const { hasSmallParts, warnings } = product.safety;
  const block = "rounded-2xl p-4";
  if (!product.boxContents.length && !steps.length && !age && !hasSmallParts && !warnings) return null;
  return (
    <section aria-label="At a glance" className="grid gap-3 sm:grid-cols-2">
      {product.boxContents.length > 0 && (
        <div className={`${block} bg-sky-soft sm:col-span-2`}>
          <h2 className="flex items-center gap-2 font-display text-base font-semibold"><Package size={22} weight="duotone" className="text-primary" aria-hidden="true" /> What's in the box</h2>
          <ul className="mt-2 flex flex-wrap gap-2">{product.boxContents.map((item) => <li key={item} className="rounded-full bg-surface px-3 py-1.5 text-sm font-bold shadow-card">{item}</li>)}</ul>
        </div>
      )}
      {steps.length > 0 && (
        <div className={`${block} bg-mint-soft`}>
          <h2 className="flex items-center gap-2 font-display text-base font-semibold"><ListNumbers size={22} weight="duotone" className="text-primary" aria-hidden="true" /> How to play</h2>
          <ol className="mt-2 space-y-1 text-sm">{steps.slice(0, 3).map((s, i) => <li key={s} className="flex gap-2"><span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-surface text-xs font-extrabold">{i + 1}</span><span>{s}</span></li>)}</ol>
          {steps.length > 3 && <a href="#details-tabs" onClick={(e) => { e.preventDefault(); document.getElementById("details-tabs")?.scrollIntoView(); }} className="mt-1 inline-flex min-h-11 items-center text-sm font-extrabold text-primary hover:underline">All {steps.length} steps</a>}
        </div>
      )}
      {(age || hasSmallParts || warnings) && (
        <div className={`${block} ${hasSmallParts ? "bg-coral-soft" : "bg-sun-soft"}`}>
          <h2 className="flex items-center gap-2 font-display text-base font-semibold"><Warning size={22} weight="duotone" className="text-primary" aria-hidden="true" /> Age and safety</h2>
          <ul className="mt-2 space-y-1 text-sm">
            {age && <li className="font-extrabold">{age}</li>}
            {hasSmallParts && <li className="font-extrabold text-danger">Contains small parts. Choking hazard.</li>}
            {warnings && <li>{warnings}</li>}
          </ul>
        </div>
      )}
    </section>
  );
}

function Content({ product, related, info }) {
  const [rating, setRating] = useState(product.rating);
  useEffect(() => { trackViewContent({ id: product.slug, title: product.title, price: product.pricePaise / 100 }); }, [product.slug]); // eslint-disable-line react-hooks/exhaustive-deps
  const a = product.audience;
  const d = product.dimensions;
  const players = a.playersMin && (a.playersMax && a.playersMax !== a.playersMin ? `${a.playersMin}–${a.playersMax}` : String(a.playersMin));
  const quick = [["Age", ageText(product).replace(/^Ages? /, "")], ["Players", players], ["Play time", a.playTimeMinutes && `${a.playTimeMinutes} min`]].filter(([, v]) => v);

  return (
    <>
      <Crumbs items={[["Toys & games", "/shop"], [KINDS[product.productType]?.label || humanize(product.productType), `/shop?type=${product.productType}`], [product.title]]} />
      <div className="grid gap-6 lg:grid-cols-2 lg:gap-10">
        <div className="min-w-0 lg:sticky lg:top-24 lg:self-start">
          <MediaGallery images={product.images} videos={product.videos} />
          {/* Pictures that are not photographs say so, clearly, next to the gallery. */}
          {product.images.length > 0 && !product.images.some((i) => i.photo) && (
            <p role="note" className="mt-3 flex items-start gap-2 rounded-2xl bg-sun-soft px-4 py-3 text-sm font-extrabold"><Info size={20} weight="fill" className="mt-0.5 shrink-0 text-primary" aria-hidden="true" /> These pictures are illustrations. The actual product may differ.</p>
          )}
        </div>
        <div className="min-w-0 space-y-5">
          <header>
            <p className="flex flex-wrap gap-2 text-xs font-extrabold uppercase tracking-wide">
              {product.badge && <span className="rounded-full bg-primary px-3 py-1.5 text-on-primary">{product.badge}</span>}
              {product.brand && <span className="rounded-full bg-grape-soft px-3 py-1.5">{product.brand}</span>}
            </p>
            <h1 className="mt-3 break-words text-3xl font-bold leading-tight sm:text-4xl">{product.title}</h1>
            {rating?.count > 0 && <a href="#reviews" className="mt-2 block w-fit" onClick={(e) => { e.preventDefault(); document.getElementById("reviews")?.scrollIntoView(); }}><RatingLine rating={rating} large /></a>}
            {product.shortDescription && <p className="mt-3 text-lg text-muted">{product.shortDescription}</p>}
          </header>

          {quick.length > 0 && (
            <dl className="flex flex-wrap gap-3">
              {quick.map(([label, v]) => (
                <div key={label} className="min-w-28 flex-1 rounded-2xl bg-sky-soft px-4 py-3 text-center">
                  <dt className="text-xs font-extrabold uppercase tracking-wide text-muted">{label}</dt>
                  <dd className="font-display text-xl font-bold">{v}</dd>
                </div>
              ))}
            </dl>
          )}

          <BuyPanel product={product} />
          <Essentials product={product} age={ageText(product)} />
          {info && <ShopOffers info={info} compact />}
          <CompactPolicies items={itemPolicies({
            cancellable: product.cancellation.allowed, feeRule: product.cancellation.feeRule, returnPolicy: product.returnPolicy,
            deliveryText: product.freeShipping ? "Ships free when everything in your cart ships free." : info?.delivery.freeAbovePaise > 0 ? `Free on cart orders above ${rupees(info.delivery.freeAbovePaise)}.` : undefined,
          })} />
        </div>
      </div>

      <div id="details-tabs" className="mt-12 scroll-mt-24">
        <DetailTabs tabs={[
          {
            id: "about", label: "About", content: (
              <div className="space-y-6">
                <p className="max-w-3xl whitespace-pre-line break-words text-lg leading-8">{product.description}</p>
                {product.highlights.length > 0 && <ul className="grid gap-3 sm:grid-cols-3">{product.highlights.map((h) => <li key={h} className="flex gap-2 rounded-2xl bg-mint-soft p-4 font-bold"><CheckCircle size={22} weight="fill" className="shrink-0 text-cta" aria-hidden="true" /> {h}</li>)}</ul>}
                {a.skills.length > 0 && <div><p className="mb-2 font-display font-semibold">Helps build</p><ul className="flex flex-wrap gap-2">{a.skills.map((s) => <li key={s} className="rounded-full bg-grape-soft px-4 py-2 text-sm font-extrabold">{s}</li>)}</ul></div>}
                {/^https:\/\//.test(product.videoUrl) && <a href={product.videoUrl} target="_blank" rel="noopener noreferrer" className="link inline-block">Watch the video (new tab)</a>}
              </div>
            ),
          },
          product.boxContents.length > 0 && { id: "box", label: "In the box", content: <CheckList items={product.boxContents} /> },
          product.howToUse && { id: "how", label: "How to play", content: <p className="max-w-3xl whitespace-pre-line break-words text-lg leading-8">{product.howToUse}</p> },
          {
            id: "details", label: "Details", content: <FactSheet rows={[
              ["Age", ageText(product)], ["Players", players], ["Play time", a.playTimeMinutes && `About ${a.playTimeMinutes} minutes`], ["Material", product.material],
              ...product.specifications.map((s) => [s.name, s.value]),
              ["Size", d?.lengthMm && `${d.lengthMm} × ${d.widthMm} × ${d.heightMm} mm`], ["Weight", product.weightGrams && `${product.weightGrams} g`],
              ["Batteries", product.safety.batteryRequired && "Needed"], ["Certifications", product.safety.certifications.join(", ")],
              ["Country of origin", product.countryOfOrigin], ["Maker / packer", product.manufacturer],
            ]} />,
          },
          (product.safety.warnings || product.safety.hasSmallParts) && {
            id: "safety", label: "Safety", content: (
              <div className="max-w-3xl space-y-3">
                {product.safety.hasSmallParts && <p className="flex gap-3 rounded-2xl bg-danger-soft p-4 font-extrabold text-danger"><Warning size={24} weight="fill" className="shrink-0" aria-hidden="true" /> Contains small parts. Choking hazard.</p>}
                {product.safety.warnings && <p className="flex gap-3 rounded-2xl bg-sun-soft p-4"><Warning size={24} weight="duotone" className="shrink-0" aria-hidden="true" /> {product.safety.warnings}</p>}
              </div>
            ),
          },
        ]} />
      </div>

      <section aria-label="Quick answers" className="mt-12 max-w-3xl">
        <h2 className="mb-4 text-2xl font-bold">Quick answers</h2>
        <Faq items={productFaq(product)} />
      </section>

      <ReviewsSection kind="product" slug={product.slug} rating={product.rating} showReviews={product.showReviews} reviewsShown={product.reviewsShown} onRating={setRating} />

      {related.length > 0 && (
        <section className="mt-14">
          <SectionHeading eyebrow="Keep playing" title="You may also like" action="All toys & games" to="/shop" />
          <ul className="tile-grid tile-row">{related.map((p) => <ProductCard key={p.slug} product={p} />)}</ul>
        </section>
      )}

      {product.canBuy && (
        <BuyBar>
          <p className="min-w-0 leading-tight"><span className="block font-display text-2xl font-bold">{rupees(product.pricePaise)}</span><span className="text-xs text-muted">Incl. taxes</span></p>
          <div className="flex-1"><AddToCart compact kind="product" slug={product.slug} title={product.title} max={product.maxPerOrder} /></div>
        </BuyBar>
      )}
    </>
  );
}

export default function ProductPage() {
  const { slug } = useParams();
  const [state, setState] = useState({ loading: true });
  const [info, setInfo] = useState(null);

  const load = useCallback(() => {
    let current = true;
    setState({ loading: true });
    storeApi.product(slug).then(
      (r) => current && setState({ product: r.product, related: r.related }),
      (error) => current && setState({ error })
    );
    return () => { current = false; };
  }, [slug]);

  useEffect(() => load(), [load]);
  useEffect(() => { storeApi.shop().then(setInfo, () => {}); }, []);
  const { product } = state;
  useSeo(product && product.slug === slug.toLowerCase() ? productSeo(product) : state.error?.status === 404 ? notFoundSeo() : null);

  return (
    <div className="container-page py-5">
      {state.loading && <Spinner full label="Loading" />}
      {state.error?.status === 404 && (
        <div className="py-10"><EmptyState Icon={Package} title="We couldn't find that item" text="It may have been moved or is no longer on sale."><Button to="/shop">See what's in the shop</Button></EmptyState></div>
      )}
      {state.error && state.error.status !== 404 && (
        <div className="mx-auto max-w-md space-y-3 py-10">
          <Alert retryAfter={state.error.retryAfter}>{state.error.message}</Alert>
          <Button type="button" block onClick={load}>Try again</Button>
        </div>
      )}
      {product && product.slug === slug.toLowerCase() && <Content key={product.slug} product={product} related={state.related} info={info} />}
    </div>
  );
}
