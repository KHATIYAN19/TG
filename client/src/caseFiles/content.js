/* Words shared by every case. The cases themselves are managed at /admin/cases. */
export const DEFAULT_CONTENTS = [
  { title: "Case dossier", text: "The briefing: what happened, who is involved and the investigator's first notes." },
  { title: "Suspect files", text: "A background sheet and interview transcript for every suspect." },
  { title: "Printable evidence", text: "Letters, records, photographs and reports to print and lay out on your table." },
  { title: "Hints and solution", text: "A separate file. Nudges if you are stuck, then who did it, how, and what proves it." },
];

export const STEPS = [
  { title: "Download and print", text: "Print the case file at home or at a print shop. Leave the hints and solution file closed." },
  { title: "Study the evidence", text: "Spread everything out and split the reading between players." },
  { title: "Test the alibis", text: "Compare statements against records until one stops fitting." },
  { title: "Make your accusation", text: "Agree on who did it, why, and what proves it." },
  { title: "Open the solution", text: "Open the hints and solution file and see how close you came." },
];

export const rupees = (paise) => `₹${(paise / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
export const offPercent = (c) => (c.mrpPaise > c.pricePaise ? Math.round((1 - c.pricePaise / c.mrpPaise) * 100) : 0);
export const fileSize = (bytes) => (!bytes ? "" : bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

/* Home page copy */
/* One time format everywhere: "90–120 min" and "2–3 hours" both become "1.5–2 hrs" and "2–3 hrs". */
export const formatDuration = (text) => {
  const nums = String(text || "").match(/\d+(?:\.\d+)?/g);
  if (!nums) return text || "";
  const inMinutes = /min/i.test(text);
  const fmt = (n) => String(Math.round((inMinutes ? n / 60 : n) * 10) / 10);
  const [a, b] = nums.map(Number);
  return `${b && b !== a ? `${fmt(a)}–${fmt(b)}` : fmt(a)} hrs`;
};
export const TRUST_POINTS = [
  ["🙅", "No account needed"],
  ["💳", "UPI, cards and net banking"],
  ["✉️", "Help by email"],
];
export const EVIDENCE_TYPES = [
  ["📸", "Photographs"],
  ["🧪", "Forensic reports"],
  ["💬", "Phone chats"],
  ["📞", "Call records"],
  ["🗣️", "Interrogations"],
  ["🖐️", "Fingerprints"],
  ["📰", "News clippings"],
  ["📑", "Case documents"],
  ["🏦", "Bank statements"],
  ["🗺️", "Maps and plans"],
];
export const FAQ = [
  ["What do I get?", "Two PDFs for each case: the case file, and a separate file with hints and the solution."],
  ["How do I receive it?", "You can download right after payment. A private link is also emailed to you. Nothing is shipped."],
  ["Do I need an account?", "No. Your name, email and mobile number are enough."],
  ["Do I need a printer?", "It works best printed. Spread the pages on a table and compare clues side by side. A print shop is fine too."],
  ["How do I pay?", "UPI, cards or net banking."],
  ["Who do I contact if something goes wrong?", "SUPPORT"],
];
export const PLAY_WAYS = [
  ["🎲", "Game night", "Two to six friends, one table, one liar. Split the papers and argue it out."],
  ["🕯️", "Date night", "Skip the screen. Solve it together over snacks and see who spots the clue first."],
  ["🏠", "Family weekend", "Print it, spread it on the floor and let everyone play detective."],
];

/*
  Real customer reviews for the shop. Add only genuine ones: { stars: 1-5, quote, name, detail? }.
  The reviews section on /cases and on each case page stays hidden while this list is empty.
*/
export const REVIEWS = [];
