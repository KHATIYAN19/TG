/* The admin-only link on a book or product: the form field, and the ways to open it. Shoppers never get it. */
import { ArrowSquareOut } from "@phosphor-icons/react";

import { isInternalLink } from "../lib/internalLink.js";
import { TextField } from "./fields.jsx";

const NEW_TAB = { target: "_blank", rel: "noopener noreferrer" };
const openable = (link) => Boolean(link?.trim()) && isInternalLink(link);

export function InternalLinkField({ value, onChange, error }) {
  return (
    <div>
      <TextField label="Internal link" optional type="url" inputMode="url" autoCapitalize="none" spellCheck={false} maxLength={2000} placeholder="https://…"
        value={value} onChange={onChange} error={error} hint="Only admins see this. For example a supplier page, design file or sheet." />
      {openable(value) && (
        <a href={value.trim()} {...NEW_TAB} className="mt-1.5 inline-flex items-center gap-1.5 text-[13px] font-semibold text-primary hover:underline">
          <ArrowSquareOut size={14} weight="bold" aria-hidden="true" /> Open link
        </a>
      )}
    </div>
  );
}

/* A button for the top of the edit page. Pass the saved link. */
export const InternalLinkButton = ({ link }) =>
  openable(link) ? (
    <a href={link} {...NEW_TAB} title={link} className="inline-flex h-[2.125rem] items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-field-line bg-surface px-3 text-[13px] font-semibold text-ink shadow-sm hover:bg-surface-2">
      <ArrowSquareOut size={14} aria-hidden="true" /> Internal link
    </a>
  ) : null;

/* A small link under a name in the lists. */
export const InternalLinkTag = ({ link, title }) =>
  openable(link) ? (
    <a href={link} {...NEW_TAB} title={link} aria-label={`Open the internal link for ${title}`} className="mt-0.5 inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline">
      <ArrowSquareOut size={12} weight="bold" aria-hidden="true" /> Internal link
    </a>
  ) : null;
