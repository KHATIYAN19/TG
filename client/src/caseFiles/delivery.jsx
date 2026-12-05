import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { API_ROOT } from "../arena/api";
import { getShop, messageOf, peekShop, shopHttp } from "./api";
import { SUPPORT_EMAIL } from "./CaseChrome.jsx";
import "./delivery.css";

/* Home delivery pieces shared by the order page, the "Check order details" page and the checkout. */

export const CASE_WS_URL = `${API_ROOT.replace(/^http/, "ws")}/ws/case-orders`;

export const STATES = [
  "Andaman and Nicobar Islands", "Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chandigarh", "Chhattisgarh",
  "Dadra and Nagar Haveli and Daman and Diu", "Delhi", "Goa", "Gujarat", "Haryana", "Himachal Pradesh", "Jammu and Kashmir", "Jharkhand",
  "Karnataka", "Kerala", "Ladakh", "Lakshadweep", "Madhya Pradesh", "Maharashtra", "Manipur", "Meghalaya", "Mizoram", "Nagaland", "Odisha",
  "Puducherry", "Punjab", "Rajasthan", "Sikkim", "Tamil Nadu", "Telangana", "Tripura", "Uttar Pradesh", "Uttarakhand", "West Bengal",
];

export const POLICY_SHORT = "No cancellations and no refunds. A replacement is sent only if the item is wrong or damaged: email us a video of you opening the parcel.";

/* The shop's delivery setting, from the same cached answer the shop page uses (so it costs no extra request). */
export function useDeliveryInfo() {
  const [info, setInfo] = useState(() => peekShop("/")?.delivery || { mode: "digital", shippingPaise: 0, freeAbovePaise: 0, includePdf: true });
  useEffect(() => {
    let alive = true;
    getShop("/").then((d) => alive && d?.delivery && setInfo(d.delivery)).catch(() => {});
    return () => { alive = false; };
  }, []);
  return info;
}

export const replacementMail = (orderId) =>
  `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(`Replacement: order ${orderId}`)}&body=${encodeURIComponent(`Order ID: ${orderId}\n\nWhat is wrong with the item:\n\n(Please attach the video of you opening the parcel.)`)}`;

export function PolicyNote({ orderId, compact = false }) {
  return (
    <aside className={`dl-policy${compact ? " dl-policy--compact" : ""}`} aria-label="Cancellation and replacement policy">
      <b>No cancellation · No refund</b>
      <p>
        A <b>replacement</b> is sent only if the item you receive is <b>wrong or damaged</b>. Record a video of you opening the parcel (the unboxing) and email it to us with your order ID
        {orderId ? (
          <>
            {" "}
            — <a href={replacementMail(orderId)}>email the video</a>.
          </>
        ) : (
          <> at {SUPPORT_EMAIL}.</>
        )}
      </p>
    </aside>
  );
}

/*
  Live status. Opens the order's WebSocket and calls onChange(delivery) every time the server reports a change. Reconnects by itself,
  and asks again every minute in case a message was missed (a server restart, or another server instance handled the change).
*/
export function useLiveDelivery({ orderId, token, enabled = true, onChange, refresh }) {
  const [state, setState] = useState("connecting"); // connecting | live | offline
  const change = useRef(onChange);
  const again = useRef(refresh);
  change.current = onChange;
  again.current = refresh;

  useEffect(() => {
    if (!enabled || !orderId || !token || typeof WebSocket === "undefined") return undefined;
    let closedByUs = false, retry = 0, retryTimer, socket;
    const connect = () => {
      setState("connecting");
      socket = new WebSocket(CASE_WS_URL);
      socket.onopen = () => socket.send(JSON.stringify({ type: "watch", orderId, token }));
      socket.onmessage = (event) => {
        let frame;
        try { frame = JSON.parse(event.data); } catch { return; }
        if (frame.type === "ready") { retry = 0; setState("live"); }
        if (frame.type === "order" && frame.delivery) change.current?.(frame.delivery);
      };
      socket.onclose = () => {
        setState("offline");
        if (!closedByUs) retryTimer = setTimeout(connect, Math.min(30000, 1500 * 2 ** retry++));
      };
      socket.onerror = () => socket.close();
    };
    connect();
    const poll = setInterval(() => { if (!document.hidden) again.current?.(); }, 60000);
    return () => { closedByUs = true; clearTimeout(retryTimer); clearInterval(poll); socket?.close(); };
  }, [orderId, token, enabled]);

  return state;
}

const when = (d) => (d ? new Date(d).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "");
const day = (d) => (d ? new Date(d).toLocaleDateString("en-IN", { dateStyle: "medium" }) : "");

/* ------------------------------------------------------------ the tracker */
export function DeliveryTracker({ delivery, live, orderId }) {
  const { steps, step, label, shipments, events, hold, holdReason, stage } = delivery;
  const problem = ["delivery_failed", "returning", "returned"].includes(stage);
  return (
    <section className="dl-track" aria-labelledby="dl-track-h">
      <div className="dl-track-head">
        <div>
          <p className="dl-kicker">Delivery status</p>
          <h2 id="dl-track-h">{label}</h2>
        </div>
        {live && (
          <span className={`dl-live dl-live--${live}`} role="status">
            <i aria-hidden="true" />
            {live === "live" ? "Live" : live === "connecting" ? "Connecting…" : "Updating every minute"}
          </span>
        )}
      </div>

      {hold && <p className="dl-banner dl-banner--wait">Your order is on hold{holdReason ? `: ${holdReason}` : ""}. We&apos;ll email you when it moves.</p>}
      {problem && <p className="dl-banner dl-banner--fail">We had a problem delivering this parcel. Check your email, or write to us and we&apos;ll sort it out.</p>}

      <ol className="dl-steps" aria-label="Progress">
        {steps.map((name, i) => (
          <li key={name} className={i < step ? "done" : i === step ? "now" : ""} aria-current={i === step ? "step" : undefined}>
            <span aria-hidden="true">{i < step || stage === "delivered" ? "✓" : i + 1}</span>
            <b>{name}</b>
          </li>
        ))}
      </ol>

      {shipments.map((s) => (
        <div key={s.id} className="dl-ship">
          <div>
            <b>{s.kind === "replacement" ? `Replacement parcel${s.reason ? ` · ${s.reason}` : ""}` : shipments.length > 1 ? `Parcel ${s.id.slice(1)}` : "Your parcel"}</b>
            <span>{s.label}</span>
          </div>
          <dl>
            {s.courier && <div><dt>Delivery partner</dt><dd>{s.courier}</dd></div>}
            {s.awb && <div><dt>Tracking number</dt><dd><code>{s.awb}</code></dd></div>}
            {s.etd && s.status !== "delivered" && <div><dt>Expected by</dt><dd>{day(s.etd)}</dd></div>}
            {s.deliveredAt && <div><dt>Delivered</dt><dd>{when(s.deliveredAt)}</dd></div>}
          </dl>
          {s.trackingUrl && s.status !== "delivered" && (
            <a className="cf-btn cf-btn--ghost" href={s.trackingUrl} target="_blank" rel="noopener noreferrer">
              Track on the courier&apos;s site ↗
            </a>
          )}
        </div>
      ))}

      {events.length > 0 && (
        <details className="dl-events" open={events.length <= 4}>
          <summary>Order history ({events.length})</summary>
          <ul>
            {events.map((e, i) => (
              <li key={i}>
                <time>{when(e.at)}</time>
                <span>{e.text}</span>
                {e.location && <small>{e.location}</small>}
              </li>
            ))}
          </ul>
        </details>
      )}
      <PolicyNote orderId={orderId} compact />
    </section>
  );
}

/* ------------------------------------------------------------ the address form */
const EMPTY = { name: "", phone: "", line1: "", line2: "", landmark: "", city: "", state: "", pincode: "" };
const digits = (v, n) => v.replace(/\D/g, "").slice(-n);

export function AddressForm({ orderId, token, initial, prefill, editing = false, onSaved, onCancel }) {
  const [form, setForm] = useState({ ...EMPTY, ...(prefill || {}), ...(initial || {}) });
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [lookedUp, setLookedUp] = useState("");
  const submitting = useRef(false);

  const set = (name, value) => {
    setForm((f) => ({ ...f, [name]: value }));
    setErrors((e) => (e[name] ? { ...e, [name]: "" } : e));
  };

  /* A 6-digit pincode fills in the city and state (a convenience: if it fails the buyer types them). */
  useEffect(() => {
    const pin = form.pincode;
    if (!/^[1-9]\d{5}$/.test(pin) || pin === lookedUp) return;
    setLookedUp(pin);
    shopHttp.get(`/pincode/${pin}`).then(({ data }) => {
      const found = data?.data;
      if (!found) return;
      setForm((f) => (f.pincode === pin ? { ...f, city: f.city || found.city, state: f.state || STATES.find((s) => s.toLowerCase() === found.state.toLowerCase()) || f.state } : f));
    }).catch(() => {});
  }, [form.pincode, lookedUp]);

  const check = () => {
    const e = {};
    if (form.name.trim().length < 2) e.name = "Enter the name of the person who will receive it";
    if (!/^[6-9]\d{9}$/.test(digits(form.phone, 10))) e.phone = "Enter a valid 10-digit mobile number";
    if (form.line1.trim().length < 5) e.line1 = "Enter your house / flat number and street";
    if (form.city.trim().length < 2) e.city = "Enter your city";
    if (!STATES.includes(form.state)) e.state = "Choose your state";
    if (!/^[1-9]\d{5}$/.test(form.pincode)) e.pincode = "Enter a valid 6-digit pincode";
    return e;
  };

  const submit = async (event) => {
    event.preventDefault();
    if (submitting.current) return;
    const found = check();
    setErrors(found);
    const first = Object.keys(found)[0];
    if (first) return document.getElementById(`dl-${first}`)?.focus();
    submitting.current = true;
    setBusy(true);
    setProblem("");
    try {
      const { data } = await shopHttp.post(`/orders/${encodeURIComponent(orderId)}/address`, { token, ...form, phone: digits(form.phone, 10) });
      onSaved(data.data);
    } catch (error) {
      setProblem(messageOf(error));
    }
    submitting.current = false;
    setBusy(false);
  };

  const field = (name, label, props = {}) => (
    <div className={`dl-field${errors[name] ? " dl-field--bad" : ""}${props.wide ? " dl-field--wide" : ""}`}>
      <label htmlFor={`dl-${name}`}>{label}</label>
      {props.select ? (
        <select id={`dl-${name}`} value={form[name]} onChange={(e) => set(name, e.target.value)} autoComplete="address-level1" aria-invalid={Boolean(errors[name])}>
          <option value="">Choose your state</option>
          {STATES.map((s) => <option key={s}>{s}</option>)}
        </select>
      ) : (
        <input id={`dl-${name}`} value={form[name]} onChange={(e) => set(name, props.digits ? e.target.value.replace(/\D/g, "").slice(0, props.digits) : e.target.value)} aria-invalid={Boolean(errors[name])} maxLength={props.max || 150} {...props.input} />
      )}
      {errors[name] && <small role="alert">{errors[name]}</small>}
    </div>
  );

  return (
    <form className="dl-form" onSubmit={submit} noValidate aria-labelledby="dl-form-h">
      <h2 id="dl-form-h">{editing ? "Change your delivery address" : "Where should we send it?"}</h2>
      <p className="dl-lead">{editing ? "You can change this until your parcel is handed to the courier." : "Add your address and confirm. Your order is confirmed as soon as we have it."}</p>
      <div className="dl-grid">
        {field("name", "Receiver's full name", { input: { autoComplete: "name" }, max: 80 })}
        {field("phone", "Mobile number", { input: { type: "tel", inputMode: "numeric", autoComplete: "tel-national", placeholder: "10-digit number" }, max: 16 })}
        {field("pincode", "Pincode", { digits: 6, input: { inputMode: "numeric", autoComplete: "postal-code", placeholder: "6 digits" } })}
        {field("city", "City", { input: { autoComplete: "address-level2" }, max: 60 })}
        {field("state", "State", { select: true })}
        {field("line1", "House / flat no., street, area", { wide: true, input: { autoComplete: "address-line1" } })}
        {field("line2", "More address details (optional)", { wide: true, input: { autoComplete: "address-line2" }, max: 100 })}
        {field("landmark", "Landmark (optional)", { wide: true, max: 80 })}
      </div>
      {problem && <p className="cf-error" role="alert">{problem}</p>}
      <div className="dl-actions">
        <button type="submit" className="cf-btn" disabled={busy}>{busy ? "Saving…" : editing ? "Save address" : "Confirm my order"}</button>
        {editing && <button type="button" className="cf-btn cf-btn--ghost" onClick={onCancel} disabled={busy}>Cancel</button>}
      </div>
      <PolicyNote orderId={orderId} compact />
    </form>
  );
}

export function AddressCard({ address, onEdit }) {
  if (!address) return null;
  return (
    <section className="dl-address" aria-labelledby="dl-addr-h">
      <h3 id="dl-addr-h">Delivering to</h3>
      <p>
        <b>{address.name}</b>
        <br />
        {address.line1}
        {address.line2 && <><br />{address.line2}</>}
        {address.landmark && <><br />Near {address.landmark}</>}
        <br />
        {address.city}, {address.state} {address.pincode}
        <br />
        Mobile {address.phone}
      </p>
      {onEdit && <button type="button" className="dl-link" onClick={onEdit}>Change address</button>}
    </section>
  );
}

export function TrackLink({ className = "", children = "Check order details" }) {
  return <Link className={className} to="/cases/track">{children}</Link>;
}

/* Re-read the order when the socket is not connected (pages call this from useLiveDelivery's refresh). */
export const useStable = (fn) => {
  const ref = useRef(fn);
  ref.current = fn;
  return useCallback((...args) => ref.current(...args), []);
};

/* Static copy says "Nothing is shipped." Where the shop delivers to your door, say so instead. */
export const forMode = (text, physical) => (physical ? String(text).replace(/Nothing is shipped\./, "A printed kit is delivered to your address after you add it.") : text);

/* ------------------------------------------------------------ "How long to my pincode?" */
const PIN_KEY = "cf-pin";
const dayWord = (n) => `${n} ${n === 1 ? "day" : "days"}`;
const arrival = (min, max) => {
  const from = new Date(Date.now() + (min + 1) * 86400000); // +1: it leaves the next working day
  const to = new Date(Date.now() + (max + 1) * 86400000);
  const f = (d) => d.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
  return min === max ? f(from) : `${f(from)} – ${f(to)}`;
};

/* Shown only where the shop delivers to the door. The server asks Shiprocket and keeps the answer, so repeats are instant. */
export function DeliveryChecker({ compact = false }) {
  const info = useDeliveryInfo();
  const [pin, setPin] = useState(() => { try { return localStorage.getItem(PIN_KEY) || ""; } catch { return ""; } });
  const [state, setState] = useState({ status: "idle" }); // idle | loading | ok | none | error
  const seq = useRef(0);

  const check = useCallback(async (value) => {
    if (!/^[1-9]\d{5}$/.test(value)) return setState({ status: "error", message: "Enter a valid 6-digit pincode." });
    const mine = ++seq.current;
    setState({ status: "loading" });
    try { localStorage.setItem(PIN_KEY, value); } catch { /* private mode: fine */ }
    try {
      const { data } = await shopHttp.get(`/delivery-time/${value}`);
      if (mine !== seq.current) return;
      const d = data.data;
      setState(d.serviceable ? { status: "ok", min: d.minDays || 3, max: d.maxDays || d.minDays || 3 } : { status: "none" });
    } catch (e) {
      if (mine === seq.current) setState({ status: "error", message: messageOf(e, "We couldn't check just now. Please try again.") });
    }
  }, []);

  if (info.mode !== "physical") return null;
  return (
    <form className={`dl-check${compact ? " dl-check--compact" : ""}`} onSubmit={(e) => { e.preventDefault(); check(pin); }} aria-label="Check delivery time">
      <p className="dl-check-title"><span aria-hidden="true">🚚</span> Check delivery time</p>
      <div className="dl-check-row">
        <input value={pin} onChange={(e) => { setPin(e.target.value.replace(/\D/g, "").slice(0, 6)); if (state.status !== "idle") setState({ status: "idle" }); }} inputMode="numeric" autoComplete="postal-code" placeholder="Enter your pincode" maxLength={6} aria-label="Delivery pincode" />
        <button type="submit" disabled={state.status === "loading"}>{state.status === "loading" ? "Checking…" : "Check"}</button>
      </div>
      <div className="dl-check-out" role="status" aria-live="polite">
        {state.status === "ok" && (
          <p className="dl-check-ok">
            <b>✓ Delivery in {state.min === state.max ? dayWord(state.min) : `${state.min}–${dayWord(state.max)}`}</b>
            <span>Expected around {arrival(state.min, state.max)}{info.shippingPaise ? "" : " · Free delivery"}</span>
          </p>
        )}
        {state.status === "none" && <p className="dl-check-no"><b>Sorry, we can&apos;t deliver to {pin} yet.</b><span>Write to us and we&apos;ll see what we can do.</span></p>}
        {state.status === "error" && <p className="dl-check-err">{state.message}</p>}
      </div>
    </form>
  );
}
