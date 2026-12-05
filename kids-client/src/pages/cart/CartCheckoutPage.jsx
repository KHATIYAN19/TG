import { useEffect, useRef, useState } from "react";
import { PRINTABLE_FINAL } from "../../lib/policy.js";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import { ArrowLeft, CheckCircle, LockSimple } from "@phosphor-icons/react";

import { checkoutApi } from "../../api/checkout.js";
import { useAuth } from "../../auth/AuthContext.jsx";
import PhoneField from "../../components/checkout/PhoneField.jsx";
import PolicyNotice from "../../components/checkout/PolicyNotice.jsx";
import Steps from "../../components/checkout/Steps.jsx";
import { CartTotals } from "../../components/shop/CartSummary.jsx";
import { cartPolicies, PolicyGrid } from "../../components/shop/Policies.jsx";
import Alert from "../../components/ui/Alert.jsx";
import Button from "../../components/ui/Button.jsx";
import Spinner from "../../components/ui/Spinner.jsx";
import TextField from "../../components/ui/TextField.jsx";
import { buyerNameError } from "../../config/buyer.js";
import { buyerMobileProblem, dialOfIso, isoForDial } from "../../config/dialCodes.js";
import { preferredGateway } from "../../config/payment.js";
import { SHIP_LINE } from "../../config/delivery.js";
import { PRODUCT } from "../../config/product.js";
import { emailError, onlyErrors } from "../../config/validation.js";
import { useCartQuote } from "../../hooks/useCartQuote.js";
import { useSubmit } from "../../hooks/useSubmit.js";
import { cart } from "../../lib/cart.js";
import { trackInitiateCheckout } from "../../lib/metaPixel.js";
import { rupees } from "../../lib/money.js";
import { saveOrderKey } from "../../lib/orderKeys.js";
import { openPayment } from "../../payment/openPayment.js";

/* Contact details, then one payment for everything in the cart. The address comes after paying. */
export default function CartCheckoutPage() {
  const { status, user } = useAuth();
  const signedIn = status === "authed";
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [form, setForm] = useState({ name: "", email: "", iso: "IN", mobile: "" });
  const [notice, setNotice] = useState("");
  const [saved, setSaved] = useState("");
  const [paying, setPaying] = useState(false);
  const { busy, errors, failure, run, clearError } = useSubmit();
  const { quote, loading, error, reload, items, couponCode } = useCartQuote(undefined, { live: !busy && !paying });
  const filled = useRef(false);

  const set = (field) => (value) => {
    setForm((f) => ({ ...f, [field]: value }));
    clearError(...(field === "iso" ? ["mobile", "countryCode"] : [field]));
  };

  // A signed-in parent gets their details filled in, once.
  useEffect(() => {
    if (!user || filled.current) return;
    filled.current = true;
    setForm((f) => ({ name: f.name || user.name || "", email: user.email, iso: f.mobile ? f.iso : isoForDial(user.countryCode || "+91"), mobile: f.mobile || user.mobile || "" }));
  }, [user]);
  useEffect(() => { document.title = `Checkout | ${PRODUCT.name}`; }, []);
  // A coupon the server turned down is removed with a message, instead of sending the buyer back without a word.
  const badCoupon = Boolean(quote?.couponError && !loading && !error);
  useEffect(() => {
    if (!badCoupon) return;
    toast.error(`Coupon ${couponCode}: ${quote.couponError} We removed it.`, { id: "coupon" });
    cart.dismissCoupon();
  }, [badCoupon]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!items.length) return <Navigate to="/cart" replace />;
  if (!quote) {
    return error
      ? <div className="container-page max-w-md space-y-3 py-10"><Alert retryAfter={error.retryAfter}>{error.message}</Alert><Button type="button" block onClick={reload}>Try again</Button></div>
      : <Spinner full label="Preparing checkout" />;
  }
  // The bad coupon is being taken off: the price is asked again, nothing to show meanwhile.
  if (badCoupon && !busy && !paying) return <Spinner full label="Updating your cart" />;
  // Something changed since the cart page (sold out, ended): sort it out there, and say what.
  if (!loading && !error && !quote.ready && !busy && !paying) return <Navigate to="/cart" replace state={{ notice: quote.blocked || "Something in your cart needs a look before you can check out." }} />;

  const submit = (event) => {
    event.preventDefault();
    const dial = dialOfIso(form.iso);
    setNotice("");
    setSaved("");
    run(async () => {
      let started;
      trackInitiateCheckout({ ids: items.map((i) => i.slug), value: quote.totalPaise / 100 });
      try {
        started = await checkoutApi.cartStart({
          items, expectedTotalPaise: quote.totalPaise,
          name: form.name.trim(), email: form.email.trim(), countryCode: dial, mobile: form.mobile,
          ...(quote.couponCode ? { couponCode: quote.couponCode } : {}),
          ...(preferredGateway ? { gateway: preferredGateway } : {}),
        }, signedIn);
      } catch (e) {
        // Show the new figures; the buyer presses pay again if they are happy.
        if (e.code === "INVALID_COUPON") cart.refuseCoupon(quote.couponCode);
        if (["ALREADY_OWNED", "PRICE_CHANGED", "OUT_OF_STOCK", "NOT_FOR_SALE", "QUANTITY_LIMIT", "INVALID_COUPON", "CART_NOT_READY"].includes(e.code)) await reload();
        throw e;
      }
      saveOrderKey(started.orderId, started.orderKey);
      cart.started(started.orderId); // the cart is emptied once this order is paid
      const done = () => navigate(`/payment/result?order=${encodeURIComponent(started.orderId)}`);
      if (!started.checkout) { done(); return; }

      setPaying(true);
      const outcome = await openPayment({
        checkout: started.checkout,
        description: started.title,
        prefill: { name: form.name.trim(), email: form.email.trim(), contact: `${dial}${form.mobile}` },
        verify: (proof) => checkoutApi.verify(started.orderId, started.orderKey, proof),
      }).catch((e) => { setPaying(false); throw e; });
      if (outcome.status !== "paid" && outcome.status !== "redirect") setPaying(false);
      if (outcome.status === "paid") done();
      else if (outcome.status === "failed") { setNotice(outcome.message); setSaved(started.orderId); }
      else if (outcome.status === "dismissed") {
        setSaved(started.orderId);
        setNotice("Payment window closed. If money left your account, don't pay again: we'll email you once it is confirmed.");
      }
    }, onlyErrors({ name: buyerNameError(form.name), email: emailError(form.email), mobile: buyerMobileProblem(dial, form.mobile) }));
  };

  return (
    <div className="container-page max-w-2xl py-3">
      <div className="mb-2 flex items-center justify-between gap-3">
        <Link to="/cart" className="link inline-flex min-h-11 items-center gap-1 text-sm"><ArrowLeft size={16} weight="bold" aria-hidden="true" /> Back to cart</Link>
        <h1 className="text-xl font-extrabold sm:text-2xl">Checkout</h1>
      </div>
      <div className="mb-4"><Steps current={paying ? 1 : 0} printed={!quote.printableOnly} /></div>

      {/* Details and payment first; what is being bought comes below. */}
      <div className="space-y-4">
        <form onSubmit={submit} noValidate className="card space-y-4 p-4 sm:p-6">
          <div>
            <h2 className="text-lg font-extrabold">Your details</h2>
            {!signedIn && status !== "loading" && <p className="text-sm text-muted">No account needed. Have one? <Link to="/login" state={{ from: pathname }} className="link">Log in</Link> to fill this in.</p>}
            {signedIn && <p className="flex items-center gap-1.5 text-sm font-bold text-success"><CheckCircle size={18} weight="fill" aria-hidden="true" /> Filled in from your account</p>}
          </div>
          <TextField label="Full name" autoComplete="name" maxLength={60} value={form.name} onChange={set("name")} error={errors.name} />
          <TextField label="Email" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" spellCheck={false} maxLength={120}
            value={form.email} onChange={set("email")} error={errors.email} readOnly={signedIn}
            hint={signedIn ? "Your order is saved to this account." : quote.printableOnly ? "We send your download link here, so please check the spelling." : "We send your order details here, so please check the spelling."} />
          <PhoneField iso={form.iso} onIso={set("iso")} value={form.mobile} onChange={set("mobile")} error={errors.mobile} codeError={errors.countryCode} />

          <details className="rounded-2xl border border-line p-3">
            <summary className="min-h-8 cursor-pointer font-display font-semibold">Cancellation and return rules</summary>
            <div className="mt-3 space-y-3">
              {quote.lines.some((l) => l.kind === "printable") && <p className="rounded-2xl bg-grape-soft p-3 text-sm font-bold">{PRINTABLE_FINAL}</p>}
              {!quote.printableOnly && <PolicyGrid items={cartPolicies(quote.cancellation, quote.returnsEnabled)} columns="grid-cols-1" />}
            </div>
          </details>

          {notice && <Alert>{notice}</Alert>}
          {saved && (
            <p role="status" className="rounded-2xl bg-sun-soft p-3 text-sm">
              Your order <strong className="break-all">{saved}</strong> is saved. <Link to={`/payment/result?order=${encodeURIComponent(saved)}`} className="link">Open it</Link> to pay later.
            </p>
          )}
          {failure && <Alert retryAfter={failure.retryAfter}>{failure.message}</Alert>}

          <section aria-label="Payment summary" className="border-t border-line pt-4"><CartTotals quote={quote} /></section>

          <PolicyNotice />
          <div className="sticky bottom-0 z-10 -mx-4 -mb-4 rounded-b-blob border-t-2 border-sun bg-surface px-4 pt-3 sm:static sm:m-0 sm:border-0 sm:p-0 [padding-bottom:max(0.5rem,env(safe-area-inset-bottom))] sm:[padding-bottom:0]">
            <Button variant="buy" size="lg" block busy={busy} disabled={status === "loading" || loading}>
              <LockSimple size={22} weight="fill" aria-hidden="true" /> {quote.totalPaise ? `Pay ${rupees(quote.totalPaise)}` : "Place order"}
            </Button>
            <p className="mt-1.5 text-center text-xs text-muted">{quote.totalPaise ? "Secure payment." : "Nothing to pay."} {quote.printableOnly ? "Download right after." : `Add your delivery address after paying. ${SHIP_LINE}.`}</p>
          </div>
        </form>

        <section aria-label="Order summary" className="card space-y-3 p-4 sm:p-6">
          <h2 className="text-lg font-semibold">Your order</h2>
          <ul className="space-y-3">
            {quote.lines.map((l) => (
              <li key={`${l.kind}:${l.slug}`} className="flex items-center gap-3">
                <span className="relative grid h-16 w-16 shrink-0 grid-cols-1 grid-rows-1 place-items-center rounded-2xl bg-sky-soft">
                  {l.cover?.url && <img src={l.cover.variants?.[0]?.url || l.cover.url} alt="" className="h-full w-full rounded-2xl object-contain p-1" />}
                  <span className="absolute -right-1.5 -top-1.5 grid h-6 min-w-6 place-items-center rounded-full bg-primary px-1 text-xs font-extrabold text-on-primary">{l.quantity}</span>
                </span>
                <span className="min-w-0 flex-1 text-sm font-extrabold leading-snug">{l.title}</span>
                <span className="font-extrabold">{rupees(l.totalPaise)}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
