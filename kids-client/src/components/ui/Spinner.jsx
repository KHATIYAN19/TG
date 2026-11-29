import { CircleNotch } from "@phosphor-icons/react";

export default function Spinner({ full = false, label = "Loading" }) {
  return (
    <div role="status" className={`flex items-center justify-center text-primary ${full ? "min-h-[60dvh]" : ""}`}>
      <CircleNotch size={36} weight="bold" className="animate-spin" aria-hidden="true" />
      <span className="sr-only">{label}</span>
    </div>
  );
}
