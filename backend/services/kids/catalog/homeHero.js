/*
  THE FOUR CARDS AT THE TOP OF THE HOME PAGE: the first thing a visitor waits for, so it is made to be quick.

    · two small queries, sent together, reading only what a card shows;
    · the answer is kept in memory. For a minute it is served as it is. After that it is still served at
      once while a new one is read behind it, so a visitor almost never waits for the database;
    · a change in the catalogue clears it (routes/kids/kidsCatalogRoutes.js). Another server running the
      store notices within about a minute.

  Only published things, and only what the card shows.
*/
import KidsBook from "../../../models/kids/KidsBook.js";
import KidsProduct from "../../../models/kids/KidsProduct.js";
import { publicAsset } from "./media.js";

const FRESH_MS = 60_000;
/* Older than this it is not shown any more. Picture links are signed for over an hour, so they still work. */
const KEEP_MS = 10 * 60_000;
const CARDS = 4;

const COVER = "media.cover";
/* The shop's "recommended" order: featured first, then the position the admin gave, then the newest. */
const RECOMMENDED = { "merchandising.isFeatured": -1, "merchandising.position": 1, publishedAt: -1, _id: 1 };
const visible = { status: "published", deletedAt: null, "media.cover.key": { $exists: true } };

const picture = async (asset, fallbackAlt) => {
  const a = await publicAsset(asset);
  if (!a?.url) return null;
  return { url: a.url, srcset: a.srcset, width: a.width, height: a.height, placeholder: a.placeholder, alt: a.alt || fallbackAlt };
};

const build = async () => {
  const [toys, books] = await Promise.all([
    KidsProduct.find(visible).select(`slug title pricePaise ${COVER} media.gallery`).sort(RECOMMENDED).limit(CARDS),
    KidsBook.find({ ...visible, "merchandising.soldIndividually": { $ne: false } })
      .select(`slug title formats.physical.enabled formats.physical.pricePaise formats.digital.enabled formats.digital.pricePaise formats.digital.isFree ${COVER}`)
      .sort(RECOMMENDED).limit(CARDS),
  ]);

  const toy = (p) => ({ doc: p, type: "toy", slug: p.slug, title: p.title, pricePaise: p.pricePaise, printable: false });
  /* A book shows its printed price, or the printable one if that is all there is. */
  const book = (b) => {
    const { physical, digital } = b.formats;
    const printed = Boolean(physical?.enabled);
    const price = printed ? physical.pricePaise : digital?.enabled ? (digital.isFree ? 0 : digital.pricePaise) : null;
    return { doc: b, type: "book", slug: b.slug, title: b.title, pricePaise: price, printable: !printed };
  };

  /* Toys and books take turns; either alone fills the space. Pictures are signed only for the four shown. */
  const [a, z] = [toys.map(toy), books.map(book)];
  const chosen = Array.from({ length: CARDS }, (_, i) => [a[i], z[i]]).flat().filter(Boolean).slice(0, CARDS);
  const cards = await Promise.all(chosen.map(async ({ doc, ...card }) => ({ ...card, cover: await picture(card.type === "toy" ? [doc.media.cover, ...doc.media.gallery].find((a) => a?.key && a.branded !== true) : doc.media.cover, card.title) })));
  return cards.filter((c) => c.cover);
};

let kept = null; // { cards, at }
let reading = null;
let generation = 0; // goes up when the catalogue changes, so a read already running can't bring old data back

const read = () => {
  if (reading) return reading; // visitors arriving together share one read
  const mine = generation;
  const mineReading = build()
    .then((cards) => {
      if (mine === generation) kept = { cards, at: Date.now() };
      return cards;
    })
    .finally(() => { if (reading === mineReading) reading = null; });
  reading = mineReading;
  return reading;
};

export const homeHero = async () => {
  const age = kept ? Date.now() - kept.at : Infinity;
  if (age < FRESH_MS) return kept.cards;
  if (age < KEEP_MS) {
    read().catch((error) => console.error("[kids home] refresh:", error.message));
    return kept.cards;
  }
  return read();
};

export const clearHomeHero = () => {
  generation += 1;
  kept = null;
  reading = null;
};
