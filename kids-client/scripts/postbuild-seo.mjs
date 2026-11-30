/*
  Saves the built page as _shell.html, the template api/render.js fills in.
  On Vercel, index.html is then removed: a real file at "/" would be served instead of the rendered home page.
  A local build keeps it, so `npm run preview` still works.
*/
import fs from "node:fs";

fs.copyFileSync("dist/index.html", "dist/_shell.html");
if (process.env.VERCEL) fs.rmSync("dist/index.html");
