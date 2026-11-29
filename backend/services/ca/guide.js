/* Turns a stored guide record into what people read. */
import {
  ARTICLESHIP_STATUS, CURRENT_STATUS, EXAM_MONTHS, FIRM_TYPES, FOUNDATION_RESULTS, GROUPED_LEVELS, GUIDE_LANGUAGES,
} from "../../config/ca/guide.js";

export const hasGuideProfile = (user) => Boolean(user?.guideProfile?.completedAt);

const when = (month, year) => (year ? [EXAM_MONTHS[month], year].filter(Boolean).join(" ") : "");
const ordinal = (n) => `${n}${["th", "st", "nd", "rd"][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] || "th"}`;
export const attemptsText = (n) => (n ? `${ordinal(n)} attempt` : "");

/* One row of the results table. */
const row = (label, result, { attempts, month, year } = {}) => ({
  label, result, cleared: result === "Cleared", attempts: attempts || null, attemptsText: attemptsText(attempts), when: when(month, year),
});

export const recordRows = (profile) => {
  const f = profile.foundation || {};
  const rows = [
    row("CA Foundation", FOUNDATION_RESULTS[f.result] || "—", f.result === "cleared" ? { attempts: f.attempts, month: f.month, year: f.year } : {}),
  ];
  for (const [key, label] of Object.entries(GROUPED_LEVELS)) {
    for (const [group, number] of [["group1", 1], ["group2", 2]]) {
      const g = profile[key]?.[group] || {};
      rows.push(row(`CA ${label} · Group ${number}`, g.cleared ? "Cleared" : "Not cleared yet", g.cleared ? g : {}));
    }
  }
  return rows;
};

/* One short line per level, for cards. */
export const highlightsOf = (profile) => {
  const lines = [];
  if (profile.foundation?.result === "cleared") lines.push(`Foundation: ${attemptsText(profile.foundation.attempts)}`);
  if (profile.foundation?.result === "direct_entry") lines.push("Direct entry to Intermediate");
  for (const [key, label] of Object.entries(GROUPED_LEVELS)) {
    const level = profile[key] || {};
    const done = ["group1", "group2"].map((g, i) => (level[g]?.cleared ? { n: i + 1, attempts: level[g].attempts } : null)).filter(Boolean);
    if (done.length === 2) {
      lines.push(done[0].attempts === done[1].attempts
        ? `${label}: both groups, ${attemptsText(done[0].attempts)}`
        : `${label}: Group 1 in ${attemptsText(done[0].attempts)}, Group 2 in ${attemptsText(done[1].attempts)}`);
    } else if (done.length === 1) lines.push(`${label}: Group ${done[0].n} in ${attemptsText(done[0].attempts)}`);
  }
  return lines;
};

/*
  WHAT STUDENTS SEE. Built field by field: no name, email, phone or account id can slip in.
  Returns null when there is no completed record.
*/
export const publicGuide = (profile) => {
  if (!profile?.completedAt) return null;
  const a = profile.articleship || {};
  return {
    headline: profile.headline,
    about: profile.about,
    currentStatus: CURRENT_STATUS[profile.currentStatus] || "",
    record: recordRows(profile),
    highlights: highlightsOf(profile),
    articleship: {
      status: ARTICLESHIP_STATUS[a.status] || "—",
      firmType: a.status && a.status !== "not_started" ? FIRM_TYPES[a.firmType] || "" : "",
    },
    achievements: [...(profile.achievements || [])],
    languages: (profile.languages || []).map((k) => GUIDE_LANGUAGES[k] || k),
    // true only after an admin checked the record; any later edit by the guide clears it.
    verified: Boolean(profile.verifiedAt),
  };
};

/* The stored values, for the edit form. */
export const editableGuide = (user) => {
  const p = user.guideProfile;
  if (!p?.completedAt) return null;
  const plain = p.toObject ? p.toObject() : p;
  const { completedAt, verifiedAt, verifiedBy, updatedAt, ...values } = plain;
  return values;
};
