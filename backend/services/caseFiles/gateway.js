import CaseFileSettings from "../../models/caseFiles/CaseFileSettings.js";
import { paymentStatus } from "../payments/index.js";

export const PRODUCT = "CASEFILES";
export const CASE_GATEWAYS = ["razorpay", "cashfree"];

/** The server's variable decides (CASEFILES_PAYMENT_GATEWAY, else PAYMENT_GATEWAY), unless the admin has chosen one to override it. */
export const gatewaySettings = async () => {
  const saved = (await CaseFileSettings.findOne({ key: "main" }).lean())?.gateway;
  const status = paymentStatus(PRODUCT);
  const options = status.gateways.filter((g) => CASE_GATEWAYS.includes(g.id));
  const fromEnv = CASE_GATEWAYS.includes(status.gateway) ? status.gateway : "razorpay";
  const gateway = saved || fromEnv;
  const active = options.find((g) => g.id === gateway);
  return { gateway, mode: active?.mode || "test", ready: Boolean(active?.configured), saved: Boolean(saved), fromEnv, options };
};
