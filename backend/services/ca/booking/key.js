import crypto from "node:crypto";

import { caSecret } from "../../../config/ca/auth.js";

/*
  The private key of a booking. Derived from a server secret, so it can be put into a later email
  without ever being stored. Only its hash is saved on the booking.
*/
export const bookingKey = (reference) =>
  crypto.createHmac("sha256", caSecret).update(`booking-key:${reference}`).digest("hex").slice(0, 48);
