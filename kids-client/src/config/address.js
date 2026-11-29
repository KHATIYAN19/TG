/* The same checks as the server (backend/controllers/kids/orders/schemas.js), which has the final say. */
import { buyerNameError } from "./buyer.js";
import { onlyErrors } from "./validation.js";

const MOBILE = /^[6-9]\d{9}$/;
const linkOrTag = /https?:|www\.|[<>]/i;
const line = (value, min, message) => (value.trim().length < min ? message : linkOrTag.test(value) ? "Please remove links and < > signs" : "");

export const addressProblems = (a) =>
  onlyErrors({
    fullName: buyerNameError(a.fullName),
    phone: MOBILE.test(a.phone) ? "" : "Enter a valid 10-digit Indian mobile number",
    altPhone: !a.altPhone || MOBILE.test(a.altPhone) ? "" : "Enter a valid 10-digit Indian mobile number",
    line1: line(a.line1, 3, "Enter your house or flat number and building"),
    line2: line(a.line2, 3, "Enter your street, area or village"),
    landmark: line(a.landmark, 0, ""),
    pincode: /^[1-9]\d{5}$/.test(a.pincode) ? "" : "Enter a valid 6-digit PIN code",
    city: line(a.city, 2, "Enter your city or district"),
    state: a.state ? "" : "Choose your state",
  });

const FIELDS = ["fullName", "phone", "altPhone", "line1", "line2", "landmark", "pincode", "city", "state"];

/* A saved address, or a start filled from what was typed at checkout. */
export const addressDraft = ({ delivery, customer }) => {
  const saved = delivery?.address;
  const start = saved || { fullName: customer?.name, phone: customer?.countryCode === "+91" ? customer.phone : "" };
  return Object.fromEntries(FIELDS.map((f) => [f, start[f] || ""]));
};
