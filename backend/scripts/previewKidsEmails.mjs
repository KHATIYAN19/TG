/*
  Writes every thedoodle email, with made-up data, as .html files you can open in a browser. Sends nothing.
    npm run kids:emails              -> a folder in the system's temp directory
    npm run kids:emails -- ./out     -> that folder
*/
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

process.env.JWT_SECRET ||= "preview-only-secret-preview-only-secret";
process.env.KIDS_FRONTEND_URL ||= "https://thedoodle.in";

const account = await import("../services/kids/emails/account.js");
const { purchaseEmail } = await import("../services/kids/orders/mailTemplate.js");

const address = { fullName: "Asha Verma", phone: "9876543210", line1: "Flat 12, Rose Towers", line2: "MG Road, Indiranagar", city: "Bengaluru", state: "Karnataka", pincode: "560038" };
const printed = {
  orderId: "KID_mx1qpxbjab2300e4a7", kind: "physical", guest: true, customer: { name: "Asha Verma", email: "asha@example.com" },
  amountPaise: 64800, shippingPaise: 5000, payment: { paidAt: new Date() }, email: {},
  items: [{ title: "The Little Mango Tree", quantity: 2, pricePaise: 29900, files: [] }],
};
const cart = {
  ...printed, cart: { subtotalPaise: 79800 }, coupon: { code: "SAVE100", discountPaise: 10000 }, amountPaise: 74700,
  items: [
    { title: "The Little Mango Tree", quantity: 1, pricePaise: 29900, cancelledQuantity: 0, files: [] },
    { title: "Space Flash Cards: 60 cards about the planets", product: "p1", quantity: 1, pricePaise: 49900, cancelledQuantity: 0, files: [] },
  ],
};
const files = (n) => [{ fileName: `${n}-colour.pdf` }, { fileName: `${n}-activity-sheets.pdf` }];
const digital = {
  orderId: "KID_mx1qdigital00001", kind: "digital", guest: true, customer: printed.customer, amountPaise: 14900, payment: { paidAt: new Date() }, email: {},
  items: [{ title: "Moon Adventures", files: files("moon-adventures") }],
};
const bundle = {
  ...digital, guest: false, amountPaise: 29900, bundle: { title: "Bedtime Story Pack" },
  items: [{ title: "Moon Adventures", files: files("moon-adventures") }, { title: "Counting With Cranes", files: files("counting-with-cranes") }],
};

const order = (base, delivery, extra = {}) => purchaseEmail({ order: { ...base, delivery, ...extra } });
const shipped = { status: "shipped", address, courier: "India Post", trackingNumber: "IP123456789IN", trackingUrl: "https://example.com/track" };
const returned = (status, type = "refund", more = {}) => ({ returns: [{ id: "R1", type, status, lines: [{ title: "The Little Mango Tree", quantity: 1 }], ...more }], email: { about: "return:R1" } });
const gone = (by, refund, fee) => ({ cancellation: { by, feePaise: fee, refundPaise: 64800 - fee }, refund: { status: refund, amountPaise: 64800 - fee, gatewayRefundId: "rfnd_Qx81" } });
/* `attached(n)` says whether the n-th file travels with the email. */
const withFiles = (base, attached) =>
  purchaseEmail({ order: base, files: base.items.flatMap((item) => item.files.map((f) => ({ item, name: `${item.title} - ${f.fileName}` }))).map((f, n) => ({ ...f, size: (n + 1) * 2_400_000, attached: attached(n) })) });

const all = {
  "01-signup-code": account.otpMessage({ purpose: "signup", name: "Asha Verma", code: "482913" }),
  "02-login-code": account.otpMessage({ purpose: "login", name: "Asha Verma", code: "105577" }),
  "03-reset-password": account.otpMessage({ purpose: "reset", name: "Asha Verma", code: "730241" }),
  "04-already-registered": account.alreadyRegisteredMessage(),
  "05-welcome": account.welcomeMessage({ name: "Asha Verma" }),
  "06-password-changed": account.passwordChangedMessage({ name: "Asha Verma" }),
  "10-paid-add-address": order(printed, { status: "awaiting_address" }),
  "11-order-placed": order(cart, { status: "placed", address }),
  "12-shipped": order(printed, shipped),
  "13-delivered": order(cart, { status: "delivered", address }),
  "20-cancelled-by-buyer": order(printed, { status: "cancelled" }, gone("buyer", "requested", 8000)),
  "21-cancelled-by-store": order(printed, { status: "cancelled" }, gone("store", "requested", 0)),
  "22-refund-started": order(printed, { status: "cancelled" }, gone("buyer", "processing", 8000)),
  "23-refund-complete": order(printed, { status: "cancelled" }, gone("buyer", "refunded", 8000)),
  "24-items-cancelled": order(
    { ...cart, items: [cart.items[0], { ...cart.items[1], cancelledQuantity: 1 }] }, { status: "placed", address },
    { cancellations: [{ by: "buyer", lines: [{ title: cart.items[1].title, quantity: 1 }], couponTakenBackPaise: 10000, deliveryChargedPaise: 4900, feePaise: 2000, refundPaise: 33000 }], email: { about: "items_cancelled" } },
  ),
  "25-refund-after-return": order(printed, { status: "delivered", address }, { refund: { status: "refunded", amountPaise: 29900, gatewayRefundId: "rfnd_Zz10" }, email: { about: "refund" } }),
  "30-return-requested": order(printed, { status: "delivered" }, returned("requested")),
  "31-return-approved": order(printed, { status: "delivered" }, returned("approved", "replacement", { fee: { status: "due", amountPaise: 4900 }, messageToBuyer: "Please keep the parts together." })),
  "32-return-received": order(printed, { status: "delivered" }, returned("received")),
  "33-replacement-sent": order(printed, { status: "delivered" }, returned("replacement_shipped", "replacement", { shipment: { courier: "Delhivery", trackingNumber: "DL99887" } })),
  "34-return-completed": order(printed, { status: "delivered" }, returned("completed", "refund", { result: { refundPaise: 29900 } })),
  "35-return-rejected": order(printed, { status: "delivered" }, returned("rejected", "refund", { messageToBuyer: "The return period has ended." })),
  "36-return-withdrawn": order(printed, { status: "delivered" }, returned("withdrawn")),
  "40-book-with-pdfs": withFiles(digital, () => true),
  "41-bundle-with-pdfs": withFiles(bundle, () => true),
  "42-large-bundle-some-attached": withFiles(bundle, (n) => n < 2),
  "43-download-link-only": withFiles(digital, () => false),
  "44-cart-printed-and-printable": withFiles({ ...cart, items: [cart.items[0], { ...digital.items[0], format: "digital", quantity: 1, pricePaise: 14900 }], delivery: { status: "awaiting_address" } }, () => true),
};

const out = path.resolve(process.argv[2] || path.join(tmpdir(), "thedoodle-emails"));
mkdirSync(out, { recursive: true });
for (const [name, mail] of Object.entries(all)) writeFileSync(path.join(out, `${name}.html`), mail.html);
writeFileSync(path.join(out, "index.html"), `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>thedoodle emails</title><ul>${Object.entries(all).map(([n, m]) => `<li><a href="${n}.html">${n}</a>: ${m.subject}</li>`).join("")}</ul>`);
console.log(`${Object.keys(all).length} emails written. Open ${path.join(out, "index.html")}`);
process.exit(0);
