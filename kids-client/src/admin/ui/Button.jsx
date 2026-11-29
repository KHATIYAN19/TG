import { Link } from "react-router-dom";
import { CircleNotch } from "@phosphor-icons/react";

const VARIANTS = {
  primary: "border border-transparent bg-primary text-on-primary shadow-sm hover:bg-primary-hover",
  outline: "border border-field-line bg-surface text-ink shadow-sm hover:bg-surface-2",
  ghost: "border border-transparent text-primary hover:bg-sky-soft",
  danger: "border border-transparent bg-danger text-on-primary shadow-sm hover:opacity-90",
  dangerOutline: "border border-field-line bg-surface text-danger shadow-sm hover:bg-danger-soft",
};
const SIZES = { md: "h-10 px-4 text-sm", sm: "h-[2.125rem] px-3 text-[13px]", lg: "h-11 px-5 text-sm" };

export default function Button({ to, variant = "primary", size = "md", block, busy, disabled, className = "", children, ...props }) {
  const classes = `inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${VARIANTS[variant] || VARIANTS.primary} ${SIZES[size]} ${block ? "w-full" : ""} ${className}`;
  if (to) return <Link to={to} className={classes} {...props}>{children}</Link>;
  return (
    <button type="submit" className={classes} disabled={disabled || busy} aria-busy={busy || undefined} {...props}>
      {busy && <CircleNotch size={16} weight="bold" className="animate-spin" aria-hidden="true" />}
      {children}
    </button>
  );
}
