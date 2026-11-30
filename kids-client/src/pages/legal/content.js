/*
  THE WORDS OF EVERY POLICY. They describe what the store's code really does (see backend/KIDS_ORDERS.md and
  KIDS_SHOP.md), so a change to a rule there must be made here too.

  A section: { id, title, text?: [paragraphs], points?: [bullets], after?: [paragraphs], table?: { head, rows } }.
*/
import { PRODUCT, SUPPORT_EMAIL } from "../../config/product.js";
import { PROMISES } from "../../config/legal.js";

const SITE = PRODUCT.name;
const MAIL = SUPPORT_EMAIL;
const REFUND_TIME = `We start a refund within ${PROMISES.refundStartDays} working days after it is due or approved. Your bank or payment app then usually takes ${PROMISES.bankDays} working days to show it.`;
const TO_ORIGINAL = "Every refund goes to the original payment method. We do not refund in cash or to a different account.";

const terms = {
  slug: "terms",
  title: "Terms & Conditions",
  summary: `The rules for using ${PRODUCT.domain} and buying from ${SITE}.`,
  highlights: [
    "Buying or using the site means you accept these terms.",
    "Buyers and account holders must be 18 or older.",
    "Each product page tells you its own cancellation, refund and replacement rules.",
  ],
  sections: [
    { id: "about", title: "About these terms", text: [`These terms apply to ${PRODUCT.domain} ("the site"), run by ${SITE} ("we", "us"). They include our Cancellation & Refund Policy, Return & Replacement Policy, Shipping & Delivery Policy and Privacy Policy. Please read them before you order.`] },
    { id: "who", title: "Who can buy", points: [
      "You must be at least 18 years old. Our products are for children, but orders and accounts are for parents, guardians and other adults.",
      "You can buy without an account. If you create one, keep your password private. You are responsible for what happens in your account.",
      "Give a correct name, email, mobile number and delivery address. We are not responsible for delays or loss caused by wrong details.",
    ] },
    { id: "products", title: "Products and information", points: [
      "We try to show every product, its contents, age guidance and price correctly. Colours and sizes can look slightly different on your screen.",
      "Check the age guidance, safety warnings and small-parts notes on the product page. An adult should decide whether an item suits a child.",
      "Stock can run out. Adding an item to your cart does not reserve it.",
    ] },
    { id: "orders", title: "Orders", points: [
      "An order is confirmed only after our payment partner confirms your payment.",
      "For a delivered item, add your delivery address after paying. We cannot send the parcel without it. You can add it from the link we email you, or from My orders after logging in with the same email.",
      "We may refuse, limit or cancel an order if the item is unavailable, the price or details are clearly wrong, we cannot deliver to the address, or we reasonably suspect fraud or misuse. If we cancel a paid order, you get a full refund.",
    ] },
    { id: "prices", title: "Prices and payment", points: [
      "Prices are in Indian Rupees and include applicable taxes unless the page says otherwise. Delivery charges are shown before you pay.",
      "Payments are handled by Razorpay or Cashfree. We do not see or store your full card, UPI PIN or net-banking password.",
      "Cash on delivery is not available.",
      "If money leaves your account but the order does not show as paid, do not pay again straight away. Check My orders or email us.",
    ] },
    { id: "coupons", title: "Coupons and offers", points: [
      "Each coupon has its own conditions, such as a minimum order value, expiry date, usage limit or uses per email.",
      "A coupon has no cash value, cannot be exchanged for money and does not reduce the delivery charge unless the offer says so.",
      "If you cancel or return part of an order and what you keep falls below the coupon's minimum value, the whole coupon discount is taken back and deducted from your refund.",
      "We may withdraw a coupon, or cancel its benefit, if it is misused.",
    ] },
    { id: "digital", title: "Printable and digital books", text: ["Where we sell printable or digital books, they are licensed for your own family's personal use. You may print copies for use at home. You must not share, upload, resell or use them commercially. Download limits and access periods shown on the product page apply. They cannot be cancelled after payment, and are refunded only as set out in our Cancellation & Refund Policy."] },
    { id: "reviews", title: "Reviews", points: [
      "Only buyers can review an item. Reviews must be honest and about the product.",
      "Do not post personal details, abuse, advertising or anything unlawful. We may hide or edit a comment; an edited review is marked as edited by the store.",
    ] },
    { id: "use", title: "Acceptable use", points: [
      "Do not try to break, overload or get unauthorised access to the site, or copy it with automated tools.",
      "Do not use false details, stolen payment methods or repeated fake orders.",
    ] },
    { id: "ip", title: "Our content", text: [`The ${SITE} name, logo, artwork, text, photographs, videos and books belong to us or to those who license them to us. You may not copy or use them without written permission.`] },
    { id: "liability", title: "Responsibility", text: ["Nothing in these terms takes away any right you have under the Consumer Protection Act, 2019 or any other law that cannot be limited. As far as the law allows, our total responsibility for an order is limited to the amount you paid for it, and we are not responsible for indirect losses, or for delays caused by events outside our reasonable control such as natural disasters, strikes, government restrictions or failures of banks, payment, internet or courier services."] },
    { id: "law", title: "Law and disputes", text: [`Indian law applies. Please write to ${MAIL} first so we can try to put things right. Any dispute that remains goes to the courts or consumer commissions in India that have jurisdiction under the law.`] },
    { id: "changes", title: "Changes", text: ["We may update these terms. The date at the top shows the latest version. An order follows the rules shown when you placed it."] },
  ],
};

const refunds = {
  slug: "refund-policy",
  title: "Cancellation & Refund Policy",
  summary: "When an order can be cancelled, what is deducted and how your money comes back.",
  highlights: [
    "Printable and digital books: no cancellation after payment. A refund is possible only where the book's page offers one, or for a double payment.",
    "Items we ship: whether you can cancel, and the fee, are shown on the product page. You see the exact refund before you confirm.",
    "If we cannot complete your order, you get a 100% refund to your original payment method.",
  ],
  sections: [
    { id: "digital", title: "Printable and digital books", text: ["A printable or digital book is available as soon as payment succeeds, so it cannot be cancelled or exchanged after payment. It is refunded only in these cases:"], points: [
      "A refund offered on the book's page: some books allow a refund request for a set number of days after payment, sometimes with a fee. Ask from My orders or your private order link. We review each request, and if we refund the book its download is switched off.",
      "Double payment: you were charged twice for the same book. We refund the extra payment.",
      "A technical problem: money was taken but the book was not provided, or a fault on our side stops you from getting it and we cannot fix it. We investigate first, and refund where the investigation confirms the problem.",
    ], after: [`Email ${MAIL} with your order ID, the email used to order, the payment or UTR reference and a screenshot. We reply within ${PROMISES.acknowledgeHours} hours to acknowledge it.`] },
    { id: "cancel", title: "Cancelling an item we ship", text: ["This covers printed books, toys, games, flash cards, kits and other items we send to you."], points: [
      "Some products cannot be cancelled after payment. The product page says so.",
      "Where cancelling is allowed, you can do it from My orders, or from the private order link in your email, up to the stage shown for your order. Once a parcel has been delivered it cannot be cancelled; see returns and replacements instead.",
      "You may be able to cancel the whole order or only some items.",
      "An order you have not paid for can be cancelled free of charge.",
      "A cancelled order or item cannot be restored. Please order it again.",
    ] },
    { id: "fees", title: "Cancellation fees", points: [
      "A cancellation fee may apply. It can differ from product to product and is shown on the product page. It can be a fixed amount or a percentage, per item.",
      "An extra charge may apply if you cancel after the parcel has been sent. Where it applies, it is shown to you before you confirm.",
      "The rules shown when you ordered are the ones that apply to that order, even if we change them later.",
      "An item's cancellation fee is never more than what you paid for that item. Cancelling never makes you pay anything extra.",
      "Before you confirm, we show what you paid, every deduction and the exact amount you will get back.",
      "If you cancel after the parcel has been sent, please do not accept it if it arrives.",
    ] },
    { id: "coupon", title: "Coupons, offers and free delivery after cancelling", points: [
      "The coupon discount that belonged to a cancelled item is not paid out, because you never paid that amount.",
      "If what you keep falls below the coupon's minimum order value, the coupon no longer applies: the whole remaining discount is taken back from your refund.",
      "If your order had free delivery because of its value, and what you keep falls below the free-delivery amount, the delivery charge is deducted from your refund.",
    ], after: ["Example: a coupon gives ₹200 off orders of ₹1,000 or more. You buy two items of ₹600 each and pay ₹1,000. If you cancel one, the ₹600 you keep is below ₹1,000, so the full ₹200 discount is taken back. You get back ₹400 (₹1,000 paid, less ₹600 for the item you keep), less any cancellation fee and any delivery charge now due."] },
    { id: "ours", title: "When we cancel: 100% refund", text: ["If we cannot fulfil your order or part of it, for example because it is out of stock, damaged before dispatch, undeliverable by us, wrongly priced or affected by a failure on our side, we may cancel it. You get 100% of what you paid for the cancelled part, including its delivery charge where the whole order is cancelled, to your original payment method. No cancellation fee and no coupon or delivery deduction applies.", "This does not apply where we cancel at your request. Then the fees and deductions above apply, as shown to you."] },
    { id: "double", title: "Double or failed payments", points: [
      "If you are charged twice for the same book or order by mistake, the extra payment is refunded in full.",
      "If a payment fails but money is taken, your bank often returns it by itself. If it does not, email us and we will investigate with the payment partner.",
    ] },
    { id: "how", title: "How and when refunds are paid", points: [
      TO_ORIGINAL,
      REFUND_TIME,
      "For items we ship, we email you when a refund is started or completed, and My orders shows its status.",
      "If the refund has not reached you after that time, email us with your order ID so we can share the refund reference.",
    ] },
  ],
};

const returns = {
  slug: "returns",
  title: "Return, Refund & Replacement Policy",
  summary: "What can be returned or replaced after delivery.",
  highlights: [
    "Not every product can be returned or replaced. Check the product page before you buy.",
    "The product page shows the number of days and any return or replacement fee.",
    `Received something damaged or wrong? Email ${MAIL} with photos.`,
  ],
  sections: [
    { id: "product", title: "Each product has its own rule", text: ["Some products offer a refund, a replacement, both or neither. Open the product page to see:"], points: [
      "whether it can be returned for a refund, and for how many days after delivery;",
      "whether it can be replaced, and for how many days after delivery;",
      "any return fee or replacement fee.",
    ], after: ["Items marked as having no refund or no replacement cannot be returned or replaced because you changed your mind. For those items, only cancellation before delivery is possible, where the product page allows it, and the cancellation fee applies."] },
    { id: "damaged", title: "Damaged, defective, wrong or incomplete items", text: [`Contact us as soon as you can at ${MAIL} if an item arrives damaged, defective, incomplete, wrong or not as described, even if the product is marked as non-returnable. Send your order ID, clear photos of the item and packaging, and a short video if it helps. An unboxing video is useful but not compulsory.`, "We investigate and, where the problem is confirmed, offer a suitable remedy such as a replacement or refund. This does not limit your rights under consumer law."] },
    { id: "request", title: "How to ask for a return or replacement", points: [
      "Open My orders, or the private order link, and choose the return or replacement option on a delivered item. It appears only while that item is eligible.",
      "We review the request and tell you whether it is approved. We may ask for the item to be sent back and checked first.",
      "Send the item unused where possible, with all parts, tags, books and accessories, packed safely. Pickup is not automatic; we will tell you how to send it.",
      "A printed bundle is returned or replaced only as a complete set.",
    ] },
    { id: "notaccepted", title: "When a request can be refused", points: [
      "The product offers no refund or replacement and has no confirmed fault.",
      "The number of days shown on the product has passed.",
      "The item was used, written on, damaged after delivery or is missing parts, and that is not the fault you reported.",
      "The item sent back is not the one we sent.",
      "Printable or digital books, unless the book's page offered a refund and you ask within the days shown. They are never replaced.",
    ] },
    { id: "money", title: "Return refunds, fees and deductions", points: [
      "A return fee may apply, as shown on the product. A fee is not charged for a confirmed fault where our store rules waive it.",
      "If what you keep falls below a coupon's minimum value, the coupon discount may be taken back from your refund.",
      "The original delivery charge is normally not refunded after delivery. It may be refunded when the whole order is returned because of a confirmed fault on our side.",
      TO_ORIGINAL,
      REFUND_TIME,
    ] },
    { id: "replace", title: "Replacements", points: [
      "A replacement is for the same product, subject to stock. We do not offer exchange for a different product.",
      "If a replacement fee applies, you pay it online after approval. We send the replacement after it is paid.",
      "If we cannot send a replacement, we will offer a refund instead and return any replacement fee you paid.",
    ] },
  ],
};

const shipping = {
  slug: "shipping",
  title: "Shipping & Delivery Policy",
  summary: "Delivery areas, charges and timelines.",
  live: "delivery", // the page shows the store's current charges
  highlights: ["We deliver within India only.", "Delivery charges are shown before you pay.", "Add your address after paying so we can send your parcel."],
  sections: [
    { id: "area", title: "Where we deliver", text: ["We currently deliver only to addresses in India. A valid 10-digit Indian mobile number and 6-digit PIN code are needed. If a courier cannot reach your address, we will contact you, and if we cannot deliver, we refund you in full."] },
    { id: "charges", title: "Delivery charges", points: [
      "Cart orders have one delivery charge per order. Delivery is free when the items' total, before any coupon, reaches the free-delivery amount, or when every item in the cart ships free.",
      'A printed book ordered on its own with "Order printed book" can have its own delivery charge, shown on its page.',
      "The charge that applies to you is always shown at checkout before you pay.",
      "If you cancel items and the order no longer qualifies for free delivery, the charge may be deducted from your refund.",
    ] },
    { id: "time", title: "Dispatch and delivery time", points: [
      "Product pages show the usual time needed to dispatch an item. This starts after payment, once we have your address.",
      "Delivery time depends on your location and the courier. Dates are estimates, not guarantees.",
      "Holidays, weather, strikes and courier problems can cause delays.",
    ] },
    { id: "address", title: "Your address", points: [
      "Add or change the address from My orders or your private order link. It cannot be changed once the parcel has been sent.",
      "If a parcel comes back because the address was wrong or nobody could receive it, contact us. Sending it again may need another delivery charge, which we will tell you first.",
    ] },
    { id: "track", title: "Tracking and receiving", points: [
      "When a parcel is sent, we share the courier and tracking details by email and in My orders.",
      `If a parcel looks opened or damaged, take photos. If it shows delivered but you have not received it, email ${MAIL} as soon as you can.`,
    ] },
  ],
};

const privacy = {
  slug: "privacy",
  title: "Privacy Policy",
  summary: "What we collect, why, who handles it and your choices.",
  highlights: ["We collect what we need to run your order and account.", "We do not sell your personal information.", "We do not ask for a child's personal details."],
  sections: [
    { id: "collect", title: "What we collect", table: { head: ["Information", "Why we need it"], rows: [
      ["Name, email and mobile number", "To place your order, contact you and send order updates"],
      ["Delivery name, address and phone numbers", "To deliver your parcel"],
      ["Account details: password (stored only in scrambled form) or Google sign-in details", "To sign you in and protect your account"],
      ["Orders, payments, refunds, returns and coupons used", "To complete orders, keep records and prevent misuse. Card and banking details stay with the payment partner"],
      ["Reviews and messages to us", "To show reviews and answer you. A review shows a shortened name, never your email"],
      ["Device, browser, IP address and sign-in activity", "For security, to limit abuse and to fix problems"],
    ] } },
    { id: "children", title: "Children", text: ["Accounts and orders are for adults aged 18 or older. We do not knowingly collect personal information from children. Please do not put a child's personal details in reviews or messages. If you think a child has given us information, email us and we will remove it."] },
    { id: "share", title: "Who handles your information", text: ["We share only what is needed with services that help run the store:"], points: [
      "Payment partners (Razorpay or Cashfree) to take payments and send refunds.",
      "Courier or postal services to deliver your parcel.",
      "Hosting, database, file storage, security and email service providers.",
      "Google, if you choose Google sign-in. The site also loads fonts from Google, which receives your IP address when your browser fetches them.",
      "Government or law-enforcement authorities when the law requires it.",
    ], after: ["These providers may process information on servers outside India, as permitted by law. We do not sell your personal information."] },
    { id: "storage", title: "Cookies and storage on your device", points: [
      "A sign-in cookie keeps you logged in.",
      "Your browser stores your cart and private order keys, so a guest can reopen an order on the same device.",
      "Payment and Google sign-in windows may set their own cookies under their own policies.",
      "Clearing browser storage can empty your cart and remove saved order links from the device.",
    ] },
    { id: "keep", title: "How long we keep it", text: ["We keep information for as long as needed for your account and orders, and for as long as law, tax, accounting, fraud prevention or disputes require. After that it is deleted or made anonymous."] },
    { id: "security", title: "Security", text: ["We use measures such as encrypted connections, scrambled passwords and restricted access. No system is completely secure. Never share a sign-in code, and do not forward emails that contain your private order link: anyone with it can open that order."] },
    { id: "rights", title: "Your choices and rights", text: [`Email ${MAIL} to ask what information we hold about you, correct it, delete it, withdraw consent, nominate someone to act for you, or raise a privacy complaint. We may need to confirm who you are. Some records must be kept where the law requires. We send service emails about your account and orders.`] },
    { id: "updates", title: "Updates", text: ["We may update this policy. The date at the top shows the latest version."] },
  ],
};

const contact = {
  slug: "contact",
  title: "Contact & Grievances",
  summary: "How to reach us and how complaints are handled.",
  highlights: [`Email: ${MAIL}`, `We acknowledge complaints within ${PROMISES.acknowledgeHours} hours.`, `We aim to resolve them within ${PROMISES.resolveDays} days.`],
  business: true,
  sections: [
    { id: "write", title: "What to send", text: [`Email ${MAIL} and include:`], points: [
      "your order ID and the email used to order;",
      "what happened and what you would like us to do;",
      "for a payment problem, the payment or UTR reference, amount, date and a screenshot;",
      "for a damaged or wrong item, clear photos of the item and parcel.",
    ], after: ["Never send card numbers, CVV, UPI PIN, passwords or sign-in codes. We will never ask for them."] },
    { id: "process", title: "What happens next", points: [
      `We acknowledge your complaint within ${PROMISES.acknowledgeHours} hours.`,
      "We investigate. For technical or payment problems we may check our records and ask the payment partner.",
      `We aim to resolve it within ${PROMISES.resolveDays} days of receiving it.`,
      "If you are not satisfied, you can use the remedies available under Indian consumer law, including the National Consumer Helpline (1915).",
    ] },
  ],
};

export const POLICIES = [terms, refunds, returns, shipping, privacy, contact];
export const policyPath = (slug) => `/${slug}`;
