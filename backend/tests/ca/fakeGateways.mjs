/*
  In-process stand-ins for the Razorpay, Cashfree and PayU servers (tests only). The REAL adapters in
  services/payments run against these; only the network is replaced. Nothing leaves the machine.
  Import this BEFORE anything that imports axios or razorpay.
*/
import axios from "axios";
import crypto from "node:crypto";
import http from "node:http";
import https from "node:https";
import { createRequire } from "node:module";

/* The Razorpay library loads its own (CommonJS) copy of axios, so both copies are replaced. */
const cjsAxios = createRequire(import.meta.url)("axios");

/* SAFETY NET: any real outgoing connection (except to this computer) fails the test loudly. */
export const blocked = [];
for (const lib of [http, https]) {
  const real = lib.request;
  lib.request = function (...args) {
    const first = args[0];
    const host = typeof first === "string" ? new URL(first).hostname : first?.hostname || first?.host || "localhost";
    if (!/^(127\.0\.0\.1|localhost|::1|\[::1\])(:\d+)?$/.test(String(host))) {
      blocked.push(String(host));
      throw new Error(`blocked outgoing request to ${host}`);
    }
    return real.apply(this, args);
  };
}

export const gw = {
  orders: new Map(), // gatewayOrderId -> { gateway, amountPaise, payments: [], refunds: [] }
  refundCalls: [], // every refund request that reached a gateway
  refundMode: "ok", // "ok" | "timeout" | "timeoutButDone" | "refuse"
  down: false,
  n: 0,
};

const order = (id) => gw.orders.get(id);
const byPayment = (paymentId) => [...gw.orders.values()].find((o) => o.payments.some((p) => p.id === paymentId));

/* The student pays (or fails) in the gateway's window. */
export const pay = (gatewayOrderId, { amountPaise, status = "success" } = {}) => {
  const o = order(gatewayOrderId);
  const id = `pay_${++gw.n}`;
  o.payments.push({ id, amountPaise: amountPaise ?? o.amountPaise, status });
  return id;
};

export const razorpaySignature = (orderId, paymentId) =>
  crypto.createHmac("sha256", process.env.RAZORPAY_KEY_SECRET).update(`${orderId}|${paymentId}`).digest("hex");

export const settleRefund = (refundId, status = "processed") => {
  for (const o of gw.orders.values()) for (const r of o.refunds) if (r.ourId === refundId) r.status = status;
};

const refundAt = (o, ourId, amountPaise) => {
  gw.refundCalls.push({ gateway: o.gateway, ourId, amountPaise });
  if (gw.refundMode === "refuse") return { refused: true };
  if (gw.refundMode === "timeout") return { timeout: true };
  let r = o.refunds.find((x) => x.ourId === ourId);
  if (!r) {
    r = { id: `rf_${++gw.n}`, ourId, amountPaise, status: "pending" };
    o.refunds.push(r);
  }
  return gw.refundMode === "timeoutButDone" ? { timeout: true } : { r };
};

/* ---------- Razorpay and Cashfree both use axios ---------- */
const fakeAdapter = async (config) => {
  const url = new URL(config.url.startsWith("http") ? config.url : `${config.baseURL || ""}${config.url}`);
  const body = typeof config.data === "string" && config.data.startsWith("{") ? JSON.parse(config.data) : config.data || {};
  const method = config.method.toUpperCase();
  const ok = (data) => ({ data, status: 200, statusText: "OK", headers: {}, config, request: {} });
  const fail = (status, data) => {
    throw new axios.AxiosError("gateway error", "ERR_BAD_REQUEST", config, {}, { data, status, headers: {}, config, statusText: "" });
  };
  const timeout = () => { throw new axios.AxiosError("timeout of 15000ms exceeded", "ECONNABORTED", config, {}); };
  if (gw.down) timeout();
  const path = url.pathname;
  let m;

  if (url.hostname === "api.razorpay.com") {
    const params = body && typeof body === "object" ? body : Object.fromEntries(new URLSearchParams(body));
    const entity = (o, p) => ({ id: p.id, order_id: o.id, amount: p.amountPaise, currency: "INR", status: p.status === "success" ? "captured" : p.status, method: "upi" });
    const refundEntity = (r) => ({ id: r.id, receipt: r.ourId, amount: r.amountPaise, status: r.status });
    if (method === "POST" && path === "/v1/orders") {
      const id = `order_${++gw.n}`;
      gw.orders.set(id, { id, gateway: "razorpay", amountPaise: Number(params.amount), payments: [], refunds: [] });
      return ok({ id, amount: Number(params.amount), currency: params.currency });
    }
    if ((m = /^\/v1\/orders\/([^/]+)\/payments$/.exec(path))) return ok({ items: order(m[1]).payments.map((p) => entity(order(m[1]), p)) });
    if (method === "GET" && (m = /^\/v1\/payments\/([^/]+)$/.exec(path))) {
      const o = byPayment(m[1]);
      return ok(entity(o, o.payments.find((p) => p.id === m[1])));
    }
    if ((m = /^\/v1\/payments\/([^/]+)\/refunds$/.exec(path))) return ok({ items: byPayment(m[1]).refunds.map(refundEntity) });
    if (method === "POST" && (m = /^\/v1\/payments\/([^/]+)\/refund$/.exec(path))) {
      const result = refundAt(byPayment(m[1]), params.receipt, Number(params.amount));
      if (result.refused) fail(400, { error: { code: "BAD_REQUEST_ERROR", description: "The refund amount is invalid" } });
      if (result.timeout) timeout();
      return ok(refundEntity(result.r));
    }
  }

  if (url.hostname === "sandbox.cashfree.com") {
    if (method === "POST" && path === "/pg/orders") {
      gw.orders.set(body.order_id, { id: body.order_id, gateway: "cashfree", amountPaise: Math.round(body.order_amount * 100), payments: [], refunds: [], request: body });
      return ok({ payment_session_id: `session_${++gw.n}` });
    }
    if ((m = /^\/pg\/orders\/([^/]+)\/payments$/.exec(path))) {
      return ok(order(m[1]).payments.map((p) => ({ cf_payment_id: p.id, payment_status: p.status === "success" ? "SUCCESS" : "FAILED", payment_amount: p.amountPaise / 100, payment_currency: "INR" })));
    }
    const view = (r) => ({ cf_refund_id: r.id, refund_id: r.ourId, refund_status: r.status === "processed" ? "SUCCESS" : r.status === "failed" ? "CANCELLED" : "PENDING" });
    if ((m = /^\/pg\/orders\/([^/]+)\/refunds$/.exec(path))) {
      if (method === "GET") return ok(order(m[1]).refunds.map(view));
      const result = refundAt(order(m[1]), body.refund_id, Math.round(body.refund_amount * 100));
      if (result.refused) fail(400, { message: "refund not allowed" });
      if (result.timeout) timeout();
      return ok(view(result.r));
    }
  }
  throw new Error(`fake gateway: unexpected ${method} ${url}`);
};
axios.defaults.adapter = fakeAdapter;
cjsAxios.defaults.adapter = fakeAdapter;

/* ---------- PayU uses fetch ---------- */
export const payuFetch = async (url, init) => {
  if (gw.down) throw new Error("network down");
  const p = new URLSearchParams(init.body);
  const command = p.get("command");
  const expected = crypto.createHash("sha512").update(`${process.env.PAYU_KEY}|${command}|${p.get("var1")}|${process.env.PAYU_SALT}`).digest("hex");
  if (p.get("hash") !== expected) return new Response(JSON.stringify({ status: 0, msg: "bad hash" }));
  const json = (data) => new Response(JSON.stringify(data), { status: 200 });

  if (command === "verify_payment") {
    const txnid = p.get("var1");
    const o = order(txnid);
    const hit = o?.payments.at(-1);
    return json({ transaction_details: hit ? { [txnid]: { status: hit.status === "success" ? "success" : "failure", amt: (hit.amountPaise / 100).toFixed(2), mihpayid: hit.id, mode: "UPI" } } : {} });
  }
  if (command === "cancel_refund_transaction") {
    const result = refundAt(byPayment(p.get("var1")), p.get("var2"), Math.round(Number(p.get("var3")) * 100));
    if (result.refused) return json({ status: 0, msg: "Refund failed" });
    if (result.timeout) throw new Error("socket hang up");
    return json({ status: 1, request_id: result.r.id });
  }
  if (command === "check_action_status") {
    const id = p.get("var1");
    const r = [...gw.orders.values()].flatMap((o) => o.refunds).find((x) => x.id === id);
    return json({ transaction_details: { [id]: r ? { 1: { status: r.status === "processed" ? "success" : r.status === "failed" ? "failure" : "pending" } } : {} } });
  }
  return json({ status: 0 });
};
/* PayU's checkout is a form the browser posts, so the test registers the order the way PayU would see it. */
export const payuOrder = (fields) =>
  gw.orders.set(fields.txnid, { id: fields.txnid, gateway: "payu", amountPaise: Math.round(Number(fields.amount) * 100), payments: [], refunds: [] });
