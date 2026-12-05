/*
  Marks product pictures that carry thedoodle text or logo on RESOLD third-party toys as "branded", so the shop
  stops showing them until clean photos are uploaded. Nothing is deleted or edited: the picture stays in the
  admin, and unticking the flag (or replacing the picture) shows it again. No product is hidden.

    node scripts/flagBrandedToyImages.js            DRY RUN: lists the pictures, writes nothing
    node scripts/flagBrandedToyImages.js --apply    writes the flag

  Pictures are numbered from 0 in the order the product page shows them (cover first, then the gallery).
*/
import "dotenv/config";
import mongoose from "mongoose";

import KidsProduct from "../models/kids/KidsProduct.js";
import connectDB from "../utils/dbConnection.js";

const BRANDED = {
  "abcd-wooden-puzzle-with-pictures": [0, 1, 4, 5],
  "building-blocks-with-wheels-45-pieces": [0, 1, 5],
  "16-in-1-english-wall-chart-for-kids": [0, 1, 3, 4],
};
const apply = process.argv.includes("--apply");
await connectDB();
for (const [slug, picks] of Object.entries(BRANDED)) {
  const p = await KidsProduct.findOne({ slug });
  if (!p) { console.log(`${slug}: NOT FOUND`); continue; }
  const all = [p.media.cover, ...p.media.gallery];
  console.log(`${slug} (${all.length} pictures)`);
  all.forEach((a, i) => console.log(`   #${i} ${picks.includes(i) ? "BRANDED -> held back" : "shown        "}  ${a.alt || a.fileName}`));
  if (apply) {
    if (picks.includes(0)) p.media.cover.branded = true;
    p.media.gallery.forEach((a, i) => { if (picks.includes(i + 1)) a.branded = true; });
    await p.save();
  }
}
console.log(apply ? "\nWritten." : "\nDRY RUN: nothing was written. Add --apply to write.");
await mongoose.disconnect();
