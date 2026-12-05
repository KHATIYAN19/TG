import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { runCheckout } from "../payment/checkoutRunner";
import { gatewayLabel } from "../payment/gatewayConfig";
import { getAttribution } from "../lib/attribution";
import { trackInitiateCheckout } from "../lib/metaPixel";
import { shopHttp, messageOf } from "./api";
import { rupees } from "./content";
import { MAX_CART, offerGroups, offerTitle, quote } from "./pricing";
import { CaseShell, Notice, HelpLine } from "./shared";
import { DeliveryChecker, PolicyNote } from "./delivery.jsx";
import "./checkout.css";

/* A full page load on purpose: the address carries the buyer's private token, and trackers check it only when a page loads. */
const openOrder = (orderId, token, failed = false) => window.location.assign(`/cases/order/${encodeURIComponent(orderId)}?token=${token}${failed ? "&failed=1" : ""}`);

const FIELDS = [
  {
    name: "name", label: "Full name", placeholder: "Your name",
    input: { type: "text", autoComplete: "name", maxLength: 80, enterKeyHint: "next" },
    check: (v) => (v.trim().length < 2 ? "Enter your name" : ""),
  },
  {
    name: "email", label: "Email address", placeholder: "you@example.com", hint: "Your order link and updates are sent here.",
    input: { type: "email", autoComplete: "email", inputMode: "email", autoCapitalize: "none", spellCheck: false, maxLength: 120, enterKeyHint: "next" },
    check: (v) => (/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim()) ? "" : "Enter a valid email address"),
  },
  {
    name: "phone", label: "Mobile number", placeholder: "10-digit number", prefix: "+91", hint: "Needed for the payment.",
    input: { type: "tel", autoComplete: "tel-national", inputMode: "numeric", maxLength: 16, enterKeyHint: "next" },
    check: (v) => (/^[6-9]\d{9}$/.test(v) ? "" : "Enter a valid 10-digit mobile number"),
  },
];

/* A laptop or desktop with a mouse: the whole form is on screen and there is no keyboard to make room for. Phones and iPads are not. */
const isLarge = () => window.matchMedia("(min-width: 900px) and (hover: hover) and (pointer: fine)").matches;

/* The pay button that is on screen: the bar at the bottom, or the one in the summary. */
const visiblePayButton = () => [...document.querySelectorAll('button[type="submit"][form="co-form"]')].find((b) => b.offsetParent !== null);

/* "+91 98765 43210" filled in by the phone becomes 9876543210 */
const cleanPhone = (value) => {
  const digits = value.replace(/\D/g, "");
  return (digits.length > 10 ? digits.replace(/^(91|0)/, "") : digits).slice(0, 10);
};

export default function CaseCheckoutPage() {
  const [params, setParams] = useSearchParams();
  const [shop, setShop] = useState(null); // { cases, offer, gateway }
  const [loadError, setLoadError] = useState("");
  const [form, setForm] = useState({ name: "", email: "", phone: "" });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [started, setStarted] = useState(null); // { orderId, token } of the last attempt
  const paying = useRef(false); // stops a double tap from making two orders
  const [errors, setErrors] = useState({});
  const [typing, setTyping] = useState(false); // a field is focused: the phone's keyboard is (about to be) open
  const typingTimer = useRef(0);

  /* Paying from the bar at the bottom must not leave the explanation somewhere off screen. */
  const problemBox = useRef(null);
  useEffect(() => {
    if (problem) problemBox.current?.scrollIntoView({ block: "center" });
  }, [problem]);

  /* With the keyboard open, bring the field being typed in to the top of the screen, (the pay bar stays visible, just compact). */
  const onFormFocus = (event) => {
    if (!event.target.matches?.("input")) return;
    if (isLarge()) return; // the page stays exactly where it is
    clearTimeout(typingTimer.current);
    setTyping(true);
    const field = event.target;
    // wait for the keyboard to finish opening, then scroll again as the screen has shrunk
    [60, 350].forEach((ms) => setTimeout(() => field.isConnected && field.scrollIntoView({ block: "start", behavior: "smooth" }), ms));
  };
  /* Enter (or the keyboard's Next) goes to the next field, and from the last one to the pay button. */
  const onFormKeyDown = (event) => {
    if (event.key !== "Enter" || event.isComposing || !event.target.matches?.("input")) return;
    event.preventDefault();
    const inputs = [...event.currentTarget.querySelectorAll("input")];
    const next = inputs[inputs.indexOf(event.target) + 1];
    if (next) next.focus();
    else visiblePayButton()?.focus();
  };
  const onFormBlur = () => {
    clearTimeout(typingTimer.current);
    typingTimer.current = setTimeout(() => setTyping(false), 150); // the next field's focus cancels this
  };
  useEffect(() => () => clearTimeout(typingTimer.current), []);

  /* `fresh` skips the browser's one-minute copy, after the server says prices moved. */
  const load = useCallback((fresh = false) => {
    setLoadError("");
    return shopHttp
      .get("/", fresh ? { params: { t: Date.now() } } : undefined)
      .then(({ data }) => setShop({ cases: data.data, offer: data.offer, gateway: data.payment?.gateway || "", delivery: data.delivery || { mode: "digital" } }))
      .catch((e) => setLoadError(messageOf(e, "We couldn't load the checkout.")));
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  /* Coming back with the phone's back button restores the old page: let the buyer pay again. */
  useEffect(() => {
    const restored = (event) => {
      if (!event.persisted) return;
      paying.current = false;
      setBusy(false);
    };
    window.addEventListener("pageshow", restored);
    return () => window.removeEventListener("pageshow", restored);
  }, []);

  /* The cart lives in the address, so a reload or the back button keeps it. */
  const asked = params.get("cases") || "";
  const chosen = useMemo(() => {
    const bySlug = new Map((shop?.cases || []).map((c) => [c.slug, c]));
    return [...new Set(asked.split(",").filter(Boolean))].map((s) => bySlug.get(s)).filter(Boolean).slice(0, MAX_CART);
  }, [asked, shop]);

  const setCart = (slugs) => {
    setProblem("");
    setParams(slugs.length ? { cases: slugs.join(",") } : {}, { replace: true, preventScrollReset: true });
  };
  const add = (slug) => setCart([...chosen.map((c) => c.slug), slug]);
  const remove = (slug) => setCart(chosen.map((c) => c.slug).filter((s) => s !== slug));

  if (!shop) {
    return (
      <CaseShell title="Checkout | Target Trek Cases" noindex>
        <Notice
          title={loadError ? "That didn't load" : "Opening checkout…"}
          action={loadError && <button type="button" className="cf-btn" onClick={() => load()}>Try again</button>}
        >
          {loadError}
        </Notice>
      </CaseShell>
    );
  }

  const { offer, cases } = shop;
  // the name comes from the server (its PAYMENT_GATEWAY setting), never from this website's own variables
  const secureBy = shop.gateway ? `Secure checkout by ${gatewayLabel(shop.gateway)}` : "Secure checkout";
  const others = cases.filter((c) => !chosen.includes(c));
  const physical = shop.delivery?.mode === "physical";
  const price = quote(chosen.map((c) => c.pricePaise), offer, shop.delivery);
  const count = chosen.length;

  /* How close the buyer is to the (next) discount, and what it would take off. */
  const offerState = (() => {
    if (!offer?.enabled || !count) return null;
    const groups = offerGroups(count, offer);
    const maxed = !offer.repeat && groups >= 1;
    const have = maxed ? offer.size : count % offer.size;
    const need = offer.size - have;
    const canReach = !maxed && need <= others.length && count + need <= MAX_CART;
    return { groups, need, have: groups && have === 0 ? offer.size : have, canReach };
  })();

  const pay = async (event) => {
    event.preventDefault();
    if (paying.current || !count) return;
    const found = Object.fromEntries(FIELDS.map((f) => [f.name, f.check(form[f.name])]).filter(([, message]) => message));
    setErrors(found);
    const first = Object.keys(found)[0];
    if (first) {
      // Take the buyer to what needs fixing (the bar at the bottom can be far from it).
      const field = document.getElementById(`co-${first}`);
      if (isLarge()) {
        field?.focus(); // moves the page only if the field is out of sight
      } else {
        field?.scrollIntoView({ block: "start", behavior: "smooth" });
        field?.focus({ preventScroll: true });
      }
      return;
    }
    paying.current = true;
    trackInitiateCheckout({ id: chosen[0].slug, price: price.totalPaise / 100, currency: "INR" });
    setBusy(true);
    setProblem("");
    try {
      const { data } = await shopHttp.post("/orders", {
        slugs: chosen.map((c) => c.slug),
        ...form,
        expectedTotalPaise: price.totalPaise,
        attribution: getAttribution(),
      });
      const { orderId, token, checkout } = data.data;
      setStarted({ orderId, token });
      const result = await runCheckout({
        checkout,
        theme: "#a3261d",
        name: "Target Trek Cases",
        description: count > 1 ? `${count} cases` : chosen[0].title,
        prefill: { name: form.name, email: form.email, contact: form.phone },
        onPaid: async (payload) => {
          // The server confirms with Razorpay. If this call fails, the order page checks again.
          await shopHttp.post(`/orders/${orderId}/status`, { token, payload }).catch(() => {});
          openOrder(orderId, token);
          return { status: "redirect" };
        },
      });
      if (result.status === "redirect") return; // leaving this page: stay busy
      // A failed payment gets its own page, with a Retry button that reopens this same payment.
      if (result.status === "failed") return openOrder(orderId, token, true);
      setProblem("The payment window was closed before the payment finished. You can try again.");
    } catch (error) {
      const code = error.response?.data?.code;
      if (code === "PRICE_CHANGED" || code === "CASE_UNAVAILABLE") await load(true);
      setProblem(error.response || error.request ? messageOf(error) : error.message);
    }
    paying.current = false;
    setBusy(false);
  };

  const countLabel = `${count} ${count === 1 ? "case" : "cases"}`;

  const change = (name, value) => {
    setForm((f) => ({ ...f, [name]: name === "phone" ? cleanPhone(value) : value }));
    setErrors((e) => (e[name] ? { ...e, [name]: "" } : e));
  };

  return (
    <CaseShell title="Checkout | Target Trek Cases" noindex barSpace={count > 0}>
      <div className={`cf-wrap co${typing ? " co--typing" : ""}`}>
        <header className="co-head">
          <Link to="/cases" className="co-back">
            ← All cases
          </Link>
          <h1>Checkout</h1>
          <p>🔒 {secureBy} · {physical ? "Delivered to your door" : "Instant Delivery"}</p>
        </header>

        <div className={`co-grid${count ? "" : " co-grid--empty"}`}>
          <div className="co-main">
            <section className="co-card" aria-labelledby="co-order-h">
              <h2 id="co-order-h">
                {count ? "Your order" : "Choose a case"}
                {count > 0 && <small>{countLabel}</small>}
              </h2>

              {count > 0 && (
                <ul className="co-lines">
                  {chosen.map((c) => (
                    <CaseLine key={c.slug} item={c}>
                      <button type="button" className="co-remove" onClick={() => remove(c.slug)} disabled={busy} aria-label={`Remove ${c.title}`}>
                        Remove
                      </button>
                    </CaseLine>
                  ))}
                </ul>
              )}

              {!count && !others.length && <p className="co-muted">No cases are on sale right now. Please check back soon.</p>}

              {offerState && (offerState.groups > 0 || offerState.canReach) && (
                <div className={`co-offer${offerState.groups ? " co-offer--won" : ""}`} role="status">
                  <p>
                    {offerState.groups > 0 && <strong>🎉 You save {rupees(price.discountPaise)}. </strong>}
                    {offerState.canReach && (
                      <>
                        Add <b>{offerState.need} more</b> to get {offerState.groups ? "another " : ""}
                        <b>{offer.type === "free" ? "1 free" : `${rupees(offer.amountPaise)} off`}</b>.
                      </>
                    )}
                  </p>
                  <i aria-hidden="true">
                    <b style={{ width: `${(offerState.have / offer.size) * 100}%` }} />
                  </i>
                </div>
              )}

              {others.length > 0 && (
                <>
                  {count > 0 && (
                    <h3 className="co-more-h">
                      Add another case
                      {offer?.enabled && <span>{offerTitle(offer, rupees)}</span>}
                    </h3>
                  )}
                  <ul className="co-lines co-lines--more">
                    {others.map((c) => (
                      <CaseLine key={c.slug} item={c} linked>
                        <button type="button" className="co-add" onClick={() => add(c.slug)} disabled={busy || count >= MAX_CART} aria-label={`Add ${c.title}`}>
                          + Add
                        </button>
                      </CaseLine>
                    ))}
                  </ul>
                </>
              )}
            </section>

            {count > 0 && (
              <section className="co-card" aria-labelledby="co-details-h">
                <h2 id="co-details-h">Your details</h2>
                <p className="co-muted">No account or password needed.</p>
                <form id="co-form" onSubmit={pay} onKeyDown={onFormKeyDown} onFocus={onFormFocus} onBlur={onFormBlur} noValidate>
                  {FIELDS.map((f) => (
                    <div key={f.name} className={`co-field${errors[f.name] ? " co-field--bad" : ""}`}>
                      <label htmlFor={`co-${f.name}`}>{f.label}</label>
                      <div className="co-input">
                        {f.prefix && <span aria-hidden="true">{f.prefix}</span>}
                        <input
                          {...f.input}
                          id={`co-${f.name}`}
                          name={f.name}
                          placeholder={f.placeholder}
                          required
                          value={form[f.name]}
                          onChange={(e) => change(f.name, e.target.value)}
                          aria-invalid={Boolean(errors[f.name])}
                          aria-describedby={errors[f.name] || f.hint ? `co-${f.name}-note` : undefined}
                        />
                      </div>
                      {(errors[f.name] || f.hint) && (
                        <small id={`co-${f.name}-note`} role={errors[f.name] ? "alert" : undefined}>
                          {errors[f.name] || f.hint}
                        </small>
                      )}
                    </div>
                  ))}
                </form>
              </section>
            )}
          </div>

          {count > 0 && (
            <aside className="co-side">
              <section className="co-card co-summary" aria-labelledby="co-sum-h">
                <h2 id="co-sum-h">Payment summary</h2>
                <dl>
                  <div>
                    <dt>Price ({countLabel})</dt>
                    <dd>{rupees(price.subtotalPaise)}</dd>
                  </div>
                  {price.discountPaise > 0 && (
                    <div className="co-saving">
                      <dt>Offer discount</dt>
                      <dd>−{rupees(price.discountPaise)}</dd>
                    </div>
                  )}
                  {physical && (
                    <div className={price.shippingPaise ? "" : "co-saving"}>
                      <dt>Delivery</dt>
                      <dd>{price.shippingPaise ? rupees(price.shippingPaise) : "Free"}</dd>
                    </div>
                  )}
                  <div className="co-total">
                    <dt>Total to pay</dt>
                    <dd>{rupees(price.totalPaise)}</dd>
                  </div>
                </dl>

                {problem && (
                  <div ref={problemBox} className="cf-error" role="alert">
                    {problem}
                    {started && (
                      <>
                        {" "}
                        If money left your account,{" "}
                        <button type="button" onClick={() => openOrder(started.orderId, started.token)}>
                          check your order
                        </button>
                        .
                      </>
                    )}
                  </div>
                )}

                <button type="submit" form="co-form" className="cf-btn cf-btn--block co-paybtn" disabled={busy}>
                  {busy ? "Starting payment…" : `🔒 Pay ${rupees(price.totalPaise)}`}
                </button>

                <ul className="co-points">
                  {physical ? (
                    <>
                      <li>Printed case kit delivered to your address</li>
                      <li>You add your address right after paying</li>
                      {shop.delivery.includePdf && <li>PDF files included too</li>}
                    </>
                  ) : (
                    <>
                      <li>Instant Delivery</li>
                      <li>Includes Case File and Hint File</li>
                    </>
                  )}
                  <li>UPI · Cards · Net banking</li>
                </ul>
                {physical && <DeliveryChecker compact />}
                {physical && <PolicyNote compact />}
                <p className="co-secure">🔒 Secure checkout{shop.gateway && ` by ${gatewayLabel(shop.gateway)}`}</p>
              </section>

              <HelpLine />
              <p className="co-legal">
                By paying you agree to our <Link to="/terms-of-service">Terms</Link> and <Link to="/refund-policy">Refund Policy</Link>. See our{" "}
                <Link to="/privacy-policy">Privacy Policy</Link> for how your details are used.
              </p>
            </aside>
          )}
        </div>
      </div>

      {/* Phones: always on screen, however far the page is scrolled. Submitting runs the same checks. */}
      {count > 0 && (
        <div className={`co-bar${typing ? " co-bar--typing" : ""}`}>
          <p aria-live="polite">
            <strong>{rupees(price.totalPaise)}</strong>
            <span>
              {countLabel}
              {price.discountPaise > 0 && ` · saved ${rupees(price.discountPaise)}`}
            </span>
            <span>🔒 {secureBy}</span>
          </p>
          <button type="submit" form="co-form" className="cf-btn" disabled={busy}>
            {busy ? "Starting…" : "Pay now"}
          </button>
        </div>
      )}
    </CaseShell>
  );
}

function CaseLine({ item, linked = false, children }) {
  return (
    <li className="co-line">
      <div className="co-pic" style={{ background: item.tone }}>
        {item.cover?.url && <img src={item.cover.url} alt="" loading="lazy" width="68" height="85" />}
      </div>
      <div className="co-text">
        {linked ? <Link to={`/cases/${item.slug}`}>{item.title}</Link> : <strong>{item.title}</strong>}
        <span>{[item.levelName, item.players && `${item.players} players`, item.duration].filter(Boolean).join(" · ")}</span>
        <div className="co-line-foot">
          <b>{rupees(item.pricePaise)}</b>
          {children}
        </div>
      </div>
    </li>
  );
}
