/* Choices and limits for the kids catalogue. The admin screen reads these from GET /admin/catalog/meta. */
import { envInt } from "../utils/limits.js";

const MB = 1024 * 1024;

export const BOOK_TYPES = ["story", "picture", "board", "activity", "coloring", "workbook", "learning", "comic", "reference", "other"];
export const READING_LEVELS = ["not_applicable", "pre_reader", "early_reader", "developing_reader", "fluent_reader"];
export const PRODUCT_TYPES = ["flash_cards", "board_game", "card_game", "puzzle", "toy", "learning_kit", "art_craft", "stationery", "other"];
export const CANCEL_FEE_TYPES = ["default", "none", "flat", "percent"]; // "default" = the store's rule
export const ITEM_FEE_TYPES = ["none", "flat", "percent"];
/* After delivery: a buyer asks for money back or a new piece. "Fault" reasons are the store's mistake. */
export const RETURN_TYPES = ["refund", "replacement"];
export const RETURN_REASONS = ["damaged", "defective", "wrong_item", "missing_parts", "not_as_described", "not_needed", "other"];
export const FAULT_REASONS = ["damaged", "defective", "wrong_item", "missing_parts", "not_as_described"];
export const BINDINGS = ["paperback", "hardcover", "board_book", "spiral", "cloth", "other"];
export const FORMATS = ["physical", "digital"];
export const STATUSES = ["draft", "published", "archived"];
export const GST_RATES = [0, 5, 12, 18, 28, 40];

export const LIMITS = Object.freeze({
  maxPaise: 10_00_000_00, // Rs 10 lakh
  maxStock: 10_00_000,
  maxGallery: 20,
  maxVideos: 6,
  maxBatchUploads: 20,
  maxDigitalFiles: 10,
  minBundleBooks: 2,
  maxBundleBooks: 20,
  maxBulk: 100,
  maxSpecs: 30,
  maxCartLines: 30,
});

const IMAGES = { "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp" };
const PDF = { "application/pdf": ".pdf" };

/* What the admin may upload, per use. Type and size are enforced again by S3 itself. */
export const UPLOAD_RULES = Object.freeze({
  cover: { types: IMAGES, maxBytes: 5 * MB, private: false },
  gallery: { types: IMAGES, maxBytes: 8 * MB, private: false },
  preview: { types: PDF, maxBytes: 25 * MB, private: false }, // free "look inside" sample
  ebook: { types: { ...PDF, "application/epub+zip": ".epub" }, maxBytes: 100 * MB, private: true }, // paid
  audio: { types: { "audio/mpeg": ".mp3", "audio/mp4": ".m4a", "audio/x-m4a": ".m4a" }, maxBytes: 150 * MB, private: true }, // paid read-along
});

/* Widths of the lighter copies made from every catalogue image (never upscaled). */
export const IMAGE_WIDTHS = [320, 640, 1280];

/*
  Videos are uploaded in parts, then cut into short HLS pieces at several qualities.
  The server needs free memory/disk of about 3x the largest video while converting.
*/
export const VIDEO = Object.freeze({
  types: { "video/mp4": ".mp4", "video/quicktime": ".mov", "video/webm": ".webm" },
  get maxBytes() { return envInt("KIDS_VIDEO_MAX_MB", 500) * MB; },
  get maxSeconds() { return envInt("KIDS_VIDEO_MAX_MINUTES", 15) * 60; },
  partSize: 8 * MB,
  partUrlSeconds: 3600,
  segmentSeconds: 4,
  // short side in pixels -> peak video bitrate (kbit/s). Only levels the source can fill are made.
  ladder: [[240, 400], [360, 800], [480, 1400], [720, 2800], [1080, 5000]],
  maxTries: 3,
  playbackSeconds: 6 * 3600,
});

export const DIGITAL_PURPOSES = ["ebook", "audio"];
