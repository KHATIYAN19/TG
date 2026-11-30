import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { BookOpen, EnvelopeSimple, Printer } from "@phosphor-icons/react";

import { reviewsApi } from "../../api/checkout.js";
import { ordersApi } from "../../api/orders.js";
import { Meta, money, OrderId } from "../delivery/OrderParts.jsx";
import PrintedOrder from "../delivery/PrintedOrder.jsx";
import ItemReview from "../reviews/ItemReview.jsx";
import Returns from "../delivery/Returns.jsx";
import { printableRefundText } from "../../lib/policy.js";
import Files from "./Files.jsx";
import Alert from "../ui/Alert.jsx";

const day = (d) => new Date(d).toLocaleDateString("en-IN", { dateStyle: "medium" });

const Cover = ({ cover }) => (
  <div className="grid h-24 w-[4.5rem] shrink-0 grid-cols-1 grid-rows-1 place-items-center overflow-hidden rounded-xl bg-surface-2">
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

function DigitalPurchase({ purchase: given, orderKey, getLink, saveReview, heading: Heading = "h2" }) {
  // A refund request changes the order, so it is kept here and refreshed by what the server sends back.
  const [purchase, setPurchase] = useState(given);
  useEffect(() => setPurchase(given), [given]);
  const link = getLink || ((fileId) => ordersApi.download(purchase.orderId, fileId));
  const review = saveReview || (async (slug, fields) => (await reviewsApi.save({ slug, ...fields })).review);
  return (
    <article className="card overflow-hidden">
      <div className="grid grid-cols-2 gap-x-4 gap-y-2 border-b border-line bg-surface-2/70 px-4 py-3 sm:grid-cols-[auto_auto_1fr] sm:gap-x-10 sm:px-6">
        <Meta label="Bought on">{day(purchase.paidAt)}</Meta>
        <Meta label="Paid">{money(purchase.amountPaise)}</Meta>
        <Meta label="Order ID" className="col-span-2 sm:col-span-1 sm:justify-self-end"><OrderId id={purchase.orderId} /></Meta>
      </div>
      <div className="space-y-4 p-4 sm:p-6">
        <div className="flex items-start gap-4 rounded-2xl bg-gradient-to-br from-grape-soft via-sun-soft to-mint-soft p-4">
          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-primary text-on-primary"><Printer size={26} weight="fill" aria-hidden="true" /></span>
          <div className="min-w-0">
            <p className="text-xs font-extrabold uppercase tracking-wider text-muted">{purchase.isBundle ? `Bundle of ${purchase.items.length} books` : purchase.items.length > 1 ? `${purchase.items.length} printable books` : "Printable book"}</p>
            <Heading className="break-words text-xl font-semibold leading-snug">
              {purchase.isBundle || purchase.items.length > 1 ? purchase.title : purchase.slug ? <Link to={`/books/${purchase.slug}`} className="hover:underline">{purchase.title}</Link> : purchase.title}
            </Heading>
            {purchase.amountPaise > 0 && purchase.items.length === 1 && <p className="text-sm text-muted">{printableRefundText(purchase.items[0].returnPolicy)}</p>}
          </div>
        </div>
        {purchase.emailStatus && (
          <p className="flex items-center gap-2 text-sm text-muted">
            <EnvelopeSimple size={18} weight="duotone" aria-hidden="true" />
            {purchase.emailStatus === "sent" ? "We emailed this order to you. Check spam too." : "An email for this order is on its way."}
          </p>
        )}
        {purchase.access === "removed" && <Alert>Access to this purchase was removed. Please contact support.</Alert>}
        <ul className="space-y-5">
          {purchase.items.map((item) => (
            <li key={item.bookSlug} className="space-y-3">
              <div className="flex items-center gap-3">
                <Cover cover={item.cover} />
                <div className="min-w-0">
                  <p className="break-words font-extrabold">{item.slug ? <Link to={`/books/${item.slug}`} className="hover:text-primary">{item.title}</Link> : item.title}</p>
                  {item.access === "active" && item.expiresAt && <p className="text-sm font-bold">Available until {day(item.expiresAt)}</p>}
                  {item.access === "expired" && <p className="text-sm font-bold text-danger">Your access ended on {day(item.expiresAt || purchase.expiresAt)}.</p>}
                </div>
              </div>
              {item.returnedQuantity > 0 && <p className="text-sm font-bold">Refunded, so its download is switched off.</p>}
              <Files files={item.files} getLink={link} />
              {(item.canReview || item.review) && <ItemReview review={item.review} onSave={(fields) => review(item.bookSlug, fields)} />}
            </li>
          ))}
        </ul>
        {purchase.status === "paid" && <Returns order={purchase} orderKey={orderKey} onChange={setPurchase} />}
      </div>
    </article>
  );
}
