/*
  THE STORE'S LISTS, KEPT IN MEMORY: building a shelf takes many database round trips and signs every
  picture link, so each answer is kept for a short while.

    · for half a minute it is served as it is;
    · for a few minutes after that it is still served at once while a new one is read behind it;
    · visitors asking for the same list together share one read;
    · any change made through the kids API clears it (routes/kids/kidsRoutes.js). Changes made another
      way (another server, a payment webhook, a background job, an offer date passing) show within about
      half a minute of the next visit. The cart always checks price and stock again.

  Only for public answers: nothing here may depend on who is asking.
*/
const FRESH_MS = 30_000;
const KEEP_MS = 5 * 60_000;
const MAX_KEPT = 300; // searches make endless different lists; the oldest are dropped

const kept = new Map(); // key -> { value, at }
const reading = new Map(); // key -> promise
let generation = 0; // goes up on a change, so a read already running can't bring old data back

const read = (key, build) => {
  if (reading.has(key)) return reading.get(key);
  const mine = generation;
  const running = build()
    .then((value) => {
      if (mine === generation) {
        kept.delete(key);
        kept.set(key, { value, at: Date.now() });
        if (kept.size > MAX_KEPT) kept.delete(kept.keys().next().value);
      }
      return value;
    })
    .finally(() => { if (reading.get(key) === running) reading.delete(key); });
  reading.set(key, running);
  return running;
};

export const cached = async (key, build) => {
  const found = kept.get(key);
  const age = found ? Date.now() - found.at : Infinity;
  if (age < FRESH_MS) return found.value;
  if (age < KEEP_MS) {
    read(key, build).catch((error) => console.error("[kids store] refresh:", error.message));
    return found.value;
  }
  return read(key, build);
};

export const clearStoreCache = () => {
  generation += 1;
  kept.clear();
  reading.clear();
};

/* Browsers may reuse a list for a few seconds, then show it while asking for a new one (Back is instant). */
export const sendList = (res, body) => {
  res.set("Cache-Control", "public, max-age=15, stale-while-revalidate=120");
  res.json({ success: true, ...body });
};
