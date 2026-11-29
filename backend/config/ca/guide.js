/*
  THE GUIDE'S CA RECORD: what every account that offers guidance fills in before creating sessions.
  Students see this record INSTEAD OF a name, so it must never ask for anything that identifies
  the person. Add a choice here and the forms and pages pick it up.
*/
const options = (entries) => Object.freeze(Object.fromEntries(entries));

/* "Who are you today?" */
export const CURRENT_STATUS = options([
  ["qualified_ca", "Qualified Chartered Accountant"],
  ["final_student", "CA Final student"],
  ["articled", "Doing articleship"],
  ["intermediate_student", "CA Intermediate student"],
]);

export const FOUNDATION_RESULTS = options([
  ["cleared", "Cleared"],
  ["direct_entry", "Direct entry (Foundation not needed)"],
  ["not_cleared", "Not cleared yet"],
]);

export const ARTICLESHIP_STATUS = options([
  ["completed", "Completed"],
  ["ongoing", "Ongoing"],
  ["not_started", "Not started"],
]);

export const FIRM_TYPES = options([
  ["big4", "Big 4 firm"],
  ["large", "Large firm"],
  ["mid_size", "Mid-size firm"],
  ["small", "Small firm or proprietorship"],
  ["industry", "Industry"],
]);

export const EXAM_MONTHS = options([
  ["january", "January"], ["may", "May"], ["june", "June"], ["september", "September"], ["november", "November"], ["december", "December"],
]);

export const GUIDE_LANGUAGES = options([
  ["english", "English"],
  ["hindi", "Hindi"],
  ["hinglish", "Hinglish"],
  ["other", "Other"],
]);

/* Levels with two groups. */
export const GROUPED_LEVELS = options([["intermediate", "Intermediate"], ["final", "Final"]]);

export const GUIDE_LIMITS = Object.freeze({
  maxAttempts: 20,
  firstExamYear: 1990,
  headline: [10, 100],
  about: [40, 1000],
  maxAchievements: 5,
  achievement: [3, 100],
});
