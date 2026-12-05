/* "board_book" -> "Board book" */
export const humanize = (v) => v.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase()).replace(/\b(C|c)oloring\b/, "$1olouring"); // one spelling: Colouring
/* "story" -> "Story book", but "workbook" -> "Workbook" (never "Workbook book"). */
export const bookTypeLabel = (v) => (/book$/i.test(v) ? humanize(v) : `${humanize(v)} book`);
