/*
  Merges categories that differ only by capital letters ("Early learning" / "Early Learning") into one spelling,
  on every book (trash and drafts included). The spelling used by most books wins; a tie goes to the one with
  more capital letters.

    node scripts/mergeKidsCategorySpellings.js            DRY RUN: prints each book that would change, writes nothing
    node scripts/mergeKidsCategorySpellings.js --apply    writes it
*/
import "dotenv/config";
import mongoose from "mongoose";

import KidsBook from "../models/kids/KidsBook.js";
import connectDB from "../utils/dbConnection.js";

const apply = process.argv.includes("--apply");
await connectDB();

const books = await KidsBook.find({}).select("title slug categories");
const spellings = new Map(); // lower case -> Map(spelling -> books using it)
for (const book of books) {
  for (const name of book.categories) {
    const key = name.toLowerCase();
    const forms = spellings.get(key) || new Map();
    forms.set(name, (forms.get(name) || 0) + 1);
    spellings.set(key, forms);
  }
}
const capitals = (text) => (text.match(/[A-Z]/g) || []).length;
const winner = new Map();
for (const [key, forms] of spellings) {
  if (forms.size < 2) continue;
  const [best] = [...forms.entries()].sort((a, b) => b[1] - a[1] || capitals(b[0]) - capitals(a[0]));
  winner.set(key, best[0]);
  console.log(`"${[...forms.keys()].join('" / "')}"  ->  "${best[0]}"   (${[...forms.entries()].map(([f, n]) => `${f}: ${n}`).join(", ")})`);
}

let changed = 0;
for (const book of books) {
  const next = [...new Set(book.categories.map((c) => winner.get(c.toLowerCase()) || c))];
  if (next.join("|") === book.categories.join("|")) continue;
  changed++;
  console.log(`  ${book.slug}: [${book.categories.join(", ")}] -> [${next.join(", ")}]`);
  if (apply) await KidsBook.updateOne({ _id: book._id }, { $set: { categories: next } });
}
console.log(`\n${changed} book(s) ${apply ? "updated." : "would change. DRY RUN: nothing was written. Add --apply to write."}`);
await mongoose.disconnect();
