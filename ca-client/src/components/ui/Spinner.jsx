import { CircleNotch } from "@phosphor-icons/react";

export default function Spinner({ full = false, label = "Loading", size = 28 }) {
  const icon = <CircleNotch size={size} weight="bold" className="animate-spin text-primary" aria-hidden="true" />;
  return (
    <div role="status" className={full ? "grid min-h-screen place-items-center" : "grid place-items-center p-4"}>
      {icon}
      <span className="sr-only">{label}</span>
    </div>
  );
}
