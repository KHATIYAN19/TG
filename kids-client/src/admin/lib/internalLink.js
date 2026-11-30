/* The admin-only link on a book or product. Same rule as the server: empty, or a full https:// address. */
export const INTERNAL_LINK_ERROR = "Enter a full link starting with https://";

export const isInternalLink = (value) => {
  const link = value.trim();
  if (!link) return true;
  try { return link.startsWith("https://") && Boolean(new URL(link).hostname); }
  catch { return false; }
};
