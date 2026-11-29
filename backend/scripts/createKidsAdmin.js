/*
  Creates the first kids-store admin, or (with --promote) turns an existing kids account into an admin
  and sets a new password. There is deliberately no API that can create an admin.

    npm run kids:admin -- --email=you@example.com --name="Your Name"
    npm run kids:admin -- --email=you@example.com --promote

  The password is asked for on the terminal (or read from KIDS_ADMIN_PASSWORD).
  Writes to whatever database MONGO_URI (backend/.env) points at.
*/
import "dotenv/config";
import readline from "node:readline";
import mongoose from "mongoose";

import { KIDS, KIDS_ROLES } from "../config/kids.js";
import KidsUser from "../models/kids/KidsUser.js";
import KidsSession from "../models/kids/KidsSession.js";
import { passwordRule } from "../controllers/kids/schemas.js";
import { hashPassword } from "../utils/authUtils.js";
import connectDB from "../utils/dbConnection.js";

const arg = (key) => process.argv.find((a) => a.startsWith(`--${key}=`))?.slice(key.length + 3).trim() || "";

const email = arg("email").toLowerCase();
const name = arg("name");
const promote = process.argv.includes("--promote");

if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  console.error('Usage: npm run kids:admin -- --email=you@example.com --name="Your Name" [--promote]');
  process.exit(1);
}

/* Read a line without echoing it. */
const askHidden = (question) =>
  new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    process.stdout.write(question);
    rl._writeToOutput = () => {};
    rl.question("", (answer) => {
      rl.close();
      process.stdout.write("\n");
      resolve(answer);
    });
  });

try {
  const password = process.env.KIDS_ADMIN_PASSWORD || (await askHidden("Admin password: "));
  const checked = passwordRule.safeParse(password);
  if (!checked.success) throw new Error(checked.error.issues[0].message);

  await connectDB();

  const existing = await KidsUser.findOne({ email });
  if (existing && !promote) throw new Error("A kids account with this email exists. Re-run with --promote to make it an admin.");
  if (!existing && name.length < 2) throw new Error('Pass --name="Your Name" for a new admin.');

  const user = existing || new KidsUser({ email, name, emailVerifiedAt: new Date(), adultConfirmedAt: new Date() });
  user.role = KIDS_ROLES.ADMIN;
  user.status = "active";
  user.passwordHash = await hashPassword(password);
  user.passwordChangedAt = new Date();
  user.authVersion = (user.authVersion || 0) + 1;
  user.trustedDevices = [];
  await user.save();
  await KidsSession.deleteMany({ user: user._id });

  console.log(`${existing ? "Updated" : "Created"} ${KIDS.name} admin: ${user.email}`);
} catch (error) {
  console.error("Failed:", error.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
