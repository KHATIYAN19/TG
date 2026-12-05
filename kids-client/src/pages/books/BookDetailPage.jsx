import { useCallback, useEffect, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { trackViewContent } from "../../lib/metaPixel.js";
import { BookOpen, CheckCircle, Package, ShieldCheck, Warning } from "@phosphor-icons/react";

import { ageText, storeApi } from "../../api/store.js";
import Alert from "../../components/ui/Alert.jsx";
import Button from "../../components/ui/Button.jsx";
import Spinner from "../../components/ui/Spinner.jsx";
import AddToCart from "../../components/shop/AddToCart.jsx";
import DetailTabs, { CheckList, FactSheet } from "../../components/ui/DetailTabs.jsx";
import { Crumbs, EmptyState } from "../../components/ui/PageHero.jsx";
import { bookTypeLabel, humanize } from "../../lib/text.js";
import ReviewsSection from "../../components/reviews/ReviewsSection.jsx";
import BundleOffers, { bundlesFor } from "../../components/store/BundleOffers.jsx";
import BuyBar from "../../components/store/BuyBar.jsx";
import Recommendations from "../../components/store/Recommendations.jsx";
import { RatingLine } from "../../components/store/Stars.jsx";
import { rupees } from "../../lib/money.js";
import BuyBox from "./BuyBox.jsx";
import MediaGallery from "./MediaGallery.jsx";
import Faq from "../../components/seo/Faq.jsx";
import { bookFaq } from "../../seo/faq.js";
import { bookSeo, notFoundSeo } from "../../seo/head.js";
import { useSeo } from "../../seo/useSeo.js";

const Tags = ({ label, items }) =>
  items.length ? (
    <div>
      <p className="mb-2 font-display font-semibold">{label}</p>
      <ul className="flex flex-wrap gap-2">{items.map((t) => <li key={t} className="rounded-full bg-grape-soft px-4 py-2 text-sm font-extrabold">{t}</li>)}</ul>
    </div>
  ) : null;

function Content({ book }) {
  const [rating, setRating] = useState(book.rating);
  // The chosen format lives in the address, so a link can open the printable one.
  const [params, setParams] = useSearchParams();
  const format = book.digital && (params.get("format") === "printable" || !book.physical) ? "printable" : "physical";
  const chooseFormat = (next) => setParams(next === "printable" ? { format: next } : {}, { replace: true });
  const p = book.physical;
  const sets = book.bundles || [];
  const best = bundlesFor(sets, format === "printable" ? "digital" : "physical")[0];
  const a = book.audience;
  useEffect(() => { trackViewContent({ id: book.slug, title: book.title, price: (book.physical?.pricePaise ?? book.digital?.pricePaise) / 100 }); }, [book.slug]); // eslint-disable-line react-hooks/exhaustive-deps
  const size = p?.dimensions ? `${p.dimensions.lengthMm} × ${p.dimensions.widthMm} × ${p.dimensions.heightMm} mm` : "";
  const list = (v) => v.join(", ");
  const date = book.publicationDate ? new Date(book.publicationDate).toLocaleDateString("en-IN", { dateStyle: "long", timeZone: "UTC" }) : "";
  const quick = [["Age", ageText(book).replace(/^Ages? /, "")], ["Pages", book.pageCount], ["Language", list(book.languages)]].filter(([, v]) => v);

  return (
    <>
      <Crumbs items={[["Books", "/books"], [book.title]]} />
      <div className="grid gap-6 lg:grid-cols-2 lg:gap-10">
        <div className="min-w-0 lg:sticky lg:top-24 lg:self-start">
          <MediaGallery images={book.images} videos={book.videos} />
        </div>

        <div className="min-w-0 space-y-5">
          <header>
            <p className="flex flex-wrap gap-2 text-xs font-extrabold uppercase tracking-wide">
              {book.badge && <span className="rounded-full bg-primary px-3 py-1.5 text-on-primary">{book.badge}</span>}
              <span className="rounded-full bg-grape-soft px-3 py-1.5">{bookTypeLabel(book.bookType)}</span>
            </p>
            <h1 className="mt-3 break-words text-3xl font-bold leading-tight sm:text-4xl">{book.title}</h1>
            {book.subtitle && <p className="mt-1 text-xl text-muted">{book.subtitle}</p>}
            {(book.authors.length > 0 || book.illustrators.length > 0) && (
              <p className="mt-2">
                {book.authors.length > 0 && <>By <strong>{list(book.authors)}</strong></>}
                {book.authors.length > 0 && book.illustrators.length > 0 && " · "}
                {book.illustrators.length > 0 && <>Pictures by <strong>{list(book.illustrators)}</strong></>}
              </p>
            )}
            {rating?.count > 0 && (
              <a href="#reviews" aria-label="See ratings and reviews" className="mt-2 block w-fit" onClick={(e) => { e.preventDefault(); document.getElementById("reviews")?.scrollIntoView(); }}>
                <RatingLine rating={rating} large />
              </a>
            )}
            {book.shortDescription && <p className="mt-3 text-lg text-muted">{book.shortDescription}</p>}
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

          <BuyBox book={book} format={format} onFormat={chooseFormat} />

          {best && (
            <a href="#book-bundles" onClick={(e) => { e.preventDefault(); document.getElementById("book-bundles")?.scrollIntoView(); }}
              className="flex items-center gap-3 rounded-2xl bg-sun-soft p-4 hover:underline">
              <Package size={28} weight="duotone" className="shrink-0 text-primary" aria-hidden="true" />
              <span className="min-w-0">
                <span className="block font-display font-semibold">Also in {sets.length === 1 ? "a bundle" : `${sets.length} bundles`}</span>
                <span className="block text-sm">{best.title}: {best.bookCount} books for {rupees(best.pricePaise)}{best.savingsPaise > 0 ? `, save ${rupees(best.savingsPaise)}` : ""}</span>
              </span>
            </a>
          )}
        </div>
      </div>

      <BundleOffers bundles={sets} format={format === "printable" ? "digital" : "physical"} current={book.slug} />

      <div className="mt-12">
        <DetailTabs tabs={[
          {
            id: "about", label: "About", content: (
              <div className="space-y-6">
                <p className="max-w-3xl whitespace-pre-line break-words text-lg leading-8">{book.description}</p>
                {book.highlights.length > 0 && <ul className="grid gap-3 sm:grid-cols-2">{book.highlights.map((h) => <li key={h} className="flex gap-2 rounded-2xl bg-mint-soft p-4 font-bold"><CheckCircle size={22} weight="fill" className="shrink-0 text-cta" aria-hidden="true" /> {h}</li>)}</ul>}
                <Tags label="Helps build" items={a.skills} />
                <Tags label="Themes" items={a.themes} />
                {/^https:\/\//.test(book.videoUrl) && <a href={book.videoUrl} target="_blank" rel="noopener noreferrer" className="link inline-block">Watch the video (new tab)</a>}
              </div>
            ),
          },
          book.tableOfContents.length > 0 && { id: "inside", label: "Inside", content: <CheckList items={book.tableOfContents} /> },
          {
            id: "details", label: "Details", content: <FactSheet rows={[
              ["Age", ageText(book)], ["Reading level", a.readingLevel !== "not_applicable" && humanize(a.readingLevel)], ["Grades", list(a.gradeLevels)],
              ["Reading time", a.readingTimeMinutes && `About ${a.readingTimeMinutes} minutes`],
              ["Categories", list(book.categories)], ["Language", list(book.languages)], ["Pages", book.pageCount], ["Translators", list(book.translators)],
              ["Publisher", [book.publisher, book.imprint].filter(Boolean).join(", ")], ["Edition", book.edition], ["Published", date],
              ["ISBN-13", book.isbn13], ["ISBN-10", book.isbn10], ["Binding", p && humanize(p.binding)], ["Paper", p?.paperType],
              ["Printing", p && (p.isColorPrint ? "Colour" : "Black and white")], ["Size", size], ["Weight", p?.weightGrams && `${p.weightGrams} g`],
              ["Country of origin", book.countryOfOrigin], ["Printer / packer", book.manufacturer],
            ]} />,
          },
          (book.safety.warnings || book.safety.hasSmallParts || book.safety.contentNotes) && {
            id: "safety", label: "For parents", content: (
              <div className="max-w-3xl space-y-3">
                {book.safety.hasSmallParts && <p className="flex gap-3 rounded-2xl bg-danger-soft p-4 font-extrabold text-danger"><Warning size={24} weight="fill" className="shrink-0" aria-hidden="true" /> Contains small parts. Choking hazard.</p>}
                {book.safety.warnings && <p className="flex gap-3 rounded-2xl bg-sun-soft p-4"><Warning size={24} weight="duotone" className="shrink-0" aria-hidden="true" /> {book.safety.warnings}</p>}
                {book.safety.contentNotes && <p className="flex gap-3 rounded-2xl bg-mint-soft p-4"><ShieldCheck size={24} weight="duotone" className="shrink-0" aria-hidden="true" /> {book.safety.contentNotes}</p>}
              </div>
            ),
          },
        ]} />
      </div>

      <section aria-label="Quick answers" className="mt-12 max-w-3xl">
        <h2 className="mb-4 text-2xl font-bold">Quick answers</h2>
        <Faq items={bookFaq(book)} />
      </section>

      <ReviewsSection slug={book.slug} rating={book.rating} showReviews={book.showReviews} reviewsShown={book.reviewsShown} onRating={setRating} />
      <Recommendations like={book.slug} format={format === "printable" ? "digital" : "physical"} className="mt-14" />

      {format === "printable" && book.digital.canBuy && (
        <BuyBar>
          <p className="min-w-0 leading-tight">
            <span className="block font-display text-2xl font-bold">{book.digital.isFree ? "Free" : rupees(book.digital.pricePaise)}</span>
            <span className="text-xs text-muted">Printable book</span>
          </p>
          <div className="flex-1"><AddToCart compact kind="printable" slug={book.slug} title={book.title} max={1} /></div>
        </BuyBar>
      )}
      {format === "physical" && book.physical?.canBuy && (
        <BuyBar>
          <p className="min-w-0 leading-tight">
            <span className="block font-display text-2xl font-bold">{rupees(book.physical.pricePaise)}</span>
            <span className="text-xs text-muted">Printed book</span>
          </p>
          <div className="flex-1"><AddToCart compact kind="book" slug={book.slug} title={book.title} max={book.physical.maxPerOrder} /></div>
        </BuyBar>
      )}
    </>
  );
}

export default function BookDetailPage() {
  const { slug } = useParams();
  const [state, setState] = useState({ loading: true });

  const load = useCallback(() => {
    let current = true;
    setState({ loading: true });
    storeApi.book(slug).then(
      (r) => current && setState({ book: r.book }),
      (error) => current && setState({ error })
    );
    return () => { current = false; };
  }, [slug]);

  useEffect(() => load(), [load]);

  const { book } = state;
  const shown = book && book.slug === slug.toLowerCase() ? book : null;
  useSeo(shown ? bookSeo(shown) : state.error?.status === 404 ? notFoundSeo() : null);

  return (
    <div className="container-page py-5">
      {state.loading && <Spinner full label="Loading the book" />}
      {state.error?.status === 404 && (
        <div className="py-10"><EmptyState Icon={BookOpen} title="We couldn't find that book" text="It may have been moved or is no longer on sale."><Button to="/books">Browse books</Button></EmptyState></div>
      )}
      {state.error && state.error.status !== 404 && (
        <div className="mx-auto max-w-md space-y-3 py-10">
          <Alert retryAfter={state.error.retryAfter}>{state.error.message}</Alert>
          <Button type="button" block onClick={load}>Try again</Button>
        </div>
      )}
      {/* Keyed so the chosen format and gallery position start fresh for each book. */}
      {book && book.slug === slug.toLowerCase() && <Content key={book.slug} book={book} />}
    </div>
  );
}
