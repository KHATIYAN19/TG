import { BookOpen, CheckCircle, FilePdf, FileText, LockSimple, Printer } from "@phosphor-icons/react";

import AddToCart from "../../components/shop/AddToCart.jsx";
import { itemPolicies, PolicyGrid, printablePolicies } from "../../components/shop/Policies.jsx";
import Price from "../../components/store/Price.jsx";
import PrintableArt from "../../components/store/PrintableArt.jsx";
import Button, { BUTTON_COLORS } from "../../components/ui/Button.jsx";
import { checkoutPath } from "../../lib/orderKeys.js";
import { rupees } from "../../lib/money.js";
import BuyPhysical from "./BuyPhysical.jsx";

const STOCK = {
  in_stock: ["In stock", "bg-mint-soft text-success"],
  few_left: ["Only a few left", "bg-sun-soft"],
  backorder: ["Available on backorder", "bg-sky-soft"],
  out_of_stock: ["Sold out", "bg-danger-soft text-danger"],
};

/* The two ways to have this book, side by side. Shown only when both are sold. */
function Choice({ value, onChange, book }) {
  const options = [
    ["physical", BookOpen, "Printed book", "Delivered to your door", book.physical],
    ["printable", Printer, "Printable book", "Download and print", book.digital],
  ];
  return (
    <div role="radiogroup" aria-label="Choose a format" className="grid grid-cols-2 gap-3">
      {options.map(([id, Icon, label, hint, data]) => {
        const on = value === id;
        return (
          <button key={id} type="button" role="radio" aria-checked={on} onClick={() => onChange(id)}
            className={`relative flex flex-col items-start gap-1 rounded-3xl border-2 p-4 text-left transition ${on ? "border-primary bg-grape-soft shadow-card" : "border-line bg-surface hover:border-primary/40"}`}>
            {on && <CheckCircle size={22} weight="fill" className="absolute right-3 top-3 text-primary" aria-hidden="true" />}
            <span className={`grid h-11 w-11 place-items-center rounded-2xl ${on ? "bg-primary text-on-primary" : "bg-surface-2 text-primary"}`}><Icon size={24} weight="duotone" aria-hidden="true" /></span>
            <span className="mt-1 font-display text-base font-semibold leading-tight">{label}</span>
            <span className="text-xs text-muted">{hint}</span>
            <span className="font-display text-xl font-bold">{data.isFree ? "Free" : rupees(data.pricePaise)}</span>
          </button>
        );
      })}
    </div>
  );
}

function Printable({ book, sample }) {
  const data = book.digital;
  const facts = [data.includes.join(", "), `${data.fileCount} file${data.fileCount === 1 ? "" : "s"}`, "A4 friendly at home or at a print shop"].filter(Boolean);
  return (
    <>
      <section aria-label="Price" className="overflow-hidden rounded-3xl border-2 border-primary/20 bg-surface shadow-card">
        <div className="flex items-center gap-5 bg-gradient-to-br from-grape-soft via-sun-soft to-mint-soft p-5 sm:p-6">
          <PrintableArt image={book.cover} className="w-24 shrink-0 sm:w-28" />
          <div className="min-w-0">
            <p className="flex items-center gap-1.5 font-display text-lg font-semibold"><FilePdf size={22} weight="duotone" className="text-primary" aria-hidden="true" /> Printable book</p>
            <Price value={data} large />
            {!data.isFree && <p className="mt-1 text-sm text-muted">Inclusive of all taxes</p>}
          </div>
        </div>
        <div className="space-y-4 p-5 sm:p-6">
          <ul className="flex flex-wrap gap-2">
            {facts.map((f) => <li key={f} className="rounded-full bg-sky-soft px-3 py-1.5 text-sm font-extrabold">{f}</li>)}
          </ul>
          {data.canBuy ? (
            <div className="space-y-2">
              <Button to={checkoutPath("book", book.slug)} variant="buy" size="lg" block><LockSimple size={20} weight="fill" aria-hidden="true" /> {data.isFree ? "Get it free" : "Buy now"}</Button>
              <AddToCart kind="printable" slug={book.slug} title={book.title} max={1} size="lg" showCartLink />
              <p className="text-center text-sm text-muted">No account needed. Download right after paying.</p>
            </div>
          ) : <Button type="button" variant="outline" size="lg" block disabled>Printable copies: ordering opens soon</Button>}
          {sample}
        </div>
      </section>
      <PolicyGrid label="Downloading, cancelling and refunds" items={printablePolicies(data)} />
    </>
  );
}

/* Price, buying buttons and rules for whichever format is chosen. */
export default function BuyBox({ book, format, onFormat }) {
  const data = book.physical;
  const sample = book.previewUrl && (
    <a href={book.previewUrl} target="_blank" rel="noopener noreferrer" className={`flex min-h-12 items-center justify-center gap-2 rounded-full font-display font-semibold ${BUTTON_COLORS.soft}`}>
      <FileText size={20} weight="duotone" aria-hidden="true" /> Read a free sample
    </a>
  );
  if (!data && !book.digital) {
    return (
      <section aria-label="Price" className="card space-y-3 p-5 sm:p-6">
        <p className="font-extrabold">This book isn't on sale yet.</p>
        {sample}
      </section>
    );
  }

  return (
    <div className="space-y-5">
      {data && book.digital && <Choice value={format} onChange={onFormat} book={book} />}
      {format === "printable" ? <Printable book={book} sample={sample} /> : (
        <>
          <section aria-label="Price" className="card space-y-4 p-5 sm:p-6">
            <p className="flex items-center gap-2 font-display font-semibold"><BookOpen size={22} weight="duotone" className="text-primary" aria-hidden="true" /> Printed book</p>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <Price value={data} large />
                <p className="mt-1 text-sm text-muted">Inclusive of all taxes</p>
              </div>
              <p className={`rounded-full px-4 py-1.5 text-sm font-extrabold ${STOCK[data.availability][1]}`}>{STOCK[data.availability][0]}</p>
            </div>
            <BuyPhysical book={book} />
            {sample}
          </section>

          <PolicyGrid label="Delivery, cancellation and returns" items={itemPolicies({
            cancellable: data.cancellable, feeRule: data.feeRule, returnPolicy: data.returnPolicy, dispatchDays: data.dispatchDays,
            deliveryText: data.freeShipping ? "Free delivery on this book." : data.shippingChargePaise > 0 ? `Ordering it alone: ${rupees(data.shippingChargePaise)} delivery. In the cart, the cart's delivery rule applies.` : "Delivered within India.",
          })} />
          {data.cancellable && data.cancellationFeePaise !== (data.feeRule?.type === "flat" ? data.feeRule.value : 0) && (
            <p className="text-sm text-muted">The cancellation fee shown is for cart orders. With “Order this book only” it is {data.cancellationFeePaise > 0 ? `${rupees(data.cancellationFeePaise)} per copy` : "free"}.</p>
          )}
        </>
      )}
    </div>
  );
}
