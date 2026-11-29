import { Link } from "react-router-dom";
import { CircleNotch } from "@phosphor-icons/react";

/*
  The one place that decides button colours. Pages say what a button is FOR:
    buy, cta   deep green: add to cart, buy, pay, place the order
    primary    plum: the main step that isn't spending money (log in, save, post)
    sun        yellow: a cheerful highlight (apply a coupon, shop now on dark)
    outline    the way out or the side road: view, cancel, not now
    ghost      quiet, no box
*/
const GREEN = "bg-cta text-on-cta shadow-buy hover:bg-cta-hover disabled:shadow-none";
const PLUM = "bg-primary text-on-primary hover:bg-primary-hover";
const SUN = "bg-sun text-on-accent hover:brightness-95";
const OUTLINE = "border-2 border-primary/25 bg-surface text-primary hover:border-primary hover:bg-grape-soft";
const GHOST = "text-primary hover:bg-grape-soft";
export const BUTTON_COLORS = { green: GREEN, plum: PLUM, yellow: SUN, soft: OUTLINE };
const VARIANTS = { primary: PLUM, buy: GREEN, cta: GREEN, sale: GREEN, sun: SUN, outline: OUTLINE, ghost: GHOST };
const SIZES = { lg: "min-h-14 px-7 text-lg", md: "min-h-12 px-6 text-base", sm: "min-h-10 px-4 text-sm" };

export default function Button({ to, variant = "primary", size = "md", block, busy, disabled, className = "", children, ...props }) {
  const classes = `inline-flex items-center justify-center gap-2 rounded-full py-1.5 text-center font-display font-semibold leading-tight transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-55 ${VARIANTS[variant] || PLUM} ${SIZES[size]} ${block ? "w-full" : ""} ${className}`;

  if (to) {
    return <Link to={to} className={classes} {...props}>{children}</Link>;
  }
  return (
    <button type="submit" className={classes} disabled={disabled || busy} aria-busy={busy || undefined} {...props}>
      {busy && <CircleNotch size={20} weight="bold" className="animate-spin" aria-hidden="true" />}
      {children}
    </button>
  );
}
