/*
  Reviews of books and products: stars (1-5) and a comment. One per book per email.
  "Verified purchase" is only ever set from a paid order, never from anything the browser says.
*/
import KidsBook from "../../models/kids/KidsBook.js";
import KidsOrder from "../../models/kids/KidsOrder.js";
import KidsProduct from "../../models/kids/KidsProduct.js";
import KidsReview from "../../models/kids/KidsReview.js";
import { KidsError } from "./errors.js";

/* "Asha Verma" -> "Asha V." : enough to feel real without publishing a full name. */
export const publicName = (name) => {
  const parts = String(name || "").trim().split(/\s+/);
  return parts.length > 1 ? `${parts[0]} ${parts.at(-1)[0].toUpperCase()}.` : parts[0] || "A parent";
};

export const reviewView = (r) => ({ id: String(r._id), name: r.name, rating: r.rating, comment: r.comment, verified: r.verified, editedByStore: r.editedByStore, date: r.createdAt });

/* id -> title, for reviews of either kind. */
export const titlesOf = async (ids) => {
  const [books, products] = await Promise.all([KidsBook.find({ _id: { $in: ids } }).select("title"), KidsProduct.find({ _id: { $in: ids } }).select("title")]);
  return new Map([...books, ...products].map((d) => [String(d._id), d.title]));
};

export const ratingView = (rating) => ({
  count: rating?.count || 0,
  verified: rating?.verified || 0, // how many of them paid for the book
  average: rating?.count ? Math.round((rating.sum / rating.count) * 10) / 10 : 0,
});

/* What one review adds to its book's totals. */
export const contribution = (review) => ({
  count: review.hidden ? 0 : 1,
  sum: review.hidden ? 0 : review.rating,
  verified: !review.hidden && review.verified ? 1 : 0,
  hidden: review.hidden ? 1 : 0,
});

const NOTHING = { count: 0, sum: 0, verified: 0, hidden: 0 };

/* An order line naming this book or product. */
const lineOf = (id) => [{ "items.book": id }, { "items.product": id }, { "items.parts.book": id }];
const sameItem = (item, id) => String(item.product || item.book) === String(id) || Boolean(item.parts?.some((p) => String(p.book) === String(id)));
/* A line that was cancelled in full was never received. */
const stillOn = (item) => (item.quantity || 1) > (item.cancelledQuantity || 0);

/*
  Moves a book's saved totals by the difference between what a review counted before and what it counts now.
  $inc is one atomic step in the database, so reviews arriving at the same moment can't overwrite each other.
  The review itself is already saved: if this step fails, say so in the log rather than fail the buyer.
*/
export const adjustRating = async (bookId, after, before = NOTHING) => {
  const change = Object.fromEntries(
    Object.keys(NOTHING).filter((k) => after[k] !== before[k]).map((k) => [`rating.${k}`, after[k] - before[k]])
  );
  if (!Object.keys(change).length) return null;
  try {
    // The same single step also hands back the new totals. timestamps off: a new rating is not an edit of the book.
    const options = { new: true, timestamps: false, projection: { rating: 1 } };
    const book = (await KidsBook.findOneAndUpdate({ _id: bookId }, { $inc: change }, options))
      || (await KidsProduct.findOneAndUpdate({ _id: bookId }, { $inc: change }, options));
    return book ? ratingView(book.rating) : null;
  } catch (error) {
    console.error(`[kids reviews] totals of book ${bookId} not updated (${error.message}). Run: npm run kids:ratings`);
    return null;
  }
};

/*
  The one full count. Never used while serving pages: it sets the starting totals
  (npm run kids:ratings) and repairs them if they ever drift.
*/
export const rebuildRatings = async () => {
  const groups = await KidsReview.aggregate([
    {
      $group: {
        _id: "$book",
        count: { $sum: { $cond: ["$hidden", 0, 1] } },
        sum: { $sum: { $cond: ["$hidden", 0, "$rating"] } },
        verified: { $sum: { $cond: [{ $and: ["$verified", { $not: ["$hidden"] }] }, 1, 0] } },
        hidden: { $sum: { $cond: ["$hidden", 1, 0] } },
      },
    },
  ]);
  const totals = new Map(groups.map(({ _id, ...t }) => [String(_id), t]));
  const [allBooks, products] = await Promise.all([KidsBook.find().select("title rating"), KidsProduct.find().select("title rating")]);
  const books = [...allBooks, ...products];
  const fixed = [];
  for (const book of books) {
    const right = totals.get(String(book._id)) || NOTHING;
    if (Object.keys(NOTHING).every((k) => (book.rating?.[k] || 0) === right[k])) continue;
    await book.constructor.updateOne({ _id: book._id }, { $set: { rating: right } }, { timestamps: false });
    fixed.push({ title: book.title, ...right });
  }
  return { checked: books.length, fixed };
};

/* A review is written once. The unique index also stops two posts sent at the same moment. */
const alreadyReviewed = () => new KidsError(409, "ALREADY_REVIEWED", "This item already has a review for your email. Reviews can't be changed after posting.");

const write = async (bookId, email, fields) => {
  if (await KidsReview.exists({ book: bookId, email })) throw alreadyReviewed();
  const review = await KidsReview.create({ book: bookId, email, ...fields }).catch((error) => {
    throw error.code === 11000 ? alreadyReviewed() : error;
  });
  const rating = await adjustRating(bookId, contribution(review));
  // `rating` is the book's new totals, so the page can show them without asking again.
  return { review: reviewView(review), ...(rating && { rating }) };
};

/* A printed book can be reviewed once it has arrived. */
const inHand = (order, item) => order.kind !== "physical" || item?.format === "digital" || order.delivery?.status === "delivered";
const IN_HAND = { $or: [{ kind: { $ne: "physical" } }, { "delivery.status": "delivered" }, { "items.format": "digital" }] };

/* A paid, delivered order of this account (or of its proven email) that has this book or product. */
export const hasBought = async (user, id) => {
  const orders = await KidsOrder.find({
    status: "paid",
    "access.revokedAt": null,
    $and: [IN_HAND, { $or: lineOf(id) }, { $or: [{ user: user._id }, ...(user.emailVerifiedAt ? [{ "customer.email": user.email }] : [])] }],
  }).select("items kind delivery.status").limit(50);
  return orders.some((o) => o.items.some((i) => sameItem(i, id) && stillOn(i) && inHand(o, i)));
};

/* Only parents who bought it can review it. `item` is a book or a product document. */
export const saveUserReview = async (user, item, { rating, comment, kind = "book" }) => {
  if (!(await hasBought(user, item._id))) throw new KidsError(403, "NOT_PURCHASED", `You can review a ${kind} after buying it.`);
  return write(item._id, user.email, { kind, user: user._id, name: publicName(user.name), rating, comment, verified: true });
};

/* Right after buying, without an account. The caller has proved they hold the order's key. */
export const saveOrderReview = async (order, { slug, rating, comment, kind = "book" }) => {
  if (order.status !== "paid" || order.access.revokedAt) throw new KidsError(403, "NOT_PURCHASED", "You can leave a review once your payment is complete.");
  const named = order.items.filter((i) => i.slug === slug && (i.product ? "product" : "book") === kind);
  // The same book may be on the order printed and printable: either one in hand is enough.
  const item = named.find((i) => inHand(order, i) && stillOn(i)) || named[0];
  if (item && !inHand(order, item)) throw new KidsError(403, "NOT_PURCHASED", "You can leave a review once your order has been delivered.");
  if (!item) throw new KidsError(404, "NOT_FOUND", "That item isn't part of this order.");
  if (!stillOn(item)) throw new KidsError(403, "NOT_PURCHASED", "That item was cancelled, so it can't be reviewed.");

  return write(item.product || item.book, order.customer.email, { kind, orderId: order.orderId, name: publicName(order.customer.name), rating, comment, verified: true });
};

/*
  True when every paid order behind this review used the gateway's TEST mode, so no real buyer is involved.
  Only such reviews may have their stars changed: on a real buyer's review, shoppers read the stars as the buyer's own.
*/
export const isTestReview = async (review) => {
  const buyer = [{ "customer.email": review.email }, ...(review.user ? [{ user: review.user }] : [])];
  const orders = await KidsOrder.find({ status: "paid", $and: [{ $or: lineOf(review.book) }, { $or: buyer }] }).select("payment.mode");
  return orders.length > 0 && orders.every((o) => o.payment.mode === "test");
};

/*
  The review boxes shown next to bought books, one entry per book in the order.
  With only the order key, a review someone else wrote under this email is never shown.
*/
export const orderReviews = async (order, { account } = {}) => {
  const email = account?.email || order.customer.email;
  const found = await KidsReview.find({ email, book: { $in: order.items.map((i) => i.product || i.book) } });
  const byBook = new Map(found.map((r) => [String(r.book), r]));
  return (bookId) => {
    const r = byBook.get(String(bookId));
    const open = order.status === "paid" && !order.access.revokedAt && order.items.some((i) => String(i.product || i.book) === String(bookId) && inHand(order, i));
    if (!r) return { review: null, canReview: open };
    const mine = account ? String(r.user) === String(account._id) || Boolean(account.emailVerifiedAt) : !r.user && r.orderId === order.orderId;
    return { review: mine ? reviewView(r) : null, canReview: false }; // written once
  };
};
