import { z } from "zod";

import KidsBook from "../../models/kids/KidsBook.js";
import KidsProduct from "../../models/kids/KidsProduct.js";
import KidsReview from "../../models/kids/KidsReview.js";
import { publicAsset } from "../../services/kids/catalog/media.js";
import { KidsError, handle } from "../../services/kids/errors.js";
import { escapeRegex } from "../../services/kids/catalog/common.js";
import { adjustRating, contribution, hasBought, isTestReview, ratingView, reviewView, saveUserReview, titlesOf } from "../../services/kids/reviews.js";
import { reviewSchema } from "./orders/schemas.js";

const slugParam = z.string().trim().toLowerCase().min(1).max(90);
const MODELS = { book: KidsBook, product: KidsProduct };
const kindParam = z.enum(["book", "product"]).default("book");

const published = async (kind, slug) => {
  const item = await MODELS[kind].findOne({ slug, status: "published", deletedAt: null });
  if (!item) throw new KidsError(404, "NOT_FOUND", `We couldn't find that ${kind}.`);
  return item;
};

/*
  Public. The totals come straight from the book or product (nothing is added up here); the written reviews only
  when the admin switched them on for it, and no more than the number the admin chose.
*/
const publicReviews = (kind) => handle(async (req, res) => {
  const item = await published(kind, slugParam.parse(req.params.slug));
  const { showReviews, reviewsShown } = item.merchandising;
  const reviews = showReviews ? await KidsReview.find({ book: item._id, hidden: false }).sort({ createdAt: -1, _id: -1 }).limit(reviewsShown) : [];
  res.json({ success: true, rating: ratingView(item.rating), showReviews, reviewsShown, reviews: reviews.map(reviewView) });
});
export const bookReviews = publicReviews("book");
export const productReviews = publicReviews("product");

export const myReview = handle(async (req, res) => {
  const item = await published(kindParam.parse(req.query.kind), slugParam.parse(req.query.slug));
  const mine = await KidsReview.findOne({ book: item._id, email: req.kidsUser.email });
  // A guest review with this email is theirs only once the email is proven.
  const visible = mine && (String(mine.user) === String(req.kidsUser._id) || req.kidsUser.emailVerifiedAt);
  res.json({ success: true, canReview: !mine && Boolean(await hasBought(req.kidsUser, item._id)), review: visible ? reviewView(mine) : null });
});

export const writeReview = handle(async (req, res) => {
  const body = reviewSchema.parse(req.body);
  const item = await published(body.kind, body.slug);
  if (!req.kidsUser.emailVerifiedAt) throw new KidsError(403, "EMAIL_NOT_VERIFIED", "Verify your email before writing a review.");
  res.status(201).json({ success: true, message: "Thank you for your review!", ...(await saveUserReview(req.kidsUser, item, body)) });
});

/* ---------- admin: rating figures per item, every review, hide one or tidy its comment ---------- */

const adminList = z.strictObject({
  search: z.string().trim().max(120).optional(),
  bookId: z.string().regex(/^[a-f\d]{24}$/i, "Invalid book").optional(),
  rating: z.coerce.number().int().min(1).max(5).optional(),
  show: z.enum(["visible", "hidden"]).optional(),
  page: z.coerce.number().int().min(1).max(100000).default(1),
});

/* Each book's and product's saved totals. These figures can't be typed in: shoppers trust them as real. */
export const adminBookRatings = handle(async (req, res) => {
  const find = async (kind) => (await MODELS[kind].find({ $or: [{ "rating.count": { $gt: 0 } }, { "rating.hidden": { $gt: 0 } }] })
    .select("title rating media.cover").sort({ "rating.count": -1, title: 1 }).limit(500)).map((doc) => ({ kind, doc }));
  const rows = [...(await find("book")), ...(await find("product"))].sort((a, b) => b.doc.rating.count - a.doc.rating.count);
  res.json({
    success: true,
    books: await Promise.all(rows.map(async ({ kind, doc }) => ({
      bookId: String(doc._id),
      kind,
      title: doc.title,
      cover: await publicAsset(doc.media.cover),
      ...ratingView(doc.rating),
      totalStars: doc.rating.sum,
      hidden: doc.rating.hidden,
    }))),
  });
});

/* One item's page: how many reviews gave each number of stars (hidden ones are left out, like the average). */
export const adminBookSummary = handle(async (req, res) => {
  const bookId = z.string().regex(/^[a-f\d]{24}$/i, "Invalid item").parse(req.params.bookId);
  let kind = "book";
  let item = await KidsBook.findById(bookId).select("title slug status rating media.cover");
  if (!item) {
    kind = "product";
    item = await KidsProduct.findById(bookId).select("title slug status rating media.cover");
  }
  if (!item) throw new KidsError(404, "NOT_FOUND", "Item not found.");
  const [stars, written] = await Promise.all([
    Promise.all([5, 4, 3, 2, 1].map(async (n) => ({ stars: n, count: await KidsReview.countDocuments({ book: item._id, rating: n, hidden: false }) }))),
    KidsReview.countDocuments({ book: item._id, hidden: false, comment: { $ne: "" } }),
  ]);
  res.json({
    success: true,
    book: { bookId, kind, title: item.title, slug: item.slug, status: item.status, cover: await publicAsset(item.media.cover), ...ratingView(item.rating), totalStars: item.rating?.sum || 0, hidden: item.rating?.hidden || 0, written },
    stars,
  });
});

const adminView = async (r) => ({
  ...reviewView(r),
  email: r.email,
  hidden: r.hidden,
  originalComment: r.editedByStore ? r.originalComment ?? null : null,
  originalRating: r.editedByStore ? r.originalRating ?? null : null,
  starsEditable: await isTestReview(r),
});

export const adminReviews = handle(async (req, res) => {
  const { search, bookId, rating, show, page } = adminList.parse(req.query);
  const pattern = search && new RegExp(escapeRegex(search), "i");
  const filter = { ...(bookId && { book: bookId }), ...(rating && { rating }), ...(show && { hidden: show === "hidden" }), ...(pattern && { $or: ["email", "name", "comment"].map((f) => ({ [f]: pattern })) }) };
  const [reviews, total] = await Promise.all([
    KidsReview.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * 20).limit(20),
    KidsReview.countDocuments(filter),
  ]);
  const titles = await titlesOf(reviews.map((r) => r.book));
  res.json({
    success: true,
    reviews: await Promise.all(reviews.map(async (r) => ({
      ...(await adminView(r)), kind: r.kind || "book", book: titles.get(String(r.book)) || "(deleted item)", bookId: String(r.book),
    }))),
    total, page, pages: Math.ceil(total / 20),
  });
});

const reviewEdit = z.strictObject({
  hidden: z.boolean(),
  comment: z.string().trim().max(1000, "Keep the comment under 1000 characters"),
  rating: z.number().int().min(1, "Choose 1 to 5 stars").max(5, "Choose 1 to 5 stars"),
})
  .partial()
  .refine((v) => Object.keys(v).length > 0, "Nothing to change");

/* The name and the "verified" tick can't be changed; the stars only on test purchases. */
export const updateReview = handle(async (req, res) => {
  const { hidden, comment, rating } = reviewEdit.parse(req.body);
  const review = await KidsReview.findById(req.params.id);
  if (!review) throw new KidsError(404, "NOT_FOUND", "Review not found.");

  const newStars = rating !== undefined && rating !== review.rating;
  if (newStars && !(await isTestReview(review))) {
    throw new KidsError(403, "REAL_BUYER_RATING", "This review is from a real purchase, so its stars stay as the buyer gave them.");
  }

  const counted = contribution(review);
  if (hidden !== undefined) review.hidden = hidden;
  // Remember what the buyer wrote before the first change; changing back clears the "edited" label.
  const original = {
    comment: review.editedByStore ? review.originalComment ?? review.comment : review.comment,
    rating: review.editedByStore ? review.originalRating ?? review.rating : review.rating,
  };
  if (comment !== undefined) review.comment = comment;
  if (newStars) review.rating = rating;
  review.editedByStore = review.comment !== original.comment || review.rating !== original.rating;
  review.originalComment = review.editedByStore ? original.comment : undefined;
  review.originalRating = review.editedByStore ? original.rating : undefined;
  await review.save();
  await adjustRating(review.book, contribution(review), counted);
  res.json({ success: true, review: await adminView(review) });
});
