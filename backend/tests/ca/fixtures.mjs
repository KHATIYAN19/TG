/* A valid guide record, as the API accepts it. */
export const guideInput = (extra = {}) => ({
  headline: "Cleared CA Final in the first attempt",
  about: "I enjoy helping students plan their preparation and get past the subjects that worry them most.",
  currentStatus: "qualified_ca",
  foundation: { result: "cleared", attempts: 1, month: "may", year: 2019 },
  intermediate: { group1: { cleared: true, attempts: 1, year: 2020 }, group2: { cleared: true, attempts: 2, month: "november", year: 2020 } },
  final: { group1: { cleared: true, attempts: 1, year: 2023 }, group2: { cleared: true, attempts: 1, year: 2023 } },
  articleship: { status: "completed", firmType: "big4" },
  achievements: ["Exemption in Auditing"],
  languages: ["english", "hindi"],
  ...extra,
});
export const storedGuide = () => ({ ...guideInput(), completedAt: new Date(), verifiedAt: null });
