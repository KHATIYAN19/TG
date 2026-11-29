/* The same name rule the server applies (backend/controllers/kids/orders/schemas.js). */
export const buyerNameError = (v) => {
  const name = v.trim().replace(/\s+/g, " ");
  if (name.length < 2) return "Enter your name";
  if (name.length > 60) return "That name is too long";
  return /^[\p{L}\p{M}][\p{L}\p{M} .'’-]*$/u.test(name) && !/\.\p{L}{2,}/u.test(name) ? "" : "Use letters only for your name";
};
