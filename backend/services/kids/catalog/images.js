/*
  Every catalogue image gets lighter WebP copies, its real size and a tiny blurred stand-in:
  phones download only what they can show, and the page neither jumps nor flashes empty.
  Opening the file here also proves it really is an image.
*/
import sharp from "sharp";

import { IMAGE_WIDTHS } from "../../../config/kidsCatalog.js";
import { getObjectBuffer, uploadBuffer } from "../storage/index.js";

const OPTIONS = { failOn: "error", limitInputPixels: 50_000_000 };

export class BadImage extends Error {}

export const variantKeys = (key) => IMAGE_WIDTHS.map((w) => `${key}.d/w${w}.webp`);

export const processImage = async (key, maxBytes) => {
  const original = await getObjectBuffer(key, maxBytes);
  let meta;
  let upright;
  try {
    meta = await sharp(original, OPTIONS).metadata();
    if (!["jpeg", "png", "webp"].includes(meta.format)) throw new Error("unsupported");
    // .rotate() applies the camera's orientation. Decoding once here also catches broken files.
    upright = await sharp(original, OPTIONS).rotate().resize({ width: IMAGE_WIDTHS.at(-1), withoutEnlargement: true }).webp({ quality: 90 }).toBuffer();
  } catch {
    throw new BadImage("This file is not a readable JPG, PNG or WebP image (50 megapixels at most).");
  }

  const sideways = (meta.orientation || 1) >= 5;
  const width = sideways ? meta.height : meta.width;
  const height = sideways ? meta.width : meta.height;

  const variants = [];
  for (const target of IMAGE_WIDTHS) {
    const out = await sharp(upright).resize({ width: target, withoutEnlargement: true }).webp({ quality: 80 }).toBuffer({ resolveWithObject: true });
    if (variants.some((v) => v.width === out.info.width)) continue; // small original: no repeats
    const variantKey = `${key}.d/w${target}.webp`;
    await uploadBuffer(variantKey, out.data, "image/webp", { like: key });
    variants.push({ width: out.info.width, height: out.info.height, key: variantKey });
  }

  const tiny = await sharp(upright).resize({ width: 24 }).webp({ quality: 40 }).toBuffer();
  return { width, height, variants, placeholder: `data:image/webp;base64,${tiny.toString("base64")}` };
};
