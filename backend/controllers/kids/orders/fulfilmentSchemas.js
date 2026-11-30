import { z } from "zod";

import { PARCEL_SOURCES, PARCEL_STATUSES, SUPPLIER_PLATFORMS } from "../../../config/kidsFulfilment.js";
import { LIMITS } from "../../../config/kidsCatalog.js";

const text = (max) => z.string().trim().max(max);
const httpsLink = z.union([z.literal(""), z.url({ protocol: /^https$/, error: "Use a link that starts with https://" }).max(500)]);
const lines = z.array(z.strictObject({ lineId: z.string().max(10), quantity: z.number().int().min(1).max(1000) })).min(1, "Choose at least one item").max(LIMITS.maxCartLines);

export const packageSchema = z.strictObject({
  weightKg: z.number().positive("Enter the weight").max(100),
  lengthCm: z.number().min(1).max(300),
  breadthCm: z.number().min(1).max(300),
  heightCm: z.number().min(1).max(300),
});

const supplier = z.strictObject({
  platform: z.enum(SUPPLIER_PLATFORMS),
  name: text(80),
  account: text(80),
  orderRef: text(80),
  productUrl: httpsLink,
  costPaise: z.number().int().min(0).max(LIMITS.maxPaise),
}).partial();

const details = {
  lines: lines.optional(),
  supplier: supplier.optional(),
  partner: text(60).optional(),
  trackingNumber: text(60).optional(),
  trackingUrl: httpsLink.optional(),
  showTracking: z.boolean().optional(),
  autoUpdate: z.boolean().optional(),
  expectedBy: z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date")]).optional(),
  buyerNote: text(300).optional(),
  adminNote: text(1000).optional(),
  package: packageSchema.optional(),
  pickupLocation: text(80).optional(),
};

export const createParcelSchema = z.strictObject({
  ...details,
  source: z.enum(PARCEL_SOURCES),
  lines,
  status: z.enum(["pending", "ordered", "packed"]).optional(),
});
export const editParcelSchema = z.strictObject(details);

export const parcelParams = z.object({
  orderId: z.string().max(40),
  parcelId: z.string().regex(/^S\d{1,3}$/, "Invalid parcel"),
  updateId: z.string().regex(/^[a-f\d]{12}$/).optional(),
});

export const parcelStatusSchema = z.strictObject({
  status: z.enum(PARCEL_STATUSES),
  text: text(200).default(""),
  location: text(120).default(""),
  visible: z.boolean().default(true),
  notifyBuyer: z.boolean().default(false),
});
export const parcelUpdateSchema = z.strictObject({ text: text(200).min(2, "Write the update"), location: text(120).default(""), visible: z.boolean().default(true) });
export const updateVisibilitySchema = z.strictObject({ visible: z.boolean() });
export const otpSchema = z.strictObject({
  code: z.union([z.literal(""), z.string().trim().regex(/^[A-Za-z0-9]{3,10}$/, "Use 3 to 10 letters or digits")]),
  visible: z.boolean().default(true),
  notifyBuyer: z.boolean().default(false),
});
export const resolveSchema = z.strictObject({ note: text(200).default("") });
export const cancelParcelSchema = z.strictObject({ reason: text(200).min(3, "Say why this parcel is cancelled"), localOnly: z.boolean().default(false) });

export const assignSchema = z.strictObject({ courierId: z.string().regex(/^\d{1,10}$/, "Choose a courier") });
export const documentSchema = z.strictObject({ type: z.enum(["label", "manifest", "invoice"]) });
export const linkSchema = z.strictObject({
  shiprocketOrderId: z.string().trim().regex(/^\d{3,20}$/, "Enter the Shiprocket order ID (digits)"),
  shipmentId: z.string().trim().regex(/^\d{3,20}$/, "Enter the shipment ID (digits)"),
  awb: z.union([z.literal(""), z.string().trim().regex(/^[A-Za-z0-9-]{5,40}$/, "Check the tracking number")]).default(""),
  courierName: text(60).default(""),
});

export const boardSchema = z.strictObject({
  view: z.enum(["attention", "to_order", "preparing", "moving", "delivered", "closed", "all"]).default("attention"),
  source: z.enum(PARCEL_SOURCES).optional(),
  search: text(120).optional(),
  page: z.coerce.number().int().min(1).max(100000).default(1),
});
