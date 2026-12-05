/*
  Gives every existing book picture an explicit role (cover, inside, lifestyle, back, contents), and moves the
  true front cover into the book's cover slot. The roles below were set by looking at each picture.

    node scripts/backfillKidsImageRoles.js            DRY RUN: prints what would change, writes nothing
    node scripts/backfillKidsImageRoles.js --apply    writes it

  Pictures are numbered in their current order: cover slot, then the gallery, then the back-cover slot.
  A book whose picture count differs from the table is skipped, so a re-run after edits can't mislabel anything.
  Printed books (illustrations, not photos) are labelled too but never marked as a real photo.
*/
import "dotenv/config";
import mongoose from "mongoose";

import KidsBook from "../models/kids/KidsBook.js";
import connectDB from "../utils/dbConnection.js";

const C = "cover", I = "inside", L = "lifestyle", B = "back", X = "contents";
const ROLES = {
  "doodles-big-adventure-worksheets": [L, I, I, I, C, L, B],
  "doodles-word-wizards-english-worksheets": [L, I, I, I, C, L, B],
  "doodle-ke-akshar-veer-hindi-worksheets": [L, I, I, I, L, C, B],
  "doodles-number-ninjas-maths-worksheets": [L, I, I, I, L, C, B],
  "doodles-world-explorers-evs-worksheets": [L, I, I, I, L, C, B],
  "doodles-brain-gym-printable-workbook": [L, I, I, L, I, L, L, C, B],
  "doodles-smart-life-lab-printable-workbook": [L, I, L, I, I, L, C, B],
  "doodle-s-pencil-play": [I, I, I, C, L, B],
  "doodle-s-look-match": [I, I, I, L, C, B],
  "doodle-s-maths-fun-lab": [I, I, I, L, C, B],
  "doodle-s-word-adventure": [I, I, I, C, L, B],
  "doodle-s-maze-quest": [I, I, I, C, L, B],
  "doodle-s-colour-me-magic": [C, L, I, I, I, B],
  "practice-writing-book-with-pen-and-magic-eraser": [C, X, L, I, L],
  "sank-magic-practice-copybook-set-4-books": [C, X, L, I, L],
  "201-activities-for-kids-age-3-plus": [C, I, L, I, L],
};

const apply = process.argv.includes("--apply");

await connectDB();
const rows = [];
for (const [slug, roles] of Object.entries(ROLES)) {
  const book = await KidsBook.findOne({ slug });
  if (!book) { rows.push([slug, "NOT FOUND"]); continue; }
  const media = book.media;
  // The same list the store builds: cover slot, gallery, back-cover slot.
  const slots = [
    media.cover?.key && { slot: "cover", asset: media.cover },
    ...media.gallery.map((asset) => ({ slot: "gallery", asset })),
    media.backCover?.key && { slot: "back", asset: media.backCover },
  ].filter(Boolean);
  if (slots.some((s) => s.asset.role)) { rows.push([slug, "SKIPPED: already has roles (the table is for the original order)"]); continue; }
  if (slots.length !== roles.length) { rows.push([slug, `SKIPPED: ${slots.length} pictures, table has ${roles.length}`]); continue; }

  const labelled = slots.map((s, i) => ({ ...s, role: roles[i], i }));
  const cover = labelled.filter((x) => x.role === C);
  const back = labelled.filter((x) => x.role === B);
  if (cover.length !== 1 || back.length > 1) { rows.push([slug, "SKIPPED: needs exactly one cover and at most one back"]); continue; }

  const plain = (x) => ({ ...x.asset.toObject(), role: x.role });
  const next = {
    cover: plain(cover[0]),
    backCover: back[0] ? plain(back[0]) : undefined,
    gallery: labelled.filter((x) => x.role !== C && x.role !== B).map(plain),
  };
  const moved = cover[0].slot !== "cover";
  rows.push([slug, `${labelled.map((x) => `#${x.i}:${x.role}`).join(" ")}${moved ? `   (front cover moves from ${cover[0].slot} #${cover[0].i} into the cover slot)` : ""}`]);

  if (apply) {
    await KidsBook.updateOne({ _id: book._id }, { $set: { "media.cover": next.cover, "media.gallery": next.gallery, ...(next.backCover ? { "media.backCover": next.backCover } : {}) } });
  }
}
for (const [slug, text] of rows) console.log(`${slug}\n    ${text}`);
console.log(apply ? "\nWritten." : "\nDRY RUN: nothing was written. Add --apply to write.");
await mongoose.disconnect();
