/*
  PAYMENT CONFIG  -  the only file that reads payment env variables.
  ==================================================================

  1. WHICH GATEWAY  (cashfree | razorpay | payu)
       <PRODUCT>_PAYMENT_GATEWAY   e.g. ARENA_PAYMENT_GATEWAY=razorpay   (per-product override)
       PAYMENT_GATEWAY             global default
       (legacy alias: MEMORY_PAYMENT_GATEWAY)
       default: cashfree

  2. CREDENTIALS  (one set per gateway, test or live keys, whichever you put in)
       CASHFREE_APP_ID, CASHFREE_SECRET_KEY, CASHFREE_ENV (sandbox | production), CASHFREE_API_VERSION
       RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET
       PAYU_KEY, PAYU_SALT, PAYU_MODE (test | production)

     A product can have its OWN Razorpay account:
       <PRODUCT>_RAZORPAY_KEY_ID, <PRODUCT>_RAZORPAY_KEY_SECRET, <PRODUCT>_RAZORPAY_WEBHOOK_SECRET
       e.g. KIDS_RAZORPAY_KEY_ID for the kids store (thedoodle).
     If ANY of the three is set, only that set is used: the two accounts are never mixed, so an incomplete
     set means "not configured". If none is set, the product uses the shared RAZORPAY_* keys.

  3. TEST OR LIVE  is read from the gateway's own variable, so the mode can never disagree with the keys:
       Cashfree: CASHFREE_ENV  (production = live, sandbox = test)
       PayU:     PAYU_MODE     (production = live, otherwise test)
       Razorpay: the key prefix (rzp_live_ = live, rzp_test_ = test)

  PRODUCT is one of: BOOKS, ARENA, MEMORIES  (any new product can be added without touching this file).
*/

export const GATEWAY_IDS = ["cashfree", "razorpay", "payu"];
const productKey = (product) => String(product || "").trim().toUpperCase();

/*
  RECURRING BILLING GATEWAY  (subscriptions: "charge now, then every month")
       <PRODUCT>_SUBSCRIPTION_PAYMENT_GATEWAY   e.g. REFERRAL_SUBSCRIPTION_PAYMENT_GATEWAY=cashfree   (per-product override)
       SUBSCRIPTION_PAYMENT_GATEWAY             razorpay | cashfree    (global; blank = follow the normal gateway)
  Only used when a NEW subscription starts. Each subscription remembers the gateway it was created on and is charged,
  checked and cancelled there, so changing this variable never touches subscriptions that already exist.
*/
export const subscriptionGatewayId = (product) => {
  const p = productKey(product);
  return String(first(`${p}_SUBSCRIPTION_PAYMENT_GATEWAY`, "SUBSCRIPTION_PAYMENT_GATEWAY")).toLowerCase();
};

const env = (name) => String(process.env[name] ?? "").trim();
const first = (...names) => names.map(env).find(Boolean) || "";

const normMode = (v) => {
  const s = String(v || "").trim().toLowerCase();
  if (["live", "production", "prod"].includes(s)) return "live";
  if (["test", "sandbox", "development", "dev"].includes(s)) return "test";
  return "";
};

const RAZORPAY_VARS = ["RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET", "RAZORPAY_WEBHOOK_SECRET"];

/** The Razorpay account of a product: its own set when it has one, else the shared one. */
const razorpayKeys = (product) => {
  const p = productKey(product);
  const prefix = p && RAZORPAY_VARS.some((name) => env(`${p}_${name}`)) ? `${p}_` : "";
  const [keyId, secret, webhookSecret] = RAZORPAY_VARS.map((name) => env(prefix + name));
  return { keyId, secret, webhookSecret };
};

/** Mode of one gateway, from its own variable. */
const gatewayMode = (gateway, product) => {
  if (gateway === "cashfree") return normMode(env("CASHFREE_ENV")) || "test";
  if (gateway === "payu") return normMode(env("PAYU_MODE")) || "test";
  if (gateway === "razorpay") return razorpayKeys(product).keyId.startsWith("rzp_live_") ? "live" : "test";
  return "test";
};


export const resolveGatewayId = (product, override) => {
  const p = productKey(product);
  const aliases = p === "MEMORIES" ? ["MEMORY_PAYMENT_GATEWAY"] : [];
  const id = String(override || first(`${p}_PAYMENT_GATEWAY`, ...aliases, "PAYMENT_GATEWAY") || "cashfree").toLowerCase();
  return id;
};

export const resolveMode = (product, gateway) => gatewayMode(gateway, product);

/** Credentials for one gateway, or null when they are not set. `mode` is the one the keys belong to. */
export const credentialsFor = (gateway, mode, product) => {
  const own = gatewayMode(gateway, product);
  mode ||= own;
  if (mode !== own) return null; // e.g. a live payment can never use sandbox keys

  if (gateway === "cashfree") {
    const appId = first("CASHFREE_APP_ID", "CASHFREE_CLIENT_ID");
    const secret = first("CASHFREE_SECRET_KEY", "CASHFREE_CLIENT_SECRET");
    if (!appId || !secret) return null;
    return {
      appId,
      secret,
      apiVersion: env("CASHFREE_API_VERSION") || "2025-01-01",
      baseUrl: mode === "live" ? "https://api.cashfree.com/pg" : "https://sandbox.cashfree.com/pg",
      sdkMode: mode === "live" ? "production" : "sandbox",
      subscriptionApiVersion: env("CASHFREE_SUBSCRIPTION_API_VERSION") || env("CASHFREE_API_VERSION") || "2025-01-01",
    };
  }

  if (gateway === "razorpay") {
    const keys = razorpayKeys(product);
    return keys.keyId && keys.secret ? keys : null;
  }

  if (gateway === "payu") {
    const key = first("PAYU_KEY", "PAYU_MERCHANT_KEY");
    const salt = first("PAYU_SALT", "PAYU_MERCHANT_SALT");
    if (!key || !salt) return null;
    return {
      key,
      salt,
      paymentUrl: mode === "live" ? "https://secure.payu.in/_payment" : "https://test.payu.in/_payment",
      verifyUrl: mode === "live" ? "https://info.payu.in/merchant/postservice.php?form=2" : "https://test.payu.in/merchant/postservice.php?form=2",
    };
  }

  return null;
};

/** Everything the processor needs for one call: which gateway, which mode, which keys. */
export const resolvePayment = (product, { gateway: override, mode: modeOverride } = {}) => {
  const gateway = resolveGatewayId(product, override);
  const mode = normMode(modeOverride) || gatewayMode(gateway, product);
  return { product: productKey(product), gateway, mode, credentials: credentialsFor(gateway, mode, product) };
};

/** Public base URL of this backend (for callbacks and webhooks). */
export { BACKEND_URL, FRONTEND_URL } from "../../config/urls.js";
