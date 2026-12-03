import User from "../../models/User.js";
import ArenaProfile from "../../models/arena/ArenaProfile.js";
import { getArenaSettings } from "../../models/arena/ArenaSettings.js";

/* Who gets which request email, and with what details. Anonymous alias and public details only. */
export const buildRequestMail = async (request) => {
  const [fromUser, toUser, from, to, settings] = await Promise.all([
    User.findById(request.fromUser).select("name email").lean(),
    User.findById(request.toUser).select("name email").lean(),
    ArenaProfile.findById(request.from).select("alias topics level yearsExperience").lean(),
    ArenaProfile.findById(request.to).select("alias topics level").lean(),
    getArenaSettings(),
  ]);

  if (request.status === "rejected") {
    return {
      kind: "declined",
      to: fromUser?.email,
      data: { name: fromUser?.name, toAlias: to?.alias, toTopics: to?.topics, toLevel: to?.level },
    };
  }

  const left = request.expiresAt ? Math.ceil((new Date(request.expiresAt) - Date.now()) / 864e5) : settings.requestExpiryDays;
  return {
    kind: "received",
    to: toUser?.email,
    data: {
      name: toUser?.name,
      fromAlias: from?.alias,
      fromTopics: from?.topics,
      fromLevel: from?.level,
      fromYears: from?.yearsExperience,
      message: request.message,
      expiresInDays: Math.max(1, left),
    },
  };
};
