/* Filters shared by the public, host and admin lists, and the public visibility rule. */
import { GUIDANCE_STATUS as S } from "../../../config/ca/guidance.js";
import CaUser from "../../../models/ca/CaUser.js";
import CaGuidanceSession from "../../../models/ca/CaGuidanceSession.js";
import CaBooking from "../../../models/ca/CaBooking.js";
import { BOOKING_STATUS } from "../../../config/ca/booking.js";
import { statusFilter } from "../admin/userQuery.js";
import { HOST_ROLE_KEYS } from "./access.js";

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export const contentFilters = ({ search, category, level, free, from, to }) => {
  const all = [];
  if (category) all.push({ category });
  if (level) all.push({ caLevels: level });
  if (free !== undefined) all.push({ priceInr: free ? 0 : { $gt: 0 } });
  if (from) all.push({ startsAt: { $gte: from.date } });
  if (to) all.push({ startsAt: to.dayOnly ? { $lt: new Date(to.date.getTime() + 86400000) } : { $lte: to.date } });
  if (search) {
    const pattern = new RegExp(escapeRegex(search), "i");
    all.push({ $or: [{ title: pattern }, { description: pattern }] });
  }
  return all;
};

/* Filter by what the session really is now, not only by the stored status. */
export const stateFilter = (state, now = new Date()) => {
  if (state === "deleted") return [{ deletedAt: { $ne: null } }];
  const live = { deletedAt: null };
  if (state === "completed") return [live, { status: S.PUBLISHED, endsAt: { $lte: now } }];
  if (state === "expired") return [live, { status: S.PENDING, startsAt: { $lte: now } }];
  if (state === S.PUBLISHED) return [live, { status: state, endsAt: { $gt: now } }];
  if (state === S.PENDING) return [live, { status: state, startsAt: { $gt: now } }];
  return state ? [live, { status: state }] : [live];
};

/*
  THE PUBLIC RULE, checked on every read: published, not over, not deleted, AND the host is
  currently allowed to host and has a CA record. So suspending, blocking, closing or demoting a host
  hides all their sessions at once, and they come back if the account does.

  Returns pipeline stages; `host` is replaced by { _id, guideProfile }. THE GUIDE'S NAME AND EMAIL
  ARE NEVER READ here, so no public answer can contain them.
*/
export const publicPipeline = (extra = [], now = new Date()) => [
  { $match: { $and: [{ status: S.PUBLISHED, deletedAt: null, endsAt: { $gt: now } }, ...extra] } },
  {
    $lookup: {
      from: CaUser.collection.name,
      let: { hostId: "$host" },
      pipeline: [
        { $match: { $expr: { $eq: ["$_id", "$$hostId"] } } },
        { $match: { $and: [{ role: { $in: HOST_ROLE_KEYS } }, statusFilter("active", now), { "guideProfile.completedAt": { $ne: null } }] } },
        { $project: { guideProfile: 1 } },
      ],
      as: "host",
    },
  },
  { $unwind: "$host" },
];

/* Extra stages: keep only slots nobody holds (one slot = one student). */
export const openSlotStages = (now = new Date()) => [
  {
    $lookup: {
      from: CaBooking.collection.name,
      let: { slotId: "$_id" },
      pipeline: [
        { $match: { $and: [
          { $expr: { $eq: ["$session", "$$slotId"] } },
          { $or: [{ status: BOOKING_STATUS.CONFIRMED }, { status: BOOKING_STATUS.PENDING, holdExpiresAt: { $gt: now } }] },
        ] } },
        { $limit: 1 },
        { $project: { _id: 1 } },
      ],
      as: "holders",
    },
  },
  { $match: { holders: { $size: 0 } } },
];

export const PUBLIC_SORTS = Object.freeze({
  soonest: { startsAt: 1, _id: 1 },
  newest: { publishedAt: -1, _id: -1 },
  priceLow: { priceInr: 1, startsAt: 1, _id: 1 },
  priceHigh: { priceInr: -1, startsAt: 1, _id: 1 },
});

/* Map of hostId -> { draft: n, published: n, ... } for the given accounts (deleted ones not counted). */
export const countSessionsByHost = async (hostIds) => {
  const rows = await CaGuidanceSession.aggregate([
    { $match: { host: { $in: hostIds }, deletedAt: null } },
    { $group: { _id: { host: "$host", status: "$status" }, n: { $sum: 1 } } },
  ]);
  const counts = new Map();
  for (const { _id, n } of rows) {
    const key = String(_id.host);
    counts.set(key, { ...counts.get(key), [_id.status]: n });
  }
  return counts;
};

export const totalOf = (counts = {}) => Object.values(counts).reduce((sum, n) => sum + n, 0);
