/* The API speaks paise (whole numbers); people type rupees. Parsed as text, so no float rounding. */
export const toPaise = (text) => {
  const clean = String(text ?? "").replace(/[,\s₹]/g, "");
  if (clean === "") return 0;
  const match = /^(\d{1,9})(?:\.(\d{0,2}))?$/.exec(clean);
  return match ? Number(match[1]) * 100 + Number((match[2] || "").padEnd(2, "0")) : null; // null = not a valid amount
};

export const toRupeeText = (paise) => {
  if (!paise) return "";
  const rest = paise % 100;
  return `${Math.floor(paise / 100)}${rest ? `.${String(rest).padStart(2, "0")}` : ""}`;
};

/* Whole rupees show no decimals; anything else shows both (₹239.20, never ₹239.2). */
const format = (digits) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: digits, maximumFractionDigits: digits });
const whole = format(0);
const exact = format(2);
export const rupees = (paise) => ((paise || 0) % 100 ? exact : whole).format((paise || 0) / 100);

export const discountPercent = (mrp, price) => (mrp > 0 && price < mrp ? Math.round(((mrp - price) * 100) / mrp) : 0);
