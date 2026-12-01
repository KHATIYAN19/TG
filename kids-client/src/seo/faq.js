/*
  Questions and answers, for shoppers and for answer engines. Every answer must say what the store really does
  (pages/legal/content.js, backend/KIDS_ORDERS.md), so a rule changed there has to be changed here too.
  Shared by the pages and the server rendering: what a crawler reads is what a shopper sees.
*/
import { PROMISES } from "../config/legal.js";
import { PRODUCT, SUPPORT_EMAIL } from "../config/product.js";
import { ageText } from "../lib/ages.js";
import { rupees } from "../lib/money.js";
import { printableRefundText, returnPolicyLine } from "../lib/policy.js";

const SITE = PRODUCT.name;

/* The cart's delivery charge comes from the store's settings; with none loaded, no figure is quoted. */
export const deliveryText = (shop) => {
  const d = shop?.delivery;
  if (!d) return "The delivery charge is always shown before you pay.";
  if (!d.chargePaise) return "Delivery is free on cart orders. The charge, if any, is always shown before you pay.";
  return `Cart orders have one delivery charge of ${rupees(d.chargePaise)} per order.${d.freeAbovePaise > 0 ? ` Delivery is free when the items total ${rupees(d.freeAbovePaise)} or more, before any coupon.` : ""} The charge that applies to you is shown before you pay.`;
};

/* [group, [{ q, a, link? }]] */
export const siteFaq = (shop) => [
  ["About the store", [
    { q: `What is ${SITE}?`, a: `${SITE} (${PRODUCT.domain}) is an online store in India for children's books and playful learning things, including printable books, activity books, flash cards, games and toys. Parents and other adults do the buying.` },
    { q: "Who can buy?", a: "Buyers and account holders must be 18 or older. The products are for children, but orders and accounts are for parents, guardians and other adults. Signing up never asks for your child's name, age or photo.", link: ["Privacy Policy", "/privacy"] },
    { q: "Do I need an account to order?", a: "No. You can buy with your name, email and mobile number. An account is optional and keeps your orders in one place." },
  ]],
  ["Printable books", [
    { q: "How do printable books work?", a: "A printable book is a download, so nothing is posted to you. It is ready as soon as your payment succeeds, and you print it at home or at a print shop. Download limits and access periods are shown on each book's page.", link: ["Browse printable books", "/books?format=digital"] },
    { q: "Can I print the pages more than once?", a: "Yes, you may print copies for your own family's personal use at home. You must not share, upload, resell or use the files commercially.", link: ["Terms & Conditions", "/terms"] },
    { q: "Can I cancel or get a refund for a printable book?", a: "A printable book can't be cancelled or exchanged after payment. It is refunded only if the book's page offers a refund and you ask in time, if you paid twice, or if a confirmed fault on our side stopped you from getting it.", link: ["Cancellation & Refund Policy", "/refund-policy"] },
  ]],
  ["Delivery and payment", [
    { q: `Where does ${SITE} deliver?`, a: "We deliver within India only. A valid 10-digit Indian mobile number and a 6-digit PIN code are needed.", link: ["Shipping & Delivery Policy", "/shipping"] },
    { q: "How much is delivery?", a: deliveryText(shop), link: ["Shipping & Delivery Policy", "/shipping"] },
    { q: "How long does delivery take?", a: "Each product page shows the usual time needed to dispatch, counted after payment once we have your address. Delivery time then depends on your location and the courier, so dates are estimates." },
    { q: "How can I pay? Is cash on delivery available?", a: "You pay online through Razorpay or Cashfree. We do not see or store your full card number, UPI PIN or net-banking password. Cash on delivery is not available." },
    { q: "How do I track my order?", a: "When a parcel is sent we share the courier and tracking details by email and in My orders. Without an account, use the private order link in your email." },
  ]],
  ["Cancellations, returns and help", [
    { q: "Can I cancel an order?", a: "It depends on the product. Each product page says whether it can be cancelled and the fee, and you see the exact refund before you confirm. A delivered parcel can't be cancelled.", link: ["Cancellation & Refund Policy", "/refund-policy"] },
    { q: "Can I return or replace something?", a: "Each product has its own rule. Its page shows whether a refund or replacement is offered, for how many days after delivery, and any fee.", link: ["Return & Replacement Policy", "/returns"] },
    { q: "What if my item arrives damaged or wrong?", a: `Email ${SUPPORT_EMAIL} as soon as you can with your order ID and clear photos of the item and packaging, even if the product is marked as non-returnable.` },
    { q: "How long does a refund take?", a: `We start a refund within ${PROMISES.refundStartDays} working days after it is due or approved. Your bank or payment app then usually takes ${PROMISES.bankDays} working days to show it. Refunds go to the original payment method.` },
    { q: `How do I contact ${SITE}?`, a: `Email ${SUPPORT_EMAIL}. We acknowledge complaints within ${PROMISES.acknowledgeHours} hours and aim to resolve them within ${PROMISES.resolveDays} days.`, link: ["Contact & Grievances", "/contact"] },
  ]],
];

/* The few shown on the home page. */
export const homeFaq = (shop) => {
  const all = siteFaq(shop).flatMap(([, list]) => list);
  return [`What is ${SITE}?`, "How do printable books work?", "Do I need an account to order?", "How much is delivery?", "Can I return or replace something?"]
    .map((q) => all.find((f) => f.q === q)).filter(Boolean);
};

const price = (f) => (f.isFree ? "free" : rupees(f.pricePaise));
const days = (n) => `${n} day${n === 1 ? "" : "s"}`;
const ages = (item, title) => {
  const text = ageText(item);
  return text && { q: `What age is ${title} for?`, a: `${title} is for ${text.replace(/^Age/, "age")}.` };
};

/* Direct answers about one book, built only from what its listing says. */
export const bookFaq = (book) => {
  const { physical: p, digital: d, title } = book;
  return [
    ages(book, title),
    (p || d) && {
      q: `Is ${title} a printed book or a printable download?`,
      a: p && d ? "You can buy it either way: as a printed book delivered within India, or as a printable download that you print yourself."
        : d ? `It is a printable download (${d.includes.join(", ")}), not a printed book. Nothing is posted to you.`
          : "It is a printed book, delivered within India.",
    },
    (p || d) && { q: `How much does ${title} cost?`, a: [p && `The printed book costs ${price(p)}.`, d && (d.isFree ? "The printable download is free." : `The printable download costs ${price(d)}.`)].filter(Boolean).join(" ") },
    book.pageCount && { q: `How many pages does ${title} have?`, a: `It has ${book.pageCount} pages.` },
    book.languages.length > 0 && { q: `What language is ${title} in?`, a: `It is in ${book.languages.join(", ")}.` },
    d && {
      q: "How do I get the printable download?",
      a: `${d.isFree ? "Order it for free" : "Pay online"} and download it right away; no account is needed. ${d.maxDownloads ? `You can download each file up to ${d.maxDownloads} times` : "There is no download limit"}${d.accessDays ? `, for ${days(d.accessDays)}.` : "."} It is for your family's own use.`,
    },
    d && !d.isFree && { q: "Can the printable download be returned or replaced?", a: printableRefundText(d.returnPolicy) },
    p && { q: "Can the printed book be returned or replaced?", a: `${returnPolicyLine(p.returnPolicy)}. A damaged or wrong item can always be reported to ${SUPPORT_EMAIL}.` },
  ].filter(Boolean);
};

export const productFaq = (product) => {
  const { title } = product;
  return [
    ages(product, title),
    product.boxContents.length > 0 && { q: `What is in the box of ${title}?`, a: `${product.boxContents.join("; ")}.` },
    { q: `How much does ${title} cost?`, a: `It costs ${rupees(product.pricePaise)}, including taxes.` },
    product.safety.hasSmallParts && { q: `Does ${title} have small parts?`, a: "Yes. It contains small parts, which are a choking hazard. An adult should decide whether it suits a child." },
    product.dispatchDays > 0 && { q: "When will it be sent?", a: `It usually ships in ${days(product.dispatchDays)}, counted after payment once we have your delivery address. We deliver within India only.` },
    { q: "Can it be returned or replaced?", a: `${returnPolicyLine(product.returnPolicy)}. A damaged or wrong item can always be reported to ${SUPPORT_EMAIL}.` },
  ].filter(Boolean);
};
