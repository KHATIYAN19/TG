/*
  The private key of one order. It lets a buyer without an account see and download that one order.
  It is worked out from the order number with our secret (nothing to store), so the purchase email
  can carry it too. It travels in a header, or after "#" in a link, so it stays out of server logs.
*/
import crypto from "node:crypto";

import { kidsSecret } from "../../../config/kids.js";

export const orderKey = (orderId) => crypto.createHmac("sha256", kidsSecret).update(`order-key:v1:${orderId}`).digest("base64url");

export const isOrderKey = (orderId, given) => {
  const expected = Buffer.from(orderKey(orderId));
  const actual = Buffer.from(String(given || ""));
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
};
