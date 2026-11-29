/*
  Creates a CA account with any role from config/ca/roles.js. This is how the first
  admin is made: there is deliberately no API that can create one.

    npm run ca:user -- --role=admin --email=you@example.com --name="Your Name"

  With --update, an existing account gets this role, is activated and gets a new password
  (also the way back in if an admin account is locked out):

    npm run ca:user -- --role=admin --email=you@example.com --update

  The password is asked for on the terminal (or read from CA_USER_PASSWORD).
  Writes to whatever database MONGO_URI (backend/.env) points at.
*/
import "dotenv/config";
import readline from "node:readline";
import mongoose from "mongoose";

import { CA_PRODUCT } from "../config/ca/product.js";
import { CA_ROLE_KEYS, CA_STATUSES, getRole } from "../config/ca/roles.js";
import CaUser from "../models/ca/CaUser.js";
import CaSession from "../models/ca/CaSession.js";
import { AUDIT, recordAudit } from "../services/ca/admin/audit.js";
import { passwordRule } from "../controllers/ca/schemas.js";
import { hashPassword } from "../utils/authUtils.js";
import connectDB from "../utils/dbConnection.js";

const arg = (key) => process.argv.find((a) => a.startsWith(`--${key}=`))?.slice(key.length + 3).trim() || "";

const email = arg("email").toLowerCase();
const name = arg("name");
const roleKey = arg("role");
const update = process.argv.includes("--update");

if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !getRole(roleKey)) {
  console.error('Usage: npm run ca:user -- --role=<role> --email=you@example.com --name="Your Name" [--update]');
  console.error(`Roles: ${CA_ROLE_KEYS.join(", ")}`);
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
  const password = process.env.CA_USER_PASSWORD || (await askHidden("Password: "));
  const checked = passwordRule.safeParse(password);
  if (!checked.success) throw new Error(checked.error.issues[0].message);

  await connectDB();
  await CaUser.init(); // make sure the unique email index exists

  const existing = await CaUser.findOne({ email });
  if (existing && !update) throw new Error("An account with this email exists. Re-run with --update to change it.");
  if (!existing && name.length < 2) throw new Error('Pass --name="Your Name" for a new account.');

  const now = new Date();
  const user = existing || new CaUser({ email, name, signupMethod: "cli", emailVerifiedAt: now, termsAcceptedAt: now });
  user.role = roleKey;
  user.status = CA_STATUSES.ACTIVE;
  user.statusReason = "";
  user.suspendedUntil = null;
  user.passwordHash = await hashPassword(password);
  user.passwordChangedAt = now;
  user.authVersion = (user.authVersion || 0) + 1;
  user.trustedDevices = [];
  await user.save();
  await CaSession.deleteMany({ user: user._id });
  await recordAudit({
    action: AUDIT.CLI_UPSERT, actorEmail: "command line", target: user, changes: { role: roleKey, created: !existing },
  });

  console.log(`${existing ? "Updated" : "Created"} ${CA_PRODUCT.name} ${getRole(roleKey).label}: ${user.email}`);
} catch (error) {
  console.error("Failed:", error.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
