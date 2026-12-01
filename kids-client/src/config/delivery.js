/* The delivery times told to buyers, the same for every item. The order emails say it too (backend/services/kids/orders/mailTemplate.js). */
export const SHIP_DAYS = 3;
export const DELIVERY_DAYS = "5–10";

export const SHIPS_IN = `Ships in ${SHIP_DAYS} days`;
export const DELIVERS_IN = `Delivery in ${DELIVERY_DAYS} days`;
export const SHIP_LINE = `${SHIPS_IN} · ${DELIVERS_IN}`;
