/*
  Shows a held-back ("branded") toy picture in the shop again. Pictures are numbered from 0, cover first.

    node scripts/unflagToyImages.js <slug> 3 4          DRY RUN: says what would change
    node scripts/unflagToyImages.js <slug> 3 4 --apply  writes it
*/
import "dotenv/config";
import mongoose from "mongoose";

import KidsProduct from "../models/kids/KidsProduct.js";
import connectDB from "../utils/dbConnection.js";

const args = process.argv.slice(2);
const apply = args.includes("--apply");
const [slug, ...rest] = args.filter((a) => a !== "--apply");
const picks = rest.map(Number);
if (!slug || !picks.length || picks.some(Number.isNaN)) { console.log("Usage: node scripts/unflagToyImages.js <slug> <number> [<number>...] [--apply]"); process.exit(1); }
await connectDB();
const p = await KidsProduct.findOne({ slug });
if (!p) console.log("Product not found");
else {
  const all = [p.media.cover, ...p.media.gallery];
  picks.forEach((i) => console.log(all[i] ? `#${i} ${all[i].branded ? "branded -> will show again" : "was not held back"}  ${all[i].alt || all[i].fileName}` : `#${i}: no such picture`));
  if (apply) {
    if (picks.includes(0)) p.media.cover.branded = false;
    p.media.gallery.forEach((a, i) => { if (picks.includes(i + 1)) a.branded = false; });
    await p.save();
  }
  console.log(apply ? "Written." : "DRY RUN: nothing written. Add --apply.");
}
await mongoose.disconnect();
