/* Kids store Meta Purchase: only paid, Meta-ad, live, non-free orders are sent, with the browser's event id. Run: node --test tests/kids/metaPurchase.test.mjs */
import { test } from "node:test";
import assert from "node:assert/strict";

process.env.META_CAPI_ACCESS_TOKEN = "t";
process.env.KIDS_META_PIXEL_ID = "111222333";
process.env.KIDS_FRONTEND_URL = "https://kids.example.com";
const { sendKidsPurchase } = await import("../../services/kids/metaPurchase.js");

const order = (over = {}) => ({
  _id: "x", orderId: "KID_1", status: "paid", amountPaise: 49900, currency: "INR", payment: { mode: "live", paidAt: new Date() },
  attribution: { platform: "meta", fbc: "fb.1.1.abc", adConsent: true, landingPath: "/books/a" },
  items: [{ slug: "a", title: "Book A" }], customer: { name: "Asha Rao", email: "a@b.co", countryCode: "+91", phone: "9876543210" }, ...over,
});

test("nothing is sent for organic, free, unpaid, test-mode or opted-out orders", async () => {
  for (const o of [
    order({ attribution: { platform: "organic" } }), order({ amountPaise: 0 }), order({ status: "created" }),
    order({ payment: { mode: "test" } }), order({ attribution: { platform: "meta", adConsent: false } }), order({ metaPurchaseSentAt: new Date() }),
  ]) assert.equal(await sendKidsPurchase(o), false);
});

test("a Meta-ad sale goes to the kids pixel with the shared event id", async () => {
  let call;
  globalThis.fetch = async (url, init) => { call = { url: String(url), body: JSON.parse(init.body) }; return { ok: true, status: 200, text: async () => "" }; };
  const o = order();
  await sendKidsPurchase(o).catch(() => {});
  assert.match(call.url, /\/111222333\/events/);
  const e = call.body.data[0];
  assert.equal(e.event_id, "purchase_KID_1");
  assert.equal(e.custom_data.value, 499);
  assert.deepEqual(e.custom_data.content_ids, ["a"]);
  assert.equal(e.event_source_url, "https://kids.example.com/books/a");
});
