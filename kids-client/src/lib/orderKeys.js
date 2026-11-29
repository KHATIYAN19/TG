/*
  The private keys of orders made on this device, so a buyer without an account can come back to their downloads.
  The purchase email carries the same key.
*/
const STORE = "kids.orderKeys";
const KEEP = 20;

const read = () => {
  try { return JSON.parse(localStorage.getItem(STORE)) || []; } catch { return []; }
};

const memory = new Map(); // still works while the page is open if storage is blocked

export const saveOrderKey = (orderId, key) => {
  memory.set(orderId, key);
  try {
    const books = read().find(([o]) => o === orderId)?.[2] || [];
    localStorage.setItem(STORE, JSON.stringify([[orderId, key, books], ...read().filter(([o]) => o !== orderId)].slice(0, KEEP)));
  } catch { /* storage blocked */ }
};

export const orderKeyFor = (orderId) => memory.get(orderId) || read().find(([o]) => o === orderId)?.[1] || "";

/* Once an order is paid, remember which books it holds. */
export const saveOrderBooks = (orderId, slugs) => {
  try {
    localStorage.setItem(STORE, JSON.stringify(read().map((row) => (row[0] === orderId ? [row[0], row[1], slugs] : row))));
  } catch { /* storage blocked */ }
};
export const boughtOnThisDevice = () => [...new Set(read().flatMap((row) => row[2] || []))];
export const orderWithBook = (slug) => {
  const row = read().find((r) => r[2]?.includes(slug));
  return row ? { orderId: row[0], key: row[1] } : null;
};

export const checkoutPath = (type, slug, format) => `/checkout?${new URLSearchParams({ type, slug, ...(format === "physical" ? { format } : {}) })}`;
