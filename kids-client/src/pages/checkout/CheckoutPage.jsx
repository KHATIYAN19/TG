import { useCallback, useEffect, useRef, useState } from "react";
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, BookOpen, CheckCircle, LockSimple, Minus, Plus, Tag } from "@phosphor-icons/react";

import { checkoutApi } from "../../api/checkout.js";
import { useAuth } from "../../auth/AuthContext.jsx";
import PhoneField from "../../components/checkout/PhoneField.jsx";
import PolicyNotice from "../../components/checkout/PolicyNotice.jsx";
import Steps from "../../components/checkout/Steps.jsx";
import Recommendations from "../../components/store/Recommendations.jsx";
import Alert from "../../components/ui/Alert.jsx";
import Button from "../../components/ui/Button.jsx";
import Spinner from "../../components/ui/Spinner.jsx";
import TextField from "../../components/ui/TextField.jsx";
import { buyerNameError } from "../../config/buyer.js";
import { buyerMobileProblem, dialOfIso, isoForDial } from "../../config/dialCodes.js";
import { preferredGateway } from "../../config/payment.js";
import { PRODUCT } from "../../config/product.js";
import { emailError, onlyErrors } from "../../config/validation.js";
import { useSubmit } from "../../hooks/useSubmit.js";
import { rupees } from "../../lib/money.js";
import { printableRefundText, printedCancelPolicy } from "../../lib/policy.js";
import { saveOrderKey } from "../../lib/orderKeys.js";
import { openPayment } from "../../payment/openPayment.js";

function Quantity({ value, max, busy, onChange }) {
  const button = "grid h-11 w-11 place-items-center rounded-full bg-surface font-extrabold disabled:opacity-40";
  return (
    <div className="mt-3 flex items-center justify-between gap-3">
      <span className="text-sm font-bold">Copies</span>
      <div className="flex items-center gap-2">
        <button type="button" className={button} aria-label="One copy less" disabled={busy || value <= 1} onClick={() => onChange(value - 1)}><Minus size={18} weight="bold" aria-hidden="true" /></button>
        <output className="w-8 text-center text-lg font-extrabold">{value}</output>
        <button type="button" className={button} aria-label="One copy more" disabled={busy || value >= max} onClick={() => onChange(value + 1)}><Plus size={18} weight="bold" aria-hidden="true" /></button>
      </div>
    </div>
  );
}

function Summary({ quote, quantity }) {
  const printed = quote.format === "physical";
  return (
    <section aria-label="Order summary" className="card p-5">
      <h2 className="text-lg font-extrabold">{quote.title}</h2>
      <ul className="mt-3 space-y-2">
        {quote.books.map((book) => (
          <li key={book.slug} className="flex items-center gap-3">
            <span className="grid h-14 w-11 shrink-0 place-items-center overflow-hidden rounded-lg bg-surface">
              {book.cover?.url
                ? <img src={book.cover.variants?.[0]?.url || book.cover.url} alt="" className="h-full w-full object-cover" />
                : <BookOpen size={22} weight="duotone" className="text-muted" aria-hidden="true" />}
            </span>
            <span className="min-w-0 flex-1 break-words text-sm font-bold">{book.title}<span className="block font-medium text-muted">{printed ? "Printed book" : "Printable book (PDF)"}</span></span>
          </li>
        ))}
      </ul>
      {quantity}
      <dl className="mt-3 space-y-1 border-t border-edge pt-3 text-sm" aria-live="polite">
        <div className="flex justify-between"><dt>Price{quote.quantity > 1 ? ` (${quote.quantity} copies)` : ""}</dt><dd className="font-bold">{rupees(quote.subtotalPaise)}</dd></div>
        {quote.discountPaise > 0 && <div className="flex justify-between text-success"><dt>Coupon {quote.couponCode}</dt><dd className="font-bold">− {rupees(quote.discountPaise)}</dd></div>}
        {printed && <div className="flex justify-between"><dt>Delivery</dt><dd className="font-bold">{quote.shippingPaise ? rupees(quote.shippingPaise) : "Free"}</dd></div>}
        <div className="flex items-baseline justify-between pt-1 text-base font-extrabold">
          <dt>Total</dt><dd className="text-2xl text-sale">{quote.totalPaise ? rupees(quote.totalPaise) : "Free"}</dd>
        </div>
      </dl>
    </section>
  );
}

/* Buying one book straight away: its printed copy or its printable one. Bundles are bought from the cart. */
export default function CheckoutPage() {
  const [query] = useSearchParams();
  if (query.get("type") === "bundle") return <Navigate to={`/bundles/${encodeURIComponent(query.get("slug") || "")}`} replace />;
  return <Checkout />;
}

function Checkout() {
  const [params] = useSearchParams();
  const type = params.get("type") === "bundle" ? "bundle" : "book";
  const slug = params.get("slug") || "";
  const printed = params.get("format") === "physical" && type === "book";
  const copies = useRef(1); // how many printed copies are in the current quote
  const [counting, setCounting] = useState({ busy: false, error: "" });
  const { status, user } = useAuth();
  const signedIn = status === "authed";
  const navigate = useNavigate();
  const { pathname, search } = useLocation();

  const [form, setForm] = useState({ name: "", email: "", iso: "IN", mobile: "" });
  const [quote, setQuote] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [couponInput, setCouponInput] = useState("");
  const [coupon, setCoupon] = useState({ busy: false, error: "" });
  const [notice, setNotice] = useState("");
  const [ownedOrder, setOwnedOrder] = useState(false);
  const [saved, setSaved] = useState(""); // a printed order that was started but not paid
  const { busy, errors, failure, run, clearError } = useSubmit();
  const [paying, setPaying] = useState(false); // the payment window is open
  const filled = useRef(false);

  const set = (field) => (value) => {
    setForm((f) => ({ ...f, [field]: value }));
    // A new country code changes what counts as a valid number.
    clearError(...(field === "iso" ? ["mobile", "countryCode"] : [field]));
  };

  // A signed-in parent gets their details filled in, once, without overwriting anything already typed.
  useEffect(() => {
    if (!user || filled.current) return;
    filled.current = true;
    setForm((f) => ({
      name: f.name || user.name || "",
      email: user.email,
      iso: f.mobile ? f.iso : isoForDial(user.countryCode || "+91"),
      mobile: f.mobile || user.mobile || "",
    }));
  }, [user]);

  const what = useCallback(
    (quantity = copies.current) => ({ type, slug, ...(printed ? { format: "physical", quantity } : {}) }),
    [type, slug, printed]
  );

  const loadQuote = useCallback(() => {
    if (status === "loading") return;
    setLoadError(null);
    checkoutApi.quote(what(), signedIn).then(setQuote, setLoadError);
  }, [what, signedIn, status]);

  useEffect(() => { document.title = `Checkout | ${PRODUCT.name}`; window.scrollTo(0, 0); }, []);
  useEffect(() => { loadQuote(); }, [loadQuote]);

  const changeQuantity = async (quantity) => {
    setCounting({ busy: true, error: "" });
    try {
      const email = emailError(form.email) ? undefined : form.email.trim();
      const next = await checkoutApi.quote({ ...what(quantity), ...(quote.couponCode ? { couponCode: quote.couponCode } : {}), ...(email ? { email } : {}) }, signedIn);
      copies.current = quantity;
      setQuote(next);
      setCounting({ busy: false, error: "" });
    } catch (error) {
      setCounting({ busy: false, error: error.message });
    }
  };

  const applyCoupon = async () => {
    const couponCode = couponInput.trim().toUpperCase();
    if (!couponCode) { setCoupon({ busy: false, error: "Enter a coupon code" }); return; }
    setCoupon({ busy: true, error: "" });
    try {
      const email = emailError(form.email) ? undefined : form.email.trim();
      setQuote(await checkoutApi.quote({ ...what(), couponCode, ...(email ? { email } : {}) }, signedIn));
      setCouponInput(couponCode);
      setCoupon({ busy: false, error: "" });
    } catch (error) {
      setCoupon({ busy: false, error: error.message });
    }
  };

  const removeCoupon = () => {
    setCouponInput("");
    setCoupon({ busy: false, error: "" });
    loadQuote();
  };

  const submit = (event) => {
    event.preventDefault();
    const dial = dialOfIso(form.iso);
    const unapplied = couponInput.trim() && couponInput.trim().toUpperCase() !== quote.couponCode;
    setCoupon({ busy: false, error: unapplied ? "Tap Apply to use this code, or clear it" : "" });
    setNotice("");
    setSaved("");
    run(async () => {
      let started;
      try {
        started = await checkoutApi.start({
          ...what(quote.quantity), name: form.name.trim(), email: form.email.trim(), countryCode: dial, mobile: form.mobile,
          ...(quote.couponCode ? { couponCode: quote.couponCode } : {}),
          ...(preferredGateway ? { gateway: preferredGateway } : {}),
        }, signedIn);
      } catch (error) {
        if (error.code === "ALREADY_OWNED") { setOwnedOrder(true); return; }
        if (error.code === "INVALID_COUPON") { loadQuote(); setCoupon({ busy: false, error: error.message }); }
        throw error;
      }
      saveOrderKey(started.orderId, started.orderKey);
      const done = () => navigate(`/payment/result?order=${encodeURIComponent(started.orderId)}`);
      if (!started.checkout) { done(); return; } // nothing to pay

      setPaying(true);
      const outcome = await openPayment({
        checkout: started.checkout,
        description: quote.title,
        prefill: { name: form.name.trim(), email: form.email.trim(), contact: `${dial}${form.mobile}` },
        verify: (proof) => checkoutApi.verify(started.orderId, started.orderKey, proof),
      }).catch((error) => { setPaying(false); throw error; });
      if (outcome.status !== "paid" && outcome.status !== "redirect") setPaying(false);

      if (outcome.status === "paid") done();
      else if (outcome.status === "failed") { setNotice(outcome.message); if (printed) setSaved(started.orderId); }
      else if (outcome.status === "dismissed") {
        if (printed) setSaved(started.orderId);
        setNotice(`Payment window closed. If money left your account, don't pay again: we'll email you once it is confirmed.`);
      }
    }, onlyErrors({
      name: buyerNameError(form.name),
      email: emailError(form.email),
      mobile: buyerMobileProblem(dial, form.mobile),
      coupon: unapplied ? "unapplied" : "",
    }));
  };

  if (loadError) {
    return (
      <div className="container-page max-w-md space-y-3 py-10">
        <Alert retryAfter={loadError.retryAfter}>{loadError.message}</Alert>
        {loadError.status !== 404 && <Button type="button" block onClick={loadQuote}>Try again</Button>}
        <Button to="/books" variant="outline" block>Browse books</Button>
      </div>
    );
  }
  if (!quote) return <Spinner full label="Preparing checkout" />;

  const payText = quote.totalPaise ? `Pay ${rupees(quote.totalPaise)}` : printed ? "Continue" : "Get it free";
  const back = type === "bundle" ? `/bundles/${slug}` : `/books/${slug}${printed ? "" : "?format=printable"}`;
  const after = printed ? "Add your delivery address after paying." : "Download right after.";
  const likes = quote.books.map((b) => b.slug).join(",");

  return (
    <div className="container-page max-w-5xl py-5">
      <Link to={back} className="link inline-flex min-h-11 items-center gap-1 text-sm"><ArrowLeft size={16} weight="bold" aria-hidden="true" /> Back</Link>
      <h1 className="mb-3 text-2xl font-extrabold sm:text-3xl">Checkout</h1>
      <div className="mb-4"><Steps current={paying ? 1 : 0} printed={printed} /></div>

      <div className="grid items-start gap-5 md:grid-cols-[1.15fr_1fr]">
        <div className="md:order-2">
          <Summary quote={quote} quantity={printed && quote.maxQuantity > 1 && <Quantity value={quote.quantity} max={quote.maxQuantity} busy={counting.busy || busy} onChange={changeQuantity} />} />
          {counting.error && <p role="alert" className="mt-2 text-sm font-bold text-danger">{counting.error}</p>}
        </div>

        <form onSubmit={submit} noValidate className="card space-y-4 p-4 sm:p-6 md:order-1">
          <div>
            <h2 className="text-lg font-extrabold">Your details</h2>
            {!signedIn && status !== "loading" && (
              <p className="text-sm text-muted">No account needed. Have one? <Link to="/login" state={{ from: pathname + search }} className="link">Log in</Link> to fill this in.</p>
            )}
            {signedIn && <p className="flex items-center gap-1.5 text-sm font-bold text-success"><CheckCircle size={18} weight="fill" aria-hidden="true" /> Filled in from your account</p>}
          </div>

          <TextField label="Full name" autoComplete="name" maxLength={60} value={form.name} onChange={set("name")} error={errors.name} />
          <TextField label="Email" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" spellCheck={false} maxLength={120}
            value={form.email} onChange={set("email")} error={errors.email} readOnly={signedIn}
            hint={printed
              ? signedIn ? "Your order is saved to this account." : "We send your order details here, so please check the spelling."
              : signedIn ? "Your books are saved to this account." : "We send your books here, so please check the spelling."} />
          <PhoneField iso={form.iso} onIso={set("iso")} value={form.mobile} onChange={set("mobile")} error={errors.mobile} codeError={errors.countryCode} />

          <div>
            <label htmlFor="coupon" className="mb-1.5 flex items-center gap-1.5 text-sm font-bold"><Tag size={18} weight="duotone" aria-hidden="true" /> Coupon code <span className="font-semibold text-muted">(optional)</span></label>
            <div className="flex gap-2">
              <input
                id="coupon" className="field min-w-0 flex-1 uppercase placeholder:normal-case" placeholder="Enter code" maxLength={30} autoCapitalize="characters" autoComplete="off" spellCheck={false} enterKeyHint="done"
                value={couponInput} readOnly={Boolean(quote.couponCode)} aria-invalid={coupon.error ? "true" : undefined}
                onChange={(e) => { setCouponInput(e.target.value.replace(/\s/g, "")); setCoupon({ busy: false, error: "" }); }}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); applyCoupon(); } }}
              />
              {quote.couponCode
                ? <Button type="button" variant="outline" className="!px-5" onClick={removeCoupon}>Remove</Button>
                : <Button type="button" variant="sun" className="!px-5" busy={coupon.busy} onClick={applyCoupon}>Apply</Button>}
            </div>
            {coupon.error && <p role="alert" className="mt-1.5 text-sm font-bold text-danger">{coupon.error}</p>}
            {quote.couponCode && <p role="status" className="mt-1.5 text-sm font-bold text-success">Coupon applied. You save {rupees(quote.discountPaise)}.</p>}
          </div>

          {(printed || quote.totalPaise > 0) && (
            <p className="rounded-2xl bg-sky-soft p-3 text-sm font-bold">{printed ? printedCancelPolicy(quote.cancellationFeePaise) : printableRefundText(quote.returnPolicy)}</p>
          )}

          {ownedOrder && <Alert tone="success">You already own this. <Link to="/library" className="link">Open my library</Link></Alert>}
          {notice && <Alert>{notice}</Alert>}
          {saved && (
            <p role="status" className="rounded-2xl bg-sun-soft p-3 text-sm">
              Your order <strong className="break-all">{saved}</strong> is saved. <Link to={`/payment/result?order=${encodeURIComponent(saved)}`} className="link">Open it</Link> to pay later, or log in with this email and open My orders.
            </p>
          )}
          {failure && failure.code !== "INVALID_COUPON" && <Alert retryAfter={failure.retryAfter}>{failure.message}</Alert>}

          <PolicyNotice />

          {/* On phones the pay button stays in view while the form scrolls. */}
          <div className="sticky bottom-0 z-10 -mx-4 -mb-4 rounded-b-blob border-t-2 border-sun bg-surface px-4 pt-3 sm:static sm:m-0 sm:border-0 sm:p-0 [padding-bottom:max(0.5rem,env(safe-area-inset-bottom))] sm:[padding-bottom:0]">
            <Button variant="buy" size="lg" block busy={busy} disabled={status === "loading" || counting.busy}>
              <LockSimple size={22} weight="fill" aria-hidden="true" /> {payText}
            </Button>
            <p className="mt-1.5 text-center text-xs text-muted">{quote.totalPaise ? "Secure payment." : "Nothing to pay."} {after}</p>
          </div>
        </form>
      </div>

      <Recommendations like={likes} format={printed ? "physical" : "digital"} />
    </div>
  );
}
