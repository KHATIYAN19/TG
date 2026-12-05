import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { runCheckout } from "../payment/checkoutRunner";
import { trackPurchase } from "../lib/metaPixel";
import { shopHttp, messageOf } from "./api";
import { fileSize, rupees } from "./content";
import { CaseShell, Notice, HelpLine } from "./shared";
import { SUPPORT_EMAIL } from "./CaseChrome.jsx";
import { sized } from "./evidence.jsx";
import { AddressCard, AddressForm, DeliveryTracker, PolicyNote, TrackLink, useLiveDelivery } from "./delivery.jsx";
import "./order.css";

/* While the bank is still confirming, ask again a few times on our own. */
const RETRY_MS = [3000, 4000, 6000, 8000, 12000, 15000];

/*
  THE BUYER'S PRIVATE ORDER PAGE: success with downloads, or a failed / unfinished payment with "Retry payment".
  `?failed=1` only changes the wording right after the payment window reported a failure; the server decides the rest.
*/
export default function CaseOrderPage() {
  const { orderId } = useParams();
  const [params, setParams] = useSearchParams();
  const token = params.get("token") || "";
  const justFailed = params.get("failed") === "1";

  const [order, setOrder] = useState(null);
  const [error, setError] = useState(null);
  const [checking, setChecking] = useState(false);
  const attempt = useRef(0);
  const timer = useRef(null);
  const alive = useRef(true);
  const url = `/orders/${encodeURIComponent(orderId)}`;

  const check = useCallback(
    async (payload) => {
      clearTimeout(timer.current);
      setChecking(true);
      try {
        const { data } = await shopHttp.post(`/orders/${encodeURIComponent(orderId)}/status`, { token, ...(payload ? { payload } : {}) });
        if (!alive.current) return;
        setOrder(data.data);
        setError(null);
        // "none" gets two quick looks too: a UPI payment can take a few seconds to show up.
        const { status, progress } = data.data;
        const limit = progress === "processing" ? RETRY_MS.length : 2;
        if (status === "PENDING" && attempt.current < limit) timer.current = setTimeout(() => check(), RETRY_MS[attempt.current++]);
      } catch (e) {
        if (alive.current) setError({ missing: e.response?.status === 404, message: messageOf(e) });
      }
      if (alive.current) setChecking(false);
    },
    [orderId, token]
  );

  useEffect(() => {
    alive.current = true;
    attempt.current = 0;
    check();
    return () => {
      alive.current = false;
      clearTimeout(timer.current);
    };
  }, [check]);

  /* Meta pixel Purchase for a Meta-ad sale. Same event id as the server's Conversions API send (`purchase_<orderId>`), so Meta counts it once;
     the order carries its own attribution, so this works after the payment-gateway redirect. trackPurchase also never fires twice per order. */
  useEffect(() => {
    const t = order?.track;
    if (!t || order.status !== "PAID" || t.platform !== "meta" || t.consent === false) return;
    trackPurchase({
      orderId: order.orderId,
      amount: order.amountPaise / 100,
      currency: order.currency || "INR",
      bookIds: order.cases.map((c) => c.id).filter(Boolean),
      title: order.cases.map((c) => c.title).join(" + "),
      attribution: t,
    });
  }, [order]);

  /* Home delivery: the server pushes every change over a WebSocket; the page also re-reads once a minute in case one was missed. */
  const quiet = useCallback(async () => {
    try {
      const { data } = await shopHttp.post(`/orders/${encodeURIComponent(orderId)}/status`, { token });
      if (alive.current) setOrder(data.data);
    } catch { /* the next try, or the buyer's refresh, will show it */ }
  }, [orderId, token]);
  const live = useLiveDelivery({
    orderId, token, enabled: Boolean(order?.physical && order?.status === "PAID" && !order?.blocked), refresh: quiet,
    onChange: (delivery) => setOrder((o) => (o ? { ...o, delivery } : o)),
  });

  const forgetFailure = () => {
    if (justFailed) setParams({ token }, { replace: true });
  };

  return (
    <CaseShell title="Your order | Target Trek Cases" noindex>
      {!order ? (
        <Notice
          title={!error ? "Checking your payment…" : error.missing ? "Order not found" : "We couldn't check your order"}
          action={
            error && !error.missing ? (
              <button type="button" className="cf-btn" onClick={() => check()} disabled={checking}>
                {checking ? "Checking…" : "Try again"}
              </button>
            ) : error ? (
              <Link className="cf-btn" to="/cases">
                See all cases
              </Link>
            ) : null
          }
        >
          {error?.message || "Please keep this page open."}
        </Notice>
      ) : (
        <div className="cf-wrap or">
          {order.status === "PAID" && !order.blocked ? (
            <Success order={order} token={token} url={url} live={live} orderId={orderId} onDelivery={(delivery) => setOrder((o) => ({ ...o, delivery }))} />
          ) : (
            <Unpaid
              order={order}
              token={token}
              url={url}
              justFailed={justFailed}
              checking={checking}
              check={check}
              onRetrying={() => {
                clearTimeout(timer.current);
                attempt.current = 0;
              }}
              forgetFailure={forgetFailure}
            />
          )}
          {error && (
            <p className="cf-error" role="alert">
              {error.message}
            </p>
          )}
          <Receipt order={order} />
          <HelpLine />
          {order.status === "PAID" && !order.blocked && <MoreCases bought={order.cases} />}
        </div>
      )}
    </CaseShell>
  );
}

/* ------------------------------------------------------------ paid */
function Success({ order, token, url, live, orderId, onDelivery }) {
  const several = order.cases.length > 1;
  const [busy, setBusy] = useState("");
  const [started, setStarted] = useState(() => new Set());
  const [problem, setProblem] = useState("");
  const [copied, setCopied] = useState("");
  const [editing, setEditing] = useState(false);
  const delivery = order.physical ? order.delivery : null;
  const hasFiles = order.cases.some((c) => c.files.length);
  const [params] = useSearchParams();

  /* The email's "Add address" button lands here: bring the form into view. */
  useEffect(() => {
    if (delivery?.needsAddress || params.get("step") === "address") document.getElementById("dl-address-section")?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [delivery?.needsAddress]); // eslint-disable-line react-hooks/exhaustive-deps

  const download = async (file) => {
    setBusy(file.id);
    setProblem("");
    try {
      const { data } = await shopHttp.post(`${url}/download`, { token, fileId: file.id });
      setStarted((before) => new Set(before).add(file.id));
      // Uploaded PDFs arrive as attachments, so this page stays put. A linked file opens in its own place.
      window.location.assign(data.data.url);
    } catch (e) {
      setProblem(messageOf(e));
    }
    setBusy("");
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied("Link copied. Keep it private.");
    } catch {
      setCopied("Copying isn't allowed here. Bookmark this page instead.");
    }
  };

  return (
    <>
      <header className="or-win">
        <div className="or-confetti" aria-hidden="true">
          {Array.from({ length: 18 }, (_, i) => (
            <i key={i} style={{ "--x": `${(i * 37) % 100}%`, "--d": `${(i % 6) * 0.18}s`, "--r": `${(i * 53) % 360}deg` }} />
          ))}
        </div>
        <span className="or-seal" aria-hidden="true">
          <svg viewBox="0 0 52 52">
            <path d="m14 27 8 8 16-17" />
          </svg>
        </span>
        <p className="or-stamp">{several ? "Cases unlocked" : "Case unlocked"}</p>
        <h1>Payment successful</h1>
        {delivery ? (
          <p>
            {delivery.needsAddress ? "One last step: add your delivery address to confirm your order." : delivery.stage === "delivered" ? "Your kit has been delivered. Enjoy, detective!" : "Your order is confirmed and on its way to you."} We&apos;re also emailing updates to <b>{order.email}</b>.
          </p>
        ) : (
          <p>
            {several ? "Your cases are" : "Your case is"} ready, detective. We&apos;re also emailing this page to <b>{order.email}</b>.
          </p>
        )}
        {delivery ? (
          <a className="cf-btn or-jump" href="#dl-address-section">
            {delivery.needsAddress ? "📍 Add delivery address" : "📦 Track my delivery"}
          </a>
        ) : (
          <a className="cf-btn or-jump" href="#or-files">
            ⬇ Download your files
          </a>
        )}
      </header>

      {delivery && (
        <div id="dl-address-section">
          {delivery.needsAddress || editing ? (
            <AddressForm
              orderId={orderId}
              token={token}
              initial={delivery.address}
              prefill={delivery.prefill}
              editing={editing}
              onCancel={() => setEditing(false)}
              onSaved={(next) => { onDelivery(next); setEditing(false); }}
            />
          ) : (
            <>
              <DeliveryTracker delivery={delivery} live={live} orderId={order.orderId} />
              <AddressCard address={delivery.address} onEdit={delivery.canEditAddress ? () => setEditing(true) : null} />
              <p className="or-copied"><TrackLink className="dl-link">Check order details with your order ID</TrackLink></p>
            </>
          )}
        </div>
      )}

      {hasFiles && (
      <section id="or-files" aria-labelledby="or-files-h">
        <h2 id="or-files-h">Your files</h2>
        {order.cases.map((c, i) => (
          <article key={i} className="or-pack">
            <div className="or-pack-head">
              <span className="or-cover" style={{ background: c.tone || "#a3261d" }}>
                {c.cover && <img src={sized(c.cover, 240)} alt="" />}
              </span>
              <div>
                <h3>{c.title}</h3>
                <p>
                  {c.files.length} {c.files.length === 1 ? "file" : "files"} ready
                </p>
              </div>
            </div>
            {!c.files.length && <p className="or-wait">These files are being updated. Please check back shortly or contact us.</p>}
            <ul>
              {c.files.map((file) => {
                const solution = file.kind === "solution";
                return (
                  <li key={file.id} className={solution ? "or-file or-file--seal" : "or-file"}>
                    <span className="or-file-ic" aria-hidden="true">
                      {solution ? "🔒" : "📁"}
                    </span>
                    <div>
                      <small>{solution ? "Open last" : "Start here"}</small>
                      <strong>{file.title}</strong>
                      <span>{file.external ? "Opens a file link" : ["PDF", fileSize(file.size)].filter(Boolean).join(" · ")}</span>
                      {solution && <em>Spoilers inside. Open only when stuck or finished.</em>}
                    </div>
                    <button
                      type="button"
                      className={`cf-btn${solution ? " cf-btn--ghost" : ""}`}
                      onClick={() => download(file)}
                      disabled={busy === file.id}
                      aria-label={`${file.external ? "Open" : "Download"} ${file.title}, ${c.title}`}
                    >
                      {busy === file.id ? "Preparing…" : started.has(file.id) ? "✓ Get again" : file.external ? "Open" : "⬇ Download"}
                    </button>
                  </li>
                );
              })}
            </ul>
          </article>
        ))}
        {problem && (
          <p className="cf-error" role="alert">
            {problem}
          </p>
        )}
      </section>
      )}

      <section className="or-keep" aria-labelledby="or-keep-h">
        <h2 id="or-keep-h">Keep this page</h2>
        <p>{delivery ? "This private link is how you update your address and follow your delivery." : "This private link is how you get your files again."} Please don&apos;t share it.</p>
        <button type="button" className="cf-btn cf-btn--ghost cf-btn--block" onClick={copyLink}>
          🔗 Copy my download link
        </button>
        <p className="or-copied" role="status">
          {copied}
        </p>
      </section>

      {delivery && <PolicyNote orderId={order.orderId} />}

      {hasFiles && (
      <section aria-labelledby="or-next-h">
        <h2 id="or-next-h">Now, investigate</h2>
        <ol className="or-steps">
          <li>
            <b>Download both files</b>
            <span>Save them to your phone or computer.</span>
          </li>
          <li>
            <b>Open the case file</b>
            <span>Print it, or read it on a bigger screen, and gather your team.</span>
          </li>
          <li>
            <b>Keep the other one closed</b>
            <span>Hints and the solution wait until you are stuck or sure.</span>
          </li>
        </ol>
      </section>
      )}
    </>
  );
}

/* ------------------------------------------------------------ not paid (or downloads turned off) */
function Unpaid({ order, token, url, justFailed, checking, check, onRetrying, forgetFailure }) {
  const [retrying, setRetrying] = useState(false);
  const [message, setMessage] = useState("");
  const busy = useRef(false);

  /* Coming back with the phone's back button restores the old page: let the buyer tap again. */
  useEffect(() => {
    const restored = (event) => {
      if (!event.persisted) return;
      busy.current = false;
      setRetrying(false);
    };
    window.addEventListener("pageshow", restored);
    return () => window.removeEventListener("pageshow", restored);
  }, []);

  if (order.status === "PAID" && order.blocked) {
    return (
      <Banner tone="fail" mark="!" title="Downloads are turned off">
        Downloads for this order are no longer available. If you think this is a mistake, please contact us.
      </Banner>
    );
  }

  const slugs = order.cases.map((c) => c.slug).filter(Boolean);
  const fresh = slugs.length ? `/cases/checkout?cases=${slugs.join(",")}` : "/cases";
  const confirming = order.status === "PENDING" && order.progress === "processing";
  const failed = order.status === "FAILED" || justFailed;

  const retry = async () => {
    if (busy.current) return;
    busy.current = true;
    setRetrying(true);
    setMessage("");
    onRetrying(); // stop the background re-checks while the payment window is open
    try {
      // The server asks the gateway about the last attempt first, then hands back the same payment.
      const { data } = await shopHttp.post(`${url}/retry`, { token });
      if (data.data.status === "PAID") {
        await check();
      } else {
        const result = await runCheckout({
          checkout: data.data.checkout,
          theme: "#a3261d",
          name: "Target Trek Cases",
          description: order.cases.length > 1 ? `${order.cases.length} cases` : order.cases[0].title,
          onPaid: async (payload) => {
            forgetFailure();
            await check(payload);
            return { status: "paid" };
          },
        });
        if (result.status === "redirect") return; // leaving this page: stay busy
        if (result.status === "failed") setMessage(`Payment failed: ${result.message} You can retry.`);
        if (result.status === "dismissed") setMessage("The payment window was closed before the payment finished. You can retry.");
      }
    } catch (e) {
      setMessage(e.response || e.request ? messageOf(e) : e.message);
      if (["PAYMENT_PROCESSING", "RETRY_UNAVAILABLE"].includes(e.response?.data?.code)) await check();
    }
    busy.current = false;
    setRetrying(false);
  };

  const actions = (
    <>
      {order.canRetry && (
        <button type="button" className="cf-btn cf-btn--block or-retry" onClick={retry} disabled={retrying || checking}>
          {retrying ? "Opening payment…" : `↻ Retry payment · ${rupees(order.amountPaise)}`}
        </button>
      )}
      {!order.canRetry && !confirming && (
        <Link className="cf-btn cf-btn--block or-retry" to={fresh}>
          Start a new checkout
        </Link>
      )}
      <button type="button" className="cf-btn cf-btn--ghost cf-btn--block" onClick={() => check()} disabled={retrying || checking}>
        {checking ? "Checking…" : "I already paid: check again"}
      </button>
      {order.canRetry && (
        <Link className="or-change" to={fresh}>
          Change my order
        </Link>
      )}
    </>
  );

  const note = message && (
    <p className="cf-error" role="alert">
      {message}
    </p>
  );

  if (confirming) {
    return (
      <Banner tone="wait" mark="…" title="We're confirming your payment" actions={actions} note={note}>
        Your bank hasn&apos;t confirmed it yet. Please don&apos;t pay again. If it goes through, your files appear here and we email you
        the link.
      </Banner>
    );
  }
  return (
    <Banner tone={failed ? "fail" : "wait"} mark={failed ? "✕" : "?"} title={failed ? "Payment failed" : "Payment not completed"} actions={actions} note={note}>
      {failed ? "This payment didn't go through, so your files are still locked." : "We haven't received a payment for this order yet."}{" "}
      {order.canRetry ? "Retry below: your cases are saved, no need to type your details again." : "Start a new checkout to try again."}
      <span className="or-safe">
        Money left your account? Don&apos;t pay again. Tap “check again” after a few minutes, or email {SUPPORT_EMAIL}.
      </span>
    </Banner>
  );
}

function Banner({ tone, mark, title, actions, note, children }) {
  return (
    <div className={`or-banner or-banner--${tone}`}>
      <span className="or-mark" aria-hidden="true">
        {mark}
      </span>
      <h1 role="status">{title}</h1>
      <p>{children}</p>
      {note}
      {actions && <div className="or-actions">{actions}</div>}
    </div>
  );
}

function Receipt({ order }) {
  return (
    <dl className="or-receipt">
      {order.cases.map((c, i) => (
        <div key={i}>
          <dt>{c.title}</dt>
          <dd>{rupees(c.pricePaise)}</dd>
        </div>
      ))}
      {order.discountPaise > 0 && (
        <div className="or-saving">
          <dt>Offer discount</dt>
          <dd>−{rupees(order.discountPaise)}</dd>
        </div>
      )}
      {order.physical && (
        <div>
          <dt>Delivery</dt>
          <dd>{order.shippingPaise ? rupees(order.shippingPaise) : "Free"}</dd>
        </div>
      )}
      <div className="or-total">
        <dt>{order.status === "PAID" ? "Paid" : "Total"}</dt>
        <dd>{rupees(order.amountPaise)}</dd>
      </div>
      <div className="or-id">
        <dt>Order ID</dt>
        <dd>{order.orderId}</dd>
      </div>
    </dl>
  );
}

/* After a purchase: what else is on the desk. */
function MoreCases({ bought }) {
  const [others, setOthers] = useState([]);
  const owned = bought.map((c) => c.title).join("|");
  useEffect(() => {
    shopHttp
      .get("/")
      .then(({ data }) => setOthers(data.data.filter((c) => !owned.split("|").includes(c.title)).slice(0, 3)))
      .catch(() => {}); // extra: the page is complete without it
  }, [owned]);
  if (!others.length) return null;
  return (
    <section className="or-more" aria-labelledby="or-more-h">
      <h2 id="or-more-h">Your next case is waiting</h2>
      <ul>
        {others.map((c) => (
          <li key={c.slug}>
            <Link to={`/cases/${c.slug}`}>
              <span className="or-cover" style={{ background: c.tone }}>
                {c.cover && <img src={sized(c.cover.url, 240)} alt="" loading="lazy" />}
              </span>
              <span>
                <b>{c.title}</b>
                <small>{c.tagline}</small>
                <i>{rupees(c.pricePaise)}</i>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
