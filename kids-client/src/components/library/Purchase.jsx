import { useEffect, useId, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowsClockwise, BookOpen, EnvelopeSimple, Printer, Star } from "@phosphor-icons/react";

import { reviewsApi } from "../../api/checkout.js";
import { ordersApi } from "../../api/orders.js";
import { Card, CardFoot, CardStatus } from "../delivery/OrderCard.jsx";
import { Amount, money, OrderId } from "../delivery/OrderParts.jsx";
import PrintedOrder from "../delivery/PrintedOrder.jsx";
import ItemReview from "../reviews/ItemReview.jsx";
import Returns, { hasOpenReturn } from "../delivery/Returns.jsx";
import { printableRefundText } from "../../lib/policy.js";
import Files from "./Files.jsx";
import Alert from "../ui/Alert.jsx";
import Button from "../ui/Button.jsx";

const day = (d) => new Date(d).toLocaleDateString("en-IN", { dateStyle: "medium" });

const Cover = ({ cover }) => (
  <div className="grid h-16 w-12 shrink-0 grid-cols-1 grid-rows-1 place-items-center overflow-hidden rounded-xl bg-surface-2">
    {cover?.url
      ? <img src={cover.variants?.[0]?.url || cover.url} alt="" loading="lazy" className="h-full w-full object-cover" />
      : <BookOpen size={28} weight="duotone" className="text-muted" aria-hidden="true" />}
  </div>
);

/*
  One purchase: a single book, or every book of a bundle, each with its files.
  getLink(fileId) asks for a download link: by account in the library, by order key without one.
*/
export default function Purchase(props) {
  return props.purchase.kind === "physical" ? <PrintedOrder order={props.purchase} orderKey={props.orderKey} heading={props.heading} /> : <DigitalPurchase {...props} />;
}

function DigitalPurchase({ purchase: given, orderKey, getLink, saveReview, heading = "h2", defaultOpen = false }) {
  // A refund request changes the order, so it is kept here and refreshed by what the server sends back.
  const [purchase, setPurchase] = useState(given);
  useEffect(() => setPurchase(given), [given]);
  const [open, setOpen] = useState(defaultOpen);
  // Reviews are written in the details, so the files stay the first thing seen.
  const panel = useId();
  const link = getLink || ((fileId) => ordersApi.download(purchase.orderId, fileId));
  const review = saveReview || (async (slug, fields) => (await reviewsApi.save({ slug, ...fields })).review);
  const many = purchase.items.length > 1;
  const kind = purchase.isBundle ? `Bundle of ${purchase.items.length} books` : many ? `${purchase.items.length} printable books` : "Printable book";
  const toRate = purchase.items.filter((i) => i.canReview).length;
  const reviewed = purchase.items.filter((i) => i.canReview || i.review);
  const canAsk = purchase.status === "paid" && purchase.items.some((i) => i.returnOptions);
  const returns = purchase.status === "paid" && <Returns order={purchase} orderKey={orderKey} onChange={setPurchase} />;
  const returnsOnTop = hasOpenReturn(purchase);
  const extra = toRate > 0 ? { Icon: Star, text: "Rate", variant: "sun" } : canAsk && !returnsOnTop ? { Icon: ArrowsClockwise, text: "Refund", variant: "outline" } : null;

  return (
    <Card>
      <CardStatus
        Icon={Printer} tone="bg-grape-soft" dot="bg-primary text-on-primary" label={kind} heading={heading}
        title={many ? purchase.title : purchase.slug ? <Link to={`/books/${purchase.slug}`} className="hover:underline">{purchase.title}</Link> : purchase.title}
        text={`${day(purchase.paidAt)} · ${money(purchase.amountPaise)}`}
      />
      <div className="space-y-3 p-3 sm:space-y-4 sm:p-5">
        {purchase.access === "removed" && <Alert>Access to this purchase was removed. Please contact support.</Alert>}
        <ul className="divide-y divide-line">
          {purchase.items.map((item) => (
            <li key={item.bookSlug} className="space-y-2.5 py-3 first:pt-0 last:pb-0">
              {/* A single book is already named in the strip above. */}
              {many && (
                <div className="flex items-center gap-3">
                  <Cover cover={item.cover} />
                  <p className="min-w-0 break-words font-extrabold leading-snug">{item.slug ? <Link to={`/books/${item.slug}`} className="hover:text-primary">{item.title}</Link> : item.title}</p>
                </div>
              )}
              {item.access === "active" && item.expiresAt && <p className="text-sm text-muted">Available until {day(item.expiresAt)}</p>}
              {item.access === "expired" && <p className="text-sm font-bold text-danger">Your access ended on {day(item.expiresAt || purchase.expiresAt)}.</p>}
              {item.returnedQuantity > 0 && <p className="text-sm font-bold">Refunded, so its download is switched off.</p>}
              <Files files={item.files} getLink={link} />
            </li>
          ))}
        </ul>
        {returnsOnTop && returns}

        <CardFoot open={open} panel={panel} onToggle={() => setOpen((o) => !o)}
          extra={extra && (
            <Button type="button" variant={extra.variant} size="sm" className="!min-h-11" onClick={() => setOpen(true)}>
              <extra.Icon size={18} weight={extra.variant === "sun" ? "fill" : "duotone"} aria-hidden="true" /> {extra.text}
            </Button>
          )} />

        <div id={panel} className={open ? "pop space-y-3 sm:space-y-4" : "hidden"}>
          {reviewed.length > 0 && (
            <div className="space-y-2">
              {reviewed.map((item) => <ItemReview key={item.bookSlug} name={many ? item.title : undefined} review={item.review} onSave={(fields) => review(item.bookSlug, fields)} />)}
            </div>
          )}
          <dl className="space-y-1.5 border-t border-line pt-3">
            <Amount label="Bought on">{day(purchase.paidAt)}</Amount>
            <Amount label="Paid">{money(purchase.amountPaise)}</Amount>
          </dl>
          <div className="flex items-center justify-between gap-3 rounded-xl bg-surface-2 px-3 py-2">
            <span className="shrink-0 text-sm text-muted">Order ID</span>
            <OrderId id={purchase.orderId} />
          </div>
          {purchase.amountPaise > 0 && !many && <p className="text-sm text-muted">{printableRefundText(purchase.items[0].returnPolicy)}</p>}
          {purchase.emailStatus && (
            <p className="flex items-center gap-2 text-sm text-muted">
              <EnvelopeSimple size={18} weight="duotone" className="shrink-0" aria-hidden="true" />
              {purchase.emailStatus === "sent" ? "We emailed this order to you. Check spam too." : "An email for this order is on its way."}
            </p>
          )}
          {!returnsOnTop && returns}
        </div>
      </div>
    </Card>
  );
}
