/*
  Sets each kids book's saved rating totals from its reviews. Run once after deploying, and again only if the
  totals ever look wrong (for example after changing reviews directly in the database).

    npm run kids:ratings

  Writes to the database in MONGO_URI (backend/.env). Best run while few people are reviewing.
*/
import "dotenv/config";
import mongoose from "mongoose";

import { rebuildRatings } from "../services/kids/reviews.js";
import connectDB from "../utils/dbConnection.js";

try {
  await connectDB();
  const { checked, fixed } = await rebuildRatings();
  for (const b of fixed) console.log(`updated: ${b.title} -> ${b.count} ratings, ${b.sum} stars`);
  console.log(`Checked ${checked} book(s), updated ${fixed.length}.`);
} catch (error) {
  console.error("Could not rebuild the ratings:", error.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
