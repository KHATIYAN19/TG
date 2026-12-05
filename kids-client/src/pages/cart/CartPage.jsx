import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import toast from "react-hot-toast";
import { ArrowRight, LockSimple, Minus, Package, Plus, ShoppingBag, Trash } from "@phosphor-icons/react";

import { CartOffers, CartTotals, CouponProgress, DeliveryProgress } from "../../components/shop/CartSummary.jsx";
import { cartPolicies, PolicyGrid } from "../../components/shop/Policies.jsx";
import Alert from "../../components/ui/Alert.jsx";
import Button from "../../components/ui/Button.jsx";
import { EmptyState, SectionHeading } from "../../components/ui/PageHero.jsx";
import Spinner from "../../components/ui/Spinner.jsx";
import { SHIP_LINE } from "../../config/delivery.js";
import { PRODUCT } from "../../config/product.js";
import { useCartQuote } from "../../hooks/useCartQuote.js";
import { cart, useCart, useCartCount } from "../../lib/cart.js";
import { rupees } from "../../lib/money.js";
import { feeRuleText, returnPolicyLine } from "../../lib/policy.js";
import { PrintableTag } from "../../components/store/PrintableArt.jsx";

const Chip = ({ tone, children }) => <span className={`rounded-full px-3 py-1 text-xs font-extrabold ${tone}`}>{children}</span>;

function Line({ line, wanted }) {
  const name = line.title || line.slug;
  const step = "grid h-10 w-10 place-items-center text-primary enabled:hover:bg-grape-soft disabled:cursor-not-allowed disabled:opacity-35";
  const soldOut = line.maxQuantity === 0;
  const quantity = soldOut ? 0 : wanted?.quantity ?? line.quantity;
  const max = line.maxQuantity ?? Infinity;
  const note = useCart().notes[`${line.kind}:${line.slug}`];
  const offersReturn = line.returnPolicy?.returnDays > 0 || line.returnPolicy?.replacementDays > 0;
  const printable = line.kind === "printable";
  return (
    <li className={`card p-4 sm:p-5 ${printable ? "!border-primary/30" : ""}`}>
      <div className="flex gap-4">
        <Link to={line.path || "/cart"} tabIndex={-1} aria-hidden="true" className={`grid h-24 w-24 shrink-0 grid-cols-1 grid-rows-1 place-items-center overflow-hidden rounded-2xl sm:h-32 sm:w-32 ${printable ? "bg-gradient-to-br from-grape-soft to-sun-soft" : "bg-sky-soft"}`}>
          {line.cover?.url
            ? <img src={line.cover.variants?.[0]?.url || line.cover.url} alt="" className="h-full w-full object-contain p-1.5" />
            : <Package size={32} weight="duotone" className="text-primary" />}
        </Link>
        <div className="min-w-0 flex-1">
          {printable
            ? <PrintableTag />
            : <p className="text-xs font-extrabold uppercase tracking-wide text-muted">{line.kind === "book" ? "Printed book" : line.kind === "bundle" ? "Book bundle" : "Toy or game"}</p>}
          <h2 className="break-words text-lg font-semibold leading-snug">{line.path ? <Link to={line.path} className="hover:text-primary">{name}</Link> : name}</h2>
          {line.includes && <p className="text-sm text-muted">Includes {line.includes.join(", ")}</p>}
          {!line.problem && (
            <p className="mt-1 flex flex-wrap items-baseline gap-x-2">
              <span className="font-display text-xl font-bold">{rupees(line.totalPaise)}</span>
              {quantity > 1 && <span className="text-sm text-muted">{rupees(line.unitPricePaise)} each</span>}
            </p>
          )}
          {/* A quantity above the limit is lowered by itself, so only a line that can't be had at all shows a problem. */}
          {soldOut && line.problem && <p role="alert" className="mt-2 font-extrabold text-danger">{line.problem.message} Remove it to check out.</p>}
          {!soldOut && note && <p role="status" className="mt-2 rounded-xl bg-sun-soft px-3 py-2 text-sm font-extrabold">{note}</p>}
        </div>
      </div>

      {!line.problem && (
        <p className="mt-3 flex flex-wrap gap-2">
          <Chip tone="bg-sky-soft">{printable ? "Download right after paying" : SHIP_LINE}</Chip>
          {/* A printable book has one label below that says all of it. */}
          {!printable && (line.cancellable ? <Chip tone="bg-sun-soft">{feeRuleText(line.feeRule)}</Chip> : <Chip tone="bg-coral-soft">Not cancellable</Chip>)}
          <Chip tone={printable ? "bg-coral-soft" : offersReturn ? "bg-mint-soft" : "bg-surface-2"}>{printable ? "No cancel, return or refund" : returnPolicyLine(line.returnPolicy)}</Chip>
        </p>
      )}

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3">
        {printable ? <p className="text-sm font-bold text-muted">1 download copy</p> : <div role="group" aria-label={`Quantity of ${name}`} className="flex items-center overflow-hidden rounded-full border border-line">
          <button type="button" className={step} aria-label={`One less of ${name}`} disabled={quantity <= 1} onClick={() => cart.setQuantity(line, quantity - 1)}><Minus size={16} weight="bold" aria-hidden="true" /></button>
          <output aria-live="polite" className="w-10 text-center font-display text-lg font-bold">{quantity}</output>
          <button type="button" className={step} aria-label={`One more of ${name}`} disabled={soldOut || quantity >= max} onClick={() => cart.setQuantity(line, quantity + 1, line.maxQuantity)}><Plus size={16} weight="bold" aria-hidden="true" /></button>
        </div>}
        {!printable && !soldOut && quantity >= max && <p className="mr-auto text-xs font-extrabold text-muted">Maximum reached: {max}</p>}
        <button type="button" className="flex min-h-10 items-center gap-1.5 rounded-full px-3 text-sm font-extrabold text-danger hover:bg-danger-soft" aria-label={`Remove ${name}`} onClick={() => cart.remove(line)}><Trash size={18} aria-hidden="true" /> Remove</button>
      </div>
    </li>
  );
}

export default function CartPage() {
  const { quote, loading, error, reload, items, couponCode, checking, asked } = useCartQuote();
  const notice = useLocation().state?.notice; // why checkout sent the buyer back here
  const [code, setCode] = useState("");
  const count = useCartCount();
  useEffect(() => { document.title = `Your cart | ${PRODUCT.name}`; }, []);
  // A code the server turned down is taken off and the buyer is told, so it never sits in the summary or blocks checkout.
  const refused = Boolean(couponCode && quote?.couponError && asked === couponCode && !loading && !checking);
  useEffect(() => {
    if (!refused) return;
    toast.error(`Coupon ${couponCode}: ${quote.couponError} We removed it.`, { id: "coupon" });
    cart.dismissCoupon();
  }, [refused]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!items.length) {
    return (
      <div className="container-page py-12">
        <EmptyState Icon={ShoppingBag} title="Your cart is empty" text="Add toys, flash cards, printed or printable books and bundles, then pay once.">
          <Button to="/shop" variant="buy">Shop toys & games</Button>
          <Button to="/books" variant="outline">Shop books</Button>
        </EmptyState>
      </div>
    );
  }
  if (!quote) {
    return error
      ? <div className="container-page max-w-md space-y-3 py-10"><Alert retryAfter={error.retryAfter}>{error.message}</Alert><Button type="button" block onClick={reload}>Try again</Button></div>
      : <Spinner full label="Pricing your cart" />;
  }

  const wanted = (line) => items.find((i) => i.kind === line.kind && i.slug === line.slug);
  // A line just removed is already left out of the quote.
  const { lines } = quote;
  // A re-price doesn't hold the button: checkout asks again, and an order must match the server's total.
  const canCheckout = quote.ready && !error;

  return (
    <>
      <header className="border-b border-line bg-gradient-to-r from-mint-soft via-surface to-sky-soft">
        <div className="container-page flex items-center gap-2.5 py-2.5">
          <ShoppingBag size={24} weight="duotone" className="shrink-0 text-primary" aria-hidden="true" />
          <h1 className="text-xl font-bold leading-tight">Your cart</h1>
          <span className="ml-auto text-sm font-bold text-muted">{count} item{count === 1 ? "" : "s"}</span>
        </div>
      </header>
      <div className="container-page py-5">
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_24rem]">
          <div className="min-w-0 space-y-4">
            <DeliveryProgress quote={quote} />
            <CouponProgress quote={quote} busy={loading} checking={checking} />
            <ul className="space-y-4">{lines.map((l) => <Line key={`${l.kind}:${l.slug}`} line={l} wanted={wanted(l)} />)}</ul>
            <Button to="/shop" variant="ghost" size="sm">+ Add more items</Button>
            <div className="pt-4"><CartOffers quote={quote} busy={loading} checking={checking} /></div>
          </div>

          <aside className="card space-y-4 p-5 lg:sticky lg:top-24">
            <h2 className="text-xl font-semibold">Order summary</h2>
            <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (code.trim()) { cart.setCoupon(code.trim().toUpperCase()); setCode(""); } }}>
              <input className="field min-w-0 flex-1 uppercase placeholder:normal-case" aria-label="Coupon code" placeholder="Coupon code" maxLength={30} autoCapitalize="characters" autoComplete="off" value={checking || code} readOnly={Boolean(checking)} onChange={(e) => setCode(e.target.value.replace(/\s/g, ""))} />
              <Button variant="outline" className="!px-5" busy={Boolean(checking)} disabled={!code.trim() || loading}>{checking ? "Checking" : "Apply"}</Button>
            </form>
            {checking && (
              <div role="status" className="space-y-1.5">
                <p className="text-sm font-bold text-primary">Checking {checking}…</p>
                <div aria-hidden="true" className="h-1.5 overflow-hidden rounded-full bg-grape-soft"><div className="h-full w-1/3 animate-slide rounded-full bg-primary" /></div>
              </div>
            )}
            {couponCode && quote.couponError && !loading && !checking && (
              <p role="alert" className="text-sm font-bold text-danger">{couponCode}: {quote.couponError} <button type="button" className="underline" onClick={() => cart.dismissCoupon()}>Remove</button></p>
            )}
            {!checking && quote.couponCode && !quote.offers.some((o) => o.code === quote.couponCode) && (
              <p role="status" className="text-sm font-bold text-success">{quote.couponCode} applied. <button type="button" className="underline" onClick={() => cart.setCoupon("")}>Remove</button></p>
            )}
            <CartTotals quote={quote} />
            {error && <Alert retryAfter={error.retryAfter}>{error.message}</Alert>}
            {notice && <p role="alert" className="text-sm font-bold text-danger">{notice}</p>}
            {quote.blocked && !loading && <p className="text-sm font-bold text-danger">{quote.blocked}</p>}
            {!canCheckout && !quote.blocked && !loading && !error && <p role="alert" className="text-sm font-bold text-danger">Checkout is not available yet. Please check the items above.</p>}
            {canCheckout
              ? <Button to="/cart/checkout" variant="buy" size="lg" block>Checkout <ArrowRight size={20} weight="bold" aria-hidden="true" /></Button>
              : <Button type="button" variant="buy" size="lg" block disabled busy={loading}>Checkout</Button>}
            <p className="flex items-center justify-center gap-1.5 text-sm text-muted"><LockSimple size={16} weight="fill" aria-hidden="true" /> Secure payment. {quote.printableOnly ? "No address needed." : "Address comes after."}</p>
          </aside>
        </div>

        {/* These are rules for parcels. A printable book shows its own rule on its line. */}
        {!quote.printableOnly && <section className="mt-14">
          <SectionHeading eyebrow="Good to know" title="Cancellations, returns and offers" text="These rules are saved with your order, so they stay the same for it." />
          <PolicyGrid items={cartPolicies(quote.cancellation, quote.returnsEnabled)} columns="sm:grid-cols-2 xl:grid-cols-3" />
        </section>}
      </div>

      {/* On phones and tablets the total and pay button stay in view, just above the bottom menu. */}
      <div role="region" aria-label="Total and pay" className="sticky bottom-[calc(4rem+1px+env(safe-area-inset-bottom))] z-20 border-t-2 border-sun bg-surface shadow-soft md:bottom-0 lg:hidden">
        <div className="container-page py-1.5">
          {quote.blocked && !loading && <p className="mb-1 text-xs font-bold text-danger">{quote.blocked}</p>}
          <div className="flex items-center justify-between gap-3">
            <p className="leading-tight">
              <span className="block text-[0.65rem] font-extrabold uppercase tracking-wide text-muted">To pay</span>
              <span className="font-display text-lg font-bold">{rupees(quote.totalPaise)}</span>
            </p>
            {canCheckout
              ? <Button to="/cart/checkout" variant="buy" className="!min-h-11">{quote.totalPaise ? "Proceed to pay" : "Checkout"} <ArrowRight size={20} weight="bold" aria-hidden="true" /></Button>
              : <Button type="button" variant="buy" className="!min-h-11" disabled busy={loading}>{quote.totalPaise ? "Proceed to pay" : "Checkout"}</Button>}
          </div>
        </div>
      </div>
    </>
  );
}
