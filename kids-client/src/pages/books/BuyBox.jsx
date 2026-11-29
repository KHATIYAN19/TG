import { BookOpen, FileText } from "@phosphor-icons/react";

import { itemPolicies, PolicyGrid } from "../../components/shop/Policies.jsx";
import Price from "../../components/store/Price.jsx";
import { BUTTON_COLORS } from "../../components/ui/Button.jsx";
import { rupees } from "../../lib/money.js";
import BuyPhysical from "./BuyPhysical.jsx";

const STOCK = {
  in_stock: ["In stock", "bg-mint-soft text-success"],
  few_left: ["Only a few left", "bg-sun-soft"],
  backorder: ["Available on backorder", "bg-sky-soft"],
  out_of_stock: ["Sold out", "bg-danger-soft text-danger"],
};

/* The printed book: price, stock, the cart button and its rules. */
export default function BuyBox({ book }) {
  const data = book.physical;
  const sample = book.previewUrl && (
    <a href={book.previewUrl} target="_blank" rel="noopener noreferrer" className={`flex min-h-12 items-center justify-center gap-2 rounded-full font-display font-semibold ${BUTTON_COLORS.soft}`}>
      <FileText size={20} weight="duotone" aria-hidden="true" /> Read a free sample
    </a>
  );
  if (!data) {
    return (
      <section aria-label="Price" className="card space-y-3 p-5 sm:p-6">
        <p className="font-extrabold">The printed copy of this book isn't on sale yet.</p>
        {sample}
      </section>
    );
  }

  return (
    <div className="space-y-5">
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
    </div>
  );
}
