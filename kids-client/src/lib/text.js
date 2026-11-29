/* "board_book" -> "Board book" */
export const humanize = (v) => v.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
