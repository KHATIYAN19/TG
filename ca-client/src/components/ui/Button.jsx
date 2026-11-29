import { CircleNotch } from "@phosphor-icons/react";

const VARIANTS = {
  primary: "bg-primary text-on-primary hover:bg-primary-hover",
  outline: "border-[1.5px] border-field-line bg-surface text-ink hover:border-primary hover:text-primary",
};

export default function Button({ variant = "primary", type = "button", busy = false, disabled, className = "", children, ...props }) {
  return (
    <button
      type={type}
      disabled={busy || disabled}
      aria-busy={busy || undefined}
      className={`inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl px-4 py-2 text-[15px] font-bold transition active:translate-y-px disabled:cursor-not-allowed disabled:opacity-60 ${VARIANTS[variant]} ${className}`}
      {...props}
    >
      {busy && <CircleNotch size={18} weight="bold" className="animate-spin" aria-hidden="true" />}
      {children}
    </button>
  );
}
