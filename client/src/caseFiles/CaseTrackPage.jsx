import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { shopHttp, messageOf } from "./api";
import { rupees } from "./content";
import { CaseShell, HelpLine } from "./shared";
import { AddressCard, DeliveryTracker, PolicyNote, useLiveDelivery } from "./delivery.jsx";
import "./order.css";

/*
  CHECK ORDER DETAILS: the order id plus the email or mobile number used at checkout. Shows the order and its delivery progress
  (live, over a WebSocket). It can't change anything: the address and the downloads stay behind the private link in the email.
*/
export default function CaseTrackPage() {
  const [params] = useSearchParams();
  const [orderId, setOrderId] = useState(params.get("order") || "");
  const [contact, setContact] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [found, setFound] = useState(null); // { orderId, token, cases, ... delivery }
  const [mailNote, setMailNote] = useState("");
  const asking = useRef(false);

  const look = async (event) => {
    event?.preventDefault();
    if (asking.current) return;
    if (orderId.trim().length < 6) return setError("Enter your order ID (it is in your confirmation email).");
    if (contact.trim().length < 5) return setError("Enter the email address or mobile number you used to order.");
    asking.current = true;
    setBusy(true);
    setError("");
    setMailNote("");
    try {
      const { data } = await shopHttp.post("/track", { orderId: orderId.trim(), contact: contact.trim() });
      setFound(data.data);
    } catch (e) {
      setFound(null);
      setError(messageOf(e));
    }
    asking.current = false;
    setBusy(false);
  };

  const refresh = async () => {
    if (!found) return;
    try {
      const { data } = await shopHttp.post("/track", { orderId: found.orderId, contact: contact.trim() });
      setFound(data.data);
    } catch { /* the next look-up tells the buyer */ }
  };

  const live = useLiveDelivery({
    orderId: found?.orderId, token: found?.token, enabled: Boolean(found?.delivery), refresh,
    onChange: (delivery) => setFound((f) => (f ? { ...f, delivery } : f)),
  });

  useEffect(() => {
    if (params.get("order") && !found) document.getElementById("tk-contact")?.focus();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const resend = async () => {
    setMailNote("");
    try {
      await shopHttp.post("/track/resend", { orderId: found.orderId, contact: contact.trim() });
      setMailNote(`We've emailed the link to ${found.email}. Check your spam folder too.`);
    } catch (e) {
      setMailNote(messageOf(e));
    }
  };

  const d = found?.delivery;
  return (
    <CaseShell title="Check order details | Target Trek Cases" noindex>
      <div className="cf-wrap dl-lookup-wrap">
        <form className="dl-lookup" onSubmit={look} noValidate>
          <p className="dl-kicker">Target Trek Cases</p>
          <h1>Check order details</h1>
          <p className="dl-lead">Enter your order ID and the email address or mobile number you used when you ordered.</p>
          <div className="dl-grid">
            <div className="dl-field dl-field--wide">
              <label htmlFor="tk-order">Order ID</label>
              <input id="tk-order" value={orderId} onChange={(e) => setOrderId(e.target.value.trim())} placeholder="CASE_…" autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={60} />
            </div>
            <div className="dl-field dl-field--wide">
              <label htmlFor="tk-contact">Email or mobile number</label>
              <input id="tk-contact" value={contact} onChange={(e) => setContact(e.target.value)} placeholder="you@example.com or 10-digit mobile" autoComplete="email" autoCapitalize="none" spellCheck={false} maxLength={120} />
            </div>
          </div>
          {error && <p className="cf-error" role="alert" style={{ marginTop: 12 }}>{error}</p>}
          <div className="dl-actions">
            <button type="submit" className="cf-btn" disabled={busy}>{busy ? "Checking…" : "Check my order"}</button>
          </div>
        </form>

        {found && (
          <>
            <section className="dl-lookup" aria-labelledby="tk-found-h">
              <p className="dl-kicker">Order {found.orderId}</p>
              <h2 id="tk-found-h" style={{ fontSize: 22 }}>{found.cases.map((c) => c.title).join(" + ")}</h2>
              <p className="dl-summary">
                Paid <b>{rupees(found.amountPaise)}</b> · {found.paidAt ? new Date(found.paidAt).toLocaleDateString("en-IN", { dateStyle: "medium" }) : ""} · updates go to <b>{found.email}</b>
              </p>
              {found.blocked && <p className="cf-error" role="alert">This order has been turned off. Please contact support.</p>}
            </section>

            {d ? (
              <>
                {d.needsAddress ? (
                  <section className="dl-lookup" aria-labelledby="tk-addr-h">
                    <h2 id="tk-addr-h" style={{ fontSize: 22 }}>We still need your address</h2>
                    <p className="dl-lead">Your order is confirmed once you add your delivery address. The link is in the email we sent after your payment.</p>
                    <div className="dl-actions"><button type="button" className="cf-btn" onClick={resend}>Email me the address link</button></div>
                    {mailNote && <p className="dl-summary" role="status" style={{ marginTop: 10 }}>{mailNote}</p>}
                  </section>
                ) : (
                  <>
                    <DeliveryTracker delivery={d} live={live} orderId={found.orderId} />
                    <AddressCard address={d.address} />
                    <div className="dl-actions">
                      <button type="button" className="cf-btn cf-btn--ghost" onClick={resend}>Email me my order link</button>
                    </div>
                    {mailNote && <p className="dl-summary" role="status">{mailNote}</p>}
                  </>
                )}
              </>
            ) : (
              <section className="dl-lookup">
                <p>This order is a PDF download. Your files were emailed to <b>{found.email}</b>, and are on your private order page.</p>
                <PolicyNote orderId={found.orderId} compact />
              </section>
            )}
          </>
        )}
        <HelpLine />
        <p className="dl-or"><Link to="/cases">← Back to all cases</Link></p>
      </div>
    </CaseShell>
  );
}
