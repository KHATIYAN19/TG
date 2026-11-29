/* No login needed. Only published, upcoming sessions of hosts in good standing, never the meeting link. */
import mongoose from "mongoose";

import { CA_LEVELS, FIELD_LIMITS, GUIDANCE_CATEGORIES } from "../../../config/ca/guidance.js";
import CaGuidanceSession from "../../../models/ca/CaGuidanceSession.js";
import { CaError, handle } from "../../../services/ca/errors.js";
import { publicView } from "../../../services/ca/guidance/views.js";
import { PUBLIC_SORTS, contentFilters, openSlotStages, publicPipeline } from "../../../services/ca/guidance/queries.js";
import { publicListSchema } from "./schemas.js";
import { getBookingSettings } from "../../../services/ca/booking/settings.js";
import { bookingState, seatsTakenBySession } from "../../../services/ca/booking/service.js";

/* Each public session also says whether it can be booked right now. */
const withAvailability = async (rows) => {
  const [taken, settings] = await Promise.all([seatsTakenBySession(rows.map((s) => s._id)), getBookingSettings()]);
  return rows.map((s) => {
    const { bookable, closedReason } = bookingState(s, taken.get(String(s._id)) || 0, settings);
    return { ...publicView(s, s.host.guideProfile), bookable, bookingClosedReason: closedReason };
  });
};

const asList = (object) => Object.entries(object).map(([key, label]) => ({ key, label }));

export const getOptions = handle(async (req, res) => {
  res.json({
    success: true,
    categories: asList(GUIDANCE_CATEGORIES),
    caLevels: asList(CA_LEVELS),
    limits: FIELD_LIMITS,
  });
});

export const listPublic = handle(async (req, res) => {
  const query = publicListSchema.parse(req.query);
  const now = new Date();
  const { closeMinutesBefore } = await getBookingSettings();
  // The list shows AVAILABLE slots only: not booked by anyone, and still open for booking.
  const extra = [...contentFilters(query), { startsAt: { $gt: new Date(now.getTime() + closeMinutesBefore * 60000) } }];

  const [result] = await CaGuidanceSession.aggregate([
    ...publicPipeline(extra, now),
    ...openSlotStages(now),
    {
      $facet: {
        rows: [{ $sort: PUBLIC_SORTS[query.sort] }, { $skip: (query.page - 1) * query.limit }, { $limit: query.limit }],
        total: [{ $count: "n" }],
      },
    },
  ]);
  const total = result.total[0]?.n || 0;

  res.json({
    success: true,
    sessions: await withAvailability(result.rows),
    total,
    page: query.page,
    limit: query.limit,
    pages: Math.max(1, Math.ceil(total / query.limit)),
  });
});

export const getPublic = handle(async (req, res) => {
  const { key } = req.params;
  const match = /^[a-f0-9]{24}$/i.test(key) ? { _id: new mongoose.Types.ObjectId(key) } : { slug: String(key).slice(0, 100) };
  const [session] = await CaGuidanceSession.aggregate([...publicPipeline([match]), { $limit: 1 }]);
  // Hidden, removed and unknown all answer the same.
  if (!session) throw new CaError(404, "SESSION_NOT_FOUND", "This session is not available.");
  res.json({ success: true, session: (await withAvailability([session]))[0] });
});
