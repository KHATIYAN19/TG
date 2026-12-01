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
