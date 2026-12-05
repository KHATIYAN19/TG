/*
  EVERY CALL TO SHIPROCKET IS HERE, with its request and response field names, so there is one place to
  fix if their API differs. The paths and the webhook format are in Shiprocket's public docs; the request
  and response fields could not be read there (the docs are a script-only page), so check them with one
  real booking before relying on this.
  Calls made with real keys act on the real account: Shiprocket has no test mode.
*/
/* SHIPROCKET_API_URL may be the host alone (https://api-sandbox.shiprocket.in) or the full base: /v1/external is added when missing. */
const BASE = () => {
  const url = (process.env.SHIPROCKET_API_URL || "https://apiv2.shiprocket.in").trim().replace(/\/+$/, "");
  return /\/v1\/external$/.test(url) ? url : `${url}/v1/external`;
};
export const apiBase = () => BASE();
const TOKEN_MS = 9 * 24 * 3600_000; // theirs lasts 10 days
const TIMEOUT_MS = 20_000;

export const shiprocketConfigured = () => Boolean(process.env.SHIPROCKET_EMAIL && process.env.SHIPROCKET_PASSWORD);

export class ShiprocketError extends Error {
  /* sure = Shiprocket clearly said no. Otherwise we don't know whether it did what we asked. */
  constructor(message, { status = 0, sure = false } = {}) {
    super(String(message).slice(0, 300));
    this.name = "ShiprocketError";
    this.status = status;
    this.sure = sure;
  }
}

let session = null; // { token, until, account }

const reason = (data, status) => {
  if (status === 498) return "Shiprocket blocked this network (498 Access Denied). Its sandbox only answers IP addresses Shiprocket has approved: ask them to allow-list this server's IP.";
  const errors = data?.errors && Object.values(data.errors).flat().join(" ");
  return errors || data?.response?.data?.awb_assign_error || data?.message || `Shiprocket answered ${status}`;
};

const send = async (path, { method = "GET", body, token } = {}) => {
  let response;
  try {
    response = await fetch(`${BASE()}${path}`, {
      method,
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    throw new ShiprocketError(`Couldn't reach Shiprocket (${error.name === "TimeoutError" ? "it took too long" : "network problem"}).`);
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new ShiprocketError(reason(data, response.status), { status: response.status, sure: response.status >= 400 && response.status < 500 });
  return data;
};

const login = async () => {
  const data = await send("/auth/login", { method: "POST", body: { email: process.env.SHIPROCKET_EMAIL, password: process.env.SHIPROCKET_PASSWORD } });
  if (!data.token) throw new ShiprocketError("Shiprocket did not accept the API user's email and password.", { sure: true });
  session = { token: data.token, until: Date.now() + TOKEN_MS, account: process.env.SHIPROCKET_EMAIL };
  return session.token;
};

const call = async (path, options) => {
  if (!shiprocketConfigured()) throw new ShiprocketError("Shiprocket isn't set up on the server (SHIPROCKET_EMAIL and SHIPROCKET_PASSWORD).", { sure: true });
  const fresh = session && session.until > Date.now() && session.account === process.env.SHIPROCKET_EMAIL;
  try {
    return await send(path, { ...options, token: fresh ? session.token : await login() });
  } catch (error) {
    if (error.status !== 401 || !fresh) throw error;
    session = null;
    return send(path, { ...options, token: await login() });
  }
};

/* Some refusals arrive with HTTP 200. */
const no = (data, fallback) => new ShiprocketError(reason(data, 200) || fallback, { sure: true });

export const createOrder = async (payload) => {
  const data = await call("/orders/create/adhoc", { method: "POST", body: payload });
  if (!data.order_id || !data.shipment_id) throw no(data, "Shiprocket did not create the order.");
  return { orderId: String(data.order_id), shipmentId: String(data.shipment_id) };
};

export const courierRates = async ({ pickupPincode, deliveryPincode, weightKg }) => {
  const query = new URLSearchParams({ pickup_postcode: pickupPincode, delivery_postcode: deliveryPincode, weight: String(weightKg), cod: "0" });
  const data = await call(`/courier/serviceability/?${query}`);
  return (data.data?.available_courier_companies || []).map((c) => ({
    courierId: String(c.courier_company_id), name: c.courier_name, ratePaise: Math.round(Number(c.rate || 0) * 100),
    etd: c.etd || "", days: Number(c.estimated_delivery_days) || null, rating: Number(c.rating) || null,
  }));
};

export const ratesForOrder = async (shiprocketOrderId) => {
  const data = await call(`/courier/serviceability/?${new URLSearchParams({ order_id: shiprocketOrderId })}`);
  return (data.data?.available_courier_companies || []).map((c) => ({
    courierId: String(c.courier_company_id), name: c.courier_name, ratePaise: Math.round(Number(c.rate || 0) * 100),
    etd: c.etd || "", days: Number(c.estimated_delivery_days) || null, rating: Number(c.rating) || null,
  }));
};

export const assignAwb = async ({ shipmentId, courierId }) => {
  const data = await call("/courier/assign/awb", { method: "POST", body: { shipment_id: Number(shipmentId), ...(courierId ? { courier_id: Number(courierId) } : {}) } });
  const found = data.response?.data;
  if (!found?.awb_code) throw no(data, "Shiprocket did not give a tracking number.");
  return { awb: String(found.awb_code), courierName: found.courier_name || "", courierId: String(found.courier_company_id || courierId || "") };
};

export const requestPickup = async (shipmentId) => {
  const data = await call("/courier/generate/pickup", { method: "POST", body: { shipment_id: [Number(shipmentId)] } });
  if (data.pickup_status === 0) throw no(data, "The pickup was not booked.");
  return { scheduledFor: data.response?.pickup_scheduled_date || "" };
};

const DOCUMENTS = {
  label: ["/courier/generate/label", (p) => ({ shipment_id: [Number(p.shipmentId)] }), "label_url"],
  manifest: ["/manifests/generate", (p) => ({ shipment_id: [Number(p.shipmentId)] }), "manifest_url"],
  invoice: ["/orders/print/invoice", (p) => ({ ids: [Number(p.orderId)] }), "invoice_url"],
};

export const getDocument = async (type, ids) => {
  const [path, body, field] = DOCUMENTS[type];
  const data = await call(path, { method: "POST", body: body(ids) });
  if (!/^https:\/\//.test(data[field] || "")) throw no(data, `Shiprocket did not return the ${type}.`);
  return data[field];
};

export const cancelAwbs = (awbs) => call("/orders/cancel/shipment/awbs", { method: "POST", body: { awbs } });
export const cancelOrders = (orderIds) => call("/orders/cancel", { method: "POST", body: { ids: orderIds.map(Number) } });

export const trackAwb = async (awb) => {
  const data = await call(`/courier/track/awb/${encodeURIComponent(awb)}`);
  const t = data.tracking_data || {};
  const current = t.shipment_track?.[0] || {};
  return {
    awb, courierName: current.courier_name || "", status: current.current_status || "", etd: t.etd || current.edd || "",
    trackingUrl: t.track_url || "",
    scans: (t.shipment_track_activities || []).map((s) => ({ at: s.date, status: s["sr-status-label"] || s.status, text: s.activity, location: s.location })),
  };
};

export const pickupLocations = async () => {
  const data = await call("/settings/company/pickup");
  return (data.data?.shipping_address || []).map((a) => ({ name: a.pickup_location, pincode: String(a.pin_code || ""), city: a.city || "" }));
};
