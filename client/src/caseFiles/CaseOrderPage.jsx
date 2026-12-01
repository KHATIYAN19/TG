import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { shopHttp, messageOf } from "./api";
import { fileSize, rupees } from "./content";
import { CaseShell, Notice } from "./shared";
import { SUPPORT_EMAIL } from "./CaseChrome.jsx";

/* While the bank is still confirming, ask again a few times on our own. */
const RETRY_MS = [3000, 4000, 6000, 8000, 12000, 15000];

export default function CaseOrderPage() {
  const { orderId } = useParams();
  const [params] = useSearchParams();
  const token = params.get("token") || "";

  const [order, setOrder] = useState(null);
  const [error, setError] = useState(null);
  const [checking, setChecking] = useState(false);
  const attempt = useRef(0);
  const timer = useRef(null);
  const alive = useRef(true);

  const check = useCallback(async () => {
    clearTimeout(timer.current);
    setChecking(true);
    try {
      const { data } = await shopHttp.post(`/orders/${encodeURIComponent(orderId)}/status`, { token });
      if (!alive.current) return;
      setOrder(data.data);
      setError(null);
      // "none" gets two quick looks too: a UPI payment can take a few seconds to show up.
      const { status, progress } = data.data;
      const limit = progress === "processing" ? RETRY_MS.length : 2;
      if (status === "PENDING" && attempt.current < limit) timer.current = setTimeout(check, RETRY_MS[attempt.current++]);
    } catch (e) {
      if (alive.current) setError({ missing: e.response?.status === 404, message: messageOf(e) });
    }
    if (alive.current) setChecking(false);
  }, [orderId, token]);

  useEffect(() => {
    alive.current = true;
    attempt.current = 0;
    check();
    return () => {
      alive.current = false;
      clearTimeout(timer.current);
    };
  }, [check]);

  const again = (
    <button type="button" className="cf-btn" onClick={check} disabled={checking}>
      {checking ? "Checking…" : "Check again"}
    </button>
  );

  return (
    <CaseShell title="Your order | Target Trek Cases" noindex>
      {!order ? (
        <Notice
          title={!error ? "Checking your payment…" : error.missing ? "Order not found" : "We couldn't check your order"}
          action={error && !error.missing ? again : error ? <Link className="cf-btn" to="/cases">See all cases</Link> : null}
        >
          {error?.message || "Please keep this page open."}
        </Notice>
      ) : (
        <div className="cf-wrap cf-order">
          <OrderState order={order} token={token} again={again} />
          {error && (
            <p className="cf-error" role="alert">
              {error.message}
            </p>
          )}
          <dl className="cf-receipt">
            {order.cases.map((c, i) => (
              <div key={i}>
                <dt>{c.title}</dt>
                <dd>{rupees(c.pricePaise)}</dd>
              </div>
            ))}
            {order.discountPaise > 0 && (
              <div className="cf-saving">
                <dt>Offer discount</dt>
                <dd>−{rupees(order.discountPaise)}</dd>
              </div>
            )}
            <div className="cf-total">
              <dt>{order.status === "PAID" ? "Paid" : "Total"}</dt>
              <dd>{rupees(order.amountPaise)}</dd>
            </div>
            <div>
              <dt>Order ID</dt>
              <dd>{order.orderId}</dd>
            </div>
          </dl>
          <p className="cf-fine">
            Need help? Write to <a href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(`Case file order ${order.orderId}`)}`}>{SUPPORT_EMAIL}</a> with your order ID.
          </p>
        </div>
      )}
    </CaseShell>
  );
}

function OrderState({ order, token, again }) {
  if (order.status === "PAID" && order.blocked) {
    return (
      <Banner tone="fail" mark="!" title="Downloads are turned off">
        Downloads for this order are no longer available. If you think this is a mistake, please contact us.
      </Banner>
    );
  }
  if (order.status === "PAID") {
    return (
      <>
        <Banner tone="ok" mark="✓" title={order.cases.length > 1 ? "Payment successful. The cases are yours." : "Payment successful. The case is yours."}>
          Download your files below. We&apos;re also emailing this private page to {order.email}. Please don&apos;t share the link.
        </Banner>
        <Downloads order={order} token={token} />
      </>
    );
  }
  const slugs = order.cases.map((c) => c.slug).filter(Boolean);
  const retry = slugs.length > 0 && (
    <Link className="cf-btn cf-btn--ghost" to={`/cases/checkout?cases=${slugs.join(",")}`}>
      Try paying again
    </Link>
  );
  if (order.status === "PENDING" && order.progress === "processing") {
    return (
      <Banner tone="wait" mark="…" title="We're confirming your payment" actions={again}>
        Your bank hasn&apos;t confirmed it yet. Please don&apos;t pay again. If it goes through, your files appear here and we email you the link.
      </Banner>
    );
  }
  if (order.status === "PENDING") {
    return (
      <Banner tone="wait" mark="?" title="Payment not completed" actions={<>{again}{retry}</>}>
        We haven&apos;t received a payment for this order. If money left your account, don&apos;t pay again: check again in a few minutes.
      </Banner>
    );
  }
  return (
    <Banner tone="fail" mark="✕" title="Payment failed" actions={<>{retry}{again}</>}>
      This payment didn&apos;t go through, so no files were unlocked. If money was deducted, banks usually return it within a few
      working days. If it doesn&apos;t come back, contact us with your order ID.
    </Banner>
  );
}

function Banner({ tone, mark, title, actions, children }) {
  return (
    <div className={`cf-banner cf-banner--${tone}`} role="status">
      <span aria-hidden="true">{mark}</span>
      <h1>{title}</h1>
      <p>{children}</p>
      {actions && <div className="cf-actions">{actions}</div>}
    </div>
  );
}

function Downloads({ order, token }) {
  const [busy, setBusy] = useState("");
  const [problem, setProblem] = useState("");

  const download = async (file) => {
    setBusy(file.id);
    setProblem("");
    try {
      const { data } = await shopHttp.post(`/orders/${encodeURIComponent(order.orderId)}/download`, { token, fileId: file.id });
      // Uploaded PDFs arrive as attachments, so this page stays put. A linked file opens in its own place.
      window.location.assign(data.data.url);
    } catch (e) {
      setProblem(messageOf(e));
    }
    setBusy("");
  };

  const several = order.cases.length > 1;

  return (
    <section aria-labelledby="cf-dl-h">
      <h2 id="cf-dl-h">Your files</h2>
      {order.cases.map((c, i) => (
        <div key={i}>
          {several && <h3 className="cf-dl-case">{c.title}</h3>}
          {!c.files.length && <p>These files are being updated. Please check back shortly or contact us.</p>}
          <ul className="cf-downloads">
            {c.files.map((file) => (
              <li key={file.id}>
                <div>
                  <strong>{file.title}</strong>
                  <span>{file.external ? "Opens a file link" : ["PDF", fileSize(file.size)].filter(Boolean).join(" · ")}</span>
                  {file.kind === "solution" && <span className="cf-spoiler">Contains spoilers. Open only when stuck or finished.</span>}
                </div>
                <button type="button" className="cf-btn" onClick={() => download(file)} disabled={busy === file.id} aria-label={`${file.external ? "Open" : "Download"} ${file.title}, ${c.title}`}>
                  {busy === file.id ? "Preparing…" : file.external ? "Open" : "Download"}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ))}
      {problem && (
        <p className="cf-error" role="alert">
          {problem}
        </p>
      )}
    </section>
  );
}
